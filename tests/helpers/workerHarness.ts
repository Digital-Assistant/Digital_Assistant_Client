// Drives the real background worker with messages: build settings, the chrome mock, a fake
// Keycloak (`fetch`), a fake Server (the SDK's HTTP client) and gates that hold one call.
//
// Import this file before anything else from `src/` or the SDK. Seed `chromeState.storage`
// before `loadWorker()`, as at the start of a real worker. One test file is one worker.
import { register } from 'node:module';

import {
    getMockChromeState,
    installMockBrowser,
    makeJwt,
} from './mockBrowser.ts';

register('./tsx-loader.mjs', import.meta.url);

export type Env = 'TEST' | 'PROD';

export const API: Record<Env, string> = {
    TEST: 'https://test.example.invalid/api',
    PROD: 'https://prod.example.invalid/api',
};
export const KEYCLOAK: Record<Env, string> = {
    TEST: 'https://kc-test.example.invalid',
    PROD: 'https://kc-prod.example.invalid',
};
export const ownerFor = (environment: Env) =>
    `${KEYCLOAK[environment]}/realms/UDAN udan-public`;

process.env.baseProdURL = API.PROD;
process.env.baseTestURL = API.TEST;
process.env.tokenProdUrl = 'https://tok-prod.example.invalid';
process.env.tokenTestUrl = 'https://tok-test.example.invalid';
process.env.llmProdUrl = 'https://llm-prod.example.invalid';
process.env.llmTestUrl = 'https://llm-test.example.invalid';
process.env.keycloakProdUrl = KEYCLOAK.PROD;
process.env.keycloakTestUrl = KEYCLOAK.TEST;
process.env.keycloakRealm = 'UDAN';
process.env.keycloakClientId = 'uda-client';
process.env.keycloakPublicClientId = 'udan-public';
process.env.keycloakIdpHint = 'google';

installMockBrowser();
// a service worker has `self` and no `window`
(globalThis as unknown as { self: unknown }).self = globalThis;

export const chromeState = getMockChromeState();

/** An access token of the fake Keycloak; `mark` tells two tokens of one environment apart. */
export const accessToken = (environment: Env, mark = 'stored') =>
    makeJwt({ sub: 'sub-1', azp: 'udan-public', environment, mark });

export function storedTokens(
    environment: Env,
    overrides: Record<string, unknown> = {},
) {
    return {
        accessToken: accessToken(environment),
        expiresAt: Date.now() + 600_000,
        refreshToken: `refresh-${environment}`,
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner: ownerFor(environment),
        ...overrides,
    };
}

export const storedSession = (environment: Env, token?: string) =>
    JSON.stringify({
        sessionKey: `SK-${environment}`,
        authenticated: true,
        authenticationSource: 'keycloak',
        authData: { id: '1', token: token ?? accessToken(environment) },
    });

// ---- the fake Keycloak ------------------------------------------------------------------------

export interface KeycloakRequest {
    url: string;
    form: URLSearchParams;
    signal?: AbortSignal | null;
}

export const keycloakRequests: KeycloakRequest[] = [];
let nonce = '';

/** A successful answer of the token endpoint of `environment`. */
export const tokenAnswer = (environment: Env) =>
    new Response(
        JSON.stringify({
            access_token: accessToken(environment, 'new'),
            refresh_token: `refresh-${environment}-new`,
            id_token: makeJwt({ nonce }),
            expires_in: 300,
        }),
        { status: 200 },
    );

type KeycloakAnswer = (request: KeycloakRequest) => Promise<Response>;
const defaultKeycloak: KeycloakAnswer = async ({ url }) =>
    url.endsWith('/logout')
        ? new Response(null, { status: 204 })
        : tokenAnswer(url.startsWith(KEYCLOAK.TEST) ? 'TEST' : 'PROD');
export const keycloak = { answer: defaultKeycloak };

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/tier.json')) {
        return new Response('Not Found', { status: 404 });
    }
    const request = {
        url,
        form: new URLSearchParams(String(init?.body ?? '')),
        signal: init?.signal,
    };
    keycloakRequests.push(request);
    return keycloak.answer(request);
}) as typeof fetch;

// ---- the fake Server --------------------------------------------------------------------------

export interface ApiRequest {
    url: string;
    authorization: string;
}

export const apiRequests: ApiRequest[] = [];

const defaultServer = async (url: string): Promise<unknown> => {
    if (url.includes('getsessionkey')) return `SK-NEW-${apiRequests.length}`;
    if (url.includes('checkauthid')) return { id: 4042 };
    return { ok: true };
};
export const server = { answer: defaultServer };

/** The environment whose Server an address belongs to. */
export const environmentOf = (url: string): Env =>
    url.startsWith(API.TEST) ? 'TEST' : 'PROD';

// ---- the worker -------------------------------------------------------------------------------

export async function loadWorker() {
    const sdk = await import('@udan/digital-assistant-sdk');
    sdk.apiClient.getAxiosInstance().defaults.adapter = async (config) => {
        const url = `${config.baseURL ?? ''}${config.url ?? ''}`;
        apiRequests.push({
            url,
            authorization: String(config.headers?.Authorization ?? ''),
        });
        return {
            data: await server.answer(url),
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
        };
    };
    await import('../../src/Background.ts');
    return sdk;
}

export interface WorkerAnswer {
    success?: boolean;
    error?: string;
    accessToken?: { token: string } | null;
}

/** Sends one message as the content script of tab `tabId` does. No timer: a test may mock them. */
export function send(
    request: Record<string, unknown>,
    tabId: number,
): Promise<WorkerAnswer> {
    return new Promise((resolve) => {
        for (const listener of chromeState.messageListeners) {
            listener(request, { tab: { id: tabId } }, resolve);
        }
    });
}

/** Lets the pending work of the worker run, without the (mockable) `setTimeout`. */
export async function settle(turns = 50) {
    for (let i = 0; i < turns; i++) {
        await new Promise((resolve) => setImmediate(resolve));
    }
}

/** Waits until `condition` holds; fails after many turns. */
export async function until(condition: () => boolean) {
    for (let i = 0; i < 2000; i++) {
        if (condition()) return;
        await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error('the expected state did not come');
}

interface TabMessage {
    action?: string;
    data?: string;
}

const messagesTo = (tabId: number) =>
    chromeState.sentTabMessages
        .filter((m) => m.tabId === tabId)
        .map((m) => m.message as TabMessage);

/** The sessions that the worker sent to the tab. */
export const sessionsSentTo = (tabId: number) =>
    messagesTo(tabId)
        .filter((m) => m.action === 'UDAAuthenticatedUserSessionData')
        .map(
            (m) =>
                JSON.parse(m.data ?? '{}') as {
                    sessionKey: string;
                    authData: { token: string };
                },
        );

/** The alert codes that the worker sent to the tab. */
export const alertsTo = (tabId: number) =>
    messagesTo(tabId)
        .filter((m) => m.action === 'UDAAlertMessageData')
        .map((m) => m.data);

// ---- gates ------------------------------------------------------------------------------------

export function gate() {
    let open: () => void = () => {};
    const opened = new Promise<void>((resolve) => {
        open = resolve;
    });
    return { open: () => open(), opened };
}

type StorageGet = (keys?: string | string[]) => Promise<unknown>;

/** Holds the first `storage.local.get` of a key that starts with `prefix`; it reads after. */
export function gateFirstGet(prefix: 'udaUserData' | 'udanKeycloakTokens') {
    const { local } = (
        globalThis as unknown as {
            chrome: { storage: { local: { get: StorageGet } } };
        }
    ).chrome.storage;
    const original = local.get;
    const held = gate();
    let used = false;
    local.get = async (keys) => {
        const list = typeof keys === 'string' ? [keys] : (keys ?? []);
        if (!used && list.some((key) => key.startsWith(prefix))) {
            used = true;
            await held.opened;
        }
        return original.call(local, keys);
    };
    return { release: held.open };
}

/** The sign-in window: the silent attempt fails, the window stays open until `complete()`. */
export function signInWindow() {
    const held = gate();
    const state = { isOpen: false };
    chromeState.launchWebAuthFlowHandler = async ({ url, interactive }) => {
        if (!interactive) throw new Error('User interaction required.');
        const parsed = new URL(url);
        nonce = parsed.searchParams.get('nonce') ?? '';
        state.isOpen = true;
        await held.opened;
        const redirect = new URL(parsed.searchParams.get('redirect_uri') ?? '');
        redirect.searchParams.set('code', 'code-1');
        redirect.searchParams.set(
            'state',
            parsed.searchParams.get('state') ?? '',
        );
        return redirect.toString();
    };
    return { state, complete: held.open };
}
