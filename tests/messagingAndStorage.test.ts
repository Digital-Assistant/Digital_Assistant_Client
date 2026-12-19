// Background service worker messaging, storage, token-binding, environment badge/override,
// and page-side runtimeEnvironment + store utility tests.
import { register } from 'node:module';
register('./helpers/tsx-loader.mjs', import.meta.url);

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    installMockBrowser,
    installDomMocks,
    resetMockChrome,
    getMockChromeState,
    dispatchRuntimeMessage,
    makeJwt,
} from './helpers/mockBrowser.ts';

// Configure public test-placeholder build env BEFORE importing Background.ts / buildConfig.ts
process.env.baseProdURL = 'https://prod.example.invalid/api';
process.env.baseTestURL = 'https://test.example.invalid/api';
process.env.tokenProdUrl = 'https://tok-prod.example.invalid';
process.env.tokenTestUrl = 'https://tok-test.example.invalid';
process.env.llmProdUrl = 'https://llm-prod.example.invalid';
process.env.llmTestUrl = 'https://llm-test.example.invalid';
process.env.keycloakProdUrl = 'https://kc-prod.example.invalid';
process.env.keycloakTestUrl = 'https://kc-test.example.invalid';
process.env.keycloakRealm = 'UDAN';
process.env.keycloakClientId = 'uda-client';
process.env.keycloakPublicClientId = 'udan-public';
process.env.keycloakIdpHint = 'google';

installMockBrowser();
// Service-worker environment (no window at Background.ts load)
(globalThis as any).self = globalThis;

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith('/tier.json')) {
        return new Response('Not Found', { status: 404 });
    }
    return new Response(JSON.stringify({}), { status: 404 });
}) as typeof fetch;

const sdk = await import('@udan/digital-assistant-sdk');
const axiosInstance = sdk.apiClient.getAxiosInstance();
const originalAdapter = axiosInstance.defaults.adapter;

// Import Background.ts once with mock chrome + fetch ready
await import('../src/Background.ts');
const initialEnvInfo = await dispatchRuntimeMessage({
    action: 'UDAGetEnvironment',
});
const initialBadgeText = getMockChromeState().badgeText;
const initialBadgeColor = getMockChromeState().badgeColor;

const chromeState = getMockChromeState();

beforeEach(() => {
    resetMockChrome({
        installType: 'development',
        tabs: [{ id: 7, active: true, url: 'https://host.example.test/' }],
    });
    sdk.clearAuthToken();
    sdk.updateBrowserPlugin(true);
});

afterEach(() => {
    globalThis.fetch = originalFetch;
    axiosInstance.defaults.adapter = originalAdapter;
});

test('Background startup: unpacked install sets TEST badge and UDAGetEnvironment returns details', async () => {
    assert.equal(initialEnvInfo.environment, 'TEST');
    assert.equal(initialEnvInfo.source, 'install-type');
    assert.equal(initialEnvInfo.installType, 'development');
    assert.equal(initialBadgeText, 'TEST');
    assert.equal(initialBadgeColor, '#d97706');
});

test('Background storage.onChanged: updates environment override, clears/sets badge, and notifies open tabs', async () => {
    const g = globalThis as any;
    await g.chrome.storage.local.set({ udanEnvironment: 'PROD' });
    // Let async storage listener -> refreshEnvironment -> tabs.query -> sendMessage settle
    await new Promise((r) => setTimeout(r, 25));

    const envInfo = await dispatchRuntimeMessage({
        action: 'UDAGetEnvironment',
    });
    assert.equal(envInfo.environment, 'PROD');
    assert.equal(envInfo.source, 'override');
    assert.equal(chromeState.badgeText, '');
    assert.ok(
        chromeState.sentTabMessages.some(
            (m) =>
                m.tabId === 7 &&
                (m.message as any).action === 'UDAEnvironmentChanged',
        ),
    );

    // Non-local area change is ignored
    const beforeCount = chromeState.sentTabMessages.length;
    for (const fn of chromeState.storageListeners) {
        fn({ udanEnvironment: { newValue: 'TEST' } }, 'sync');
    }
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(chromeState.sentTabMessages.length, beforeCount);

    // Reset override back to TEST
    await g.chrome.storage.local.remove('udanEnvironment');
    await new Promise((r) => setTimeout(r, 25));
});

test('Background getusersessiondata: signed-out secretless PKCE build obtains session key and sends login alert', async () => {
    const seenApiCalls: Array<{ method: string; url: string; realm?: string }> =
        [];
    axiosInstance.defaults.adapter = async (config: any) => {
        seenApiCalls.push({
            method: String(config.method || 'get').toUpperCase(),
            url: `${config.baseURL || ''}${config.url || ''}`,
            realm: config.headers?.['UDAN-Realm'],
        });
        if (String(config.url).includes('getsessionkey')) {
            return {
                data: 'SESSIONKEY1234567890',
                status: 200,
                statusText: 'OK',
                headers: {},
                config,
            };
        }
        return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };

    const res = await dispatchRuntimeMessage(
        { action: 'getusersessiondata' },
        { tab: { id: 7 } },
    );
    assert.equal(res.success, true);
    assert.ok(
        seenApiCalls.some(
            (c) => c.url.endsWith('/user/getsessionkey') && c.realm === 'UDAN',
        ),
    );
    assert.ok(
        chromeState.sentTabMessages.some(
            (m) =>
                m.tabId === 7 &&
                (m.message as any).action === 'UDAAlertMessageData' &&
                (m.message as any).data === 'login',
        ),
    );
});

test('Background UDASignIn: executes PKCE flow, binds session via checkauthid/checkusersession, never leaks refreshToken to tab', async () => {
    const apiRequests: Array<{
        url: string;
        auth?: string;
        realm?: string;
        body?: any;
    }> = [];
    axiosInstance.defaults.adapter = async (config: any) => {
        apiRequests.push({
            url: `${config.baseURL || ''}${config.url || ''}`,
            auth: config.headers?.Authorization,
            realm: config.headers?.['UDAN-Realm'],
            body:
                typeof config.data === 'string'
                    ? JSON.parse(config.data)
                    : config.data,
        });
        if (String(config.url).includes('getsessionkey')) {
            return {
                data: 'SESSKEY0000000000001',
                status: 200,
                statusText: 'OK',
                headers: {},
                config,
            };
        }
        if (String(config.url).includes('checkauthid')) {
            return {
                data: { id: 4042 },
                status: 200,
                statusText: 'OK',
                headers: {},
                config,
            };
        }
        if (String(config.url).includes('checkusersession')) {
            return {
                data: { ok: true },
                status: 200,
                statusText: 'OK',
                headers: {},
                config,
            };
        }
        return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    };

    let nonce = '';
    chromeState.launchWebAuthFlowHandler = async ({ url, interactive }) => {
        const parsed = new URL(url);
        if (!interactive) throw new Error('User interaction required.');
        nonce = parsed.searchParams.get('nonce')!;
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'pkce-code-77');
        redirect.searchParams.set('state', parsed.searchParams.get('state')!);
        return redirect.toString();
    };

    const accessJwt = makeJwt({
        sub: 'kc-sub-77',
        azp: 'udan-public',
        email: 'user77@example.test',
    });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/protocol/openid-connect/token')) {
            return new Response(
                JSON.stringify({
                    access_token: accessJwt,
                    refresh_token: 'super-secret-refresh-token',
                    id_token: makeJwt({ nonce, email: 'user77@example.test' }),
                    expires_in: 300,
                }),
                { status: 200 },
            );
        }
        return new Response(null, { status: 204 });
    }) as typeof fetch;

    const res = await dispatchRuntimeMessage(
        { action: 'UDASignIn' },
        { tab: { id: 7 } },
    );
    assert.equal(res.success, true);

    const checkAuth = apiRequests.find((r) => r.url.includes('checkauthid'));
    assert.ok(checkAuth);
    assert.equal(checkAuth.auth, `Bearer ${accessJwt}`);
    assert.equal(checkAuth.realm, 'UDAN');
    assert.equal(checkAuth.body.authsource, 'keycloak');

    const checkSess = apiRequests.find((r) =>
        r.url.includes('checkusersession'),
    );
    assert.ok(checkSess);
    assert.equal(checkSess.body.userauthid, 4042);

    const tabMsg = chromeState.sentTabMessages.find(
        (m) =>
            m.tabId === 7 &&
            (m.message as any).action === 'UDAAuthenticatedUserSessionData',
    );
    assert.ok(tabMsg);
    const parsedSession = JSON.parse((tabMsg.message as any).data);
    assert.equal(parsedSession.authenticated, true);
    assert.equal(parsedSession.authenticationSource, 'keycloak');
    assert.equal(parsedSession.authData.id, '4042');
    assert.equal(parsedSession.authData.token, accessJwt);
    assert.equal(parsedSession.authData.refreshToken, undefined);
    assert.equal(
        JSON.stringify(parsedSession).includes('super-secret-refresh-token'),
        false,
    );

    // UDARenewAccessToken returns the fresh access token only
    const renewRes = await dispatchRuntimeMessage(
        { action: 'UDARenewAccessToken' },
        { tab: { id: 7 } },
    );
    assert.equal(renewRes.success, true);
    assert.equal(renewRes.accessToken.token, accessJwt);

    // UDASignOut clears storage, auth token, and calls Keycloak logout
    const logoutUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
        logoutUrls.push(String(input));
        return new Response(null, { status: 204 });
    }) as typeof fetch;
    const outRes = await dispatchRuntimeMessage(
        { action: 'UDASignOut' },
        { tab: { id: 7 } },
    );
    assert.equal(outRes.success, true);
    assert.equal(chromeState.storage.has('udanKeycloakTokens'), false);
    assert.equal(sdk.getAuthToken(), null);
    assert.ok(
        logoutUrls.some((u) => u.endsWith('/protocol/openid-connect/logout')),
    );
});

test('Background UDARenewAccessToken & UDASignIn errors: sends session-expired, signin-cancelled, signin-network cleanly', async () => {
    const owner = 'https://kc-test.example.invalid/realms/UDAN udan-public';
    const sessionName = sdk.getUDASessionName();

    // 1. Expired access token + revoked refresh token -> session-expired alert + null accessToken
    chromeState.storage.set('udanKeycloakTokens', {
        accessToken: 'expired-jwt',
        expiresAt: Date.now() - 10_000,
        refreshToken: 'revoked-rt',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });
    chromeState.storage.set(
        sessionName,
        JSON.stringify({
            sessionKey: 'SK-1',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: { id: '1', token: 'expired-jwt' },
        }),
    );
    globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: 'invalid_grant' }), {
            status: 400,
        })) as typeof fetch;

    const renewRes = await dispatchRuntimeMessage(
        { action: 'UDARenewAccessToken' },
        { tab: { id: 9 } },
    );
    assert.equal(renewRes.success, true);
    assert.equal(renewRes.accessToken, null);
    assert.ok(
        chromeState.sentTabMessages.some(
            (m) =>
                m.tabId === 9 &&
                (m.message as any).action === 'UDAAlertMessageData' &&
                (m.message as any).data === 'session-expired',
        ),
    );
    assert.equal(chromeState.storage.has(sessionName), false);

    // 2. Cancelled sign-in -> signin-cancelled
    chromeState.launchWebAuthFlowHandler = async ({ interactive }) => {
        throw new Error(
            interactive ? 'cancelled' : 'User interaction required.',
        );
    };
    await dispatchRuntimeMessage({ action: 'UDASignIn' }, { tab: { id: 10 } });
    assert.ok(
        chromeState.sentTabMessages.some(
            (m) =>
                m.tabId === 10 &&
                (m.message as any).data === 'signin-cancelled',
        ),
    );

    // 3. 5xx token endpoint -> signin-network
    chromeState.launchWebAuthFlowHandler = async ({ url, interactive }) => {
        if (!interactive) throw new Error('User interaction required.');
        const parsed = new URL(url);
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'c');
        redirect.searchParams.set('state', parsed.searchParams.get('state')!);
        return redirect.toString();
    };
    globalThis.fetch = (async () =>
        new Response(JSON.stringify({}), { status: 502 })) as typeof fetch;
    await dispatchRuntimeMessage(
        { action: 'UDASignInKeycloak' },
        { tab: { id: 11 } },
    );
    assert.ok(
        chromeState.sentTabMessages.some(
            (m) =>
                m.tabId === 11 && (m.message as any).data === 'signin-network',
        ),
    );

    // 4. Unknown action resolves safely without unhandled rejection
    const unknownRes = await dispatchRuntimeMessage(
        { action: 'nonexistentAction' },
        { tab: { id: 11 } },
    );
    assert.equal(unknownRes.success, true);
});

test('Background logs: no console call prints a token, session key, user id, email or the session object', async () => {
    // `generateNewToken` only runs in a build that carries the client secret, which no test build has,
    // so the check reads the source: each console call's arguments must not name those values.
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(
        new URL('../src/Background.ts', import.meta.url),
        'utf8',
    );
    const calls =
        source.match(/console\.(?:log|info|debug|warn|error)\([^;]*\);/g) ?? [];
    assert.ok(
        calls.length > 0,
        'the worker still logs its non-secret messages',
    );
    const secretNames =
        /sessionData|sessionKey|storedSessionData|authData|token|userId|user id|email|refresh|password|secret/i;
    for (const call of calls) {
        assert.doesNotMatch(
            call,
            secretNames,
            `a log line names a secret value: ${call}`,
        );
    }
});

test('Background tabs.onActivated updates SDK activeTabId and error in handler returns { success: false }', async () => {
    for (const fn of chromeState.tabActivatedListeners) {
        fn({ tabId: 42 });
    }
    assert.equal(sdk.getActiveTabId(), 42);

    // Transient 503 during UDARenewAccessToken throws from handleMessage -> sendResponse({ success: false, error })
    const owner = 'https://kc-test.example.invalid/realms/UDAN udan-public';
    const sessionName = sdk.getUDASessionName();
    chromeState.storage.set('udanKeycloakTokens', {
        accessToken: 'expired-jwt',
        expiresAt: Date.now() - 10_000,
        refreshToken: 'rt-live',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });
    chromeState.storage.set(
        sessionName,
        JSON.stringify({
            sessionKey: 'SK-2',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: { id: '1', token: 'expired-jwt' },
        }),
    );
    globalThis.fetch = (async () =>
        new Response(JSON.stringify({}), { status: 503 })) as typeof fetch;

    const res = await dispatchRuntimeMessage(
        { action: 'UDARenewAccessToken' },
        { tab: { id: 12 } },
    );
    assert.equal(res.success, false);
    assert.match(res.error, /503/);
});

test('Background: an SDK rejection that is a plain object keeps its message in the log and in the answer', async () => {
    chromeState.storage.clear();
    const config = globalThis.UDAGlobalConfig;
    const saved = { realm: config.realm, clientId: config.clientId };
    Object.assign(config, { realm: '', clientId: '' });
    const logged: unknown[][] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => logged.push(args);
    try {
        const res = await dispatchRuntimeMessage(
            { action: 'getusersessiondata' },
            { tab: { id: 13 } },
        );
        assert.equal(res.success, false);
        assert.match(res.error, /^UDA is not configured: /);
        assert.deepEqual(logged, [
            ['[UDA Background] onMessage error:', res.error],
        ]);
    } finally {
        console.error = realError;
        Object.assign(config, saved);
    }
});

test('util/store & services/runtimeEnvironment: localStorage wrapper and page-side TEST stamp lock', async () => {
    const { eventTarget, localStore } = installDomMocks();
    const g = globalThis as any;
    const storeUtil = await import('../src/util/store.ts');

    storeUtil.setToStore({ hello: 'world' }, 'k_json', false);
    assert.deepEqual(storeUtil.getFromStore('k_json', false), {
        hello: 'world',
    });
    storeUtil.setToStore('raw-val', 'k_raw', true);
    assert.equal(storeUtil.getFromStore('k_raw', true), 'raw-val');
    storeUtil.removeFromStore('k_raw');
    assert.equal(storeUtil.getFromStore('k_raw', true), undefined);
    assert.equal(localStore.has('k_raw'), false);

    // Page-side runtimeEnvironment with data-udan-extension="1" and TEST stamp
    g.document.documentElement.setAttribute('data-udan-extension', '1');
    const readyEvents: any[] = [];
    const onReady = (e: Event) => readyEvents.push((e as CustomEvent).detail);
    eventTarget.addEventListener('UDASdkReady', onReady);
    eventTarget.addEventListener('UDAGetEnvironment', () => {
        g.document.dispatchEvent(
            new g.CustomEvent('UDAEnvironmentData', {
                detail: {
                    data: {
                        environment: 'TEST',
                        source: 'stamp',
                        tierStamp: 'TEST',
                    },
                },
            }),
        );
    });

    const rtEnv = await import('../src/services/runtimeEnvironment.ts');
    await rtEnv.initRuntimeEnvironment(500);
    assert.equal(rtEnv.getEffectiveEnvironment(), 'TEST');
    assert.equal(rtEnv.getEnvironmentSource(), 'stamp');
    assert.equal(readyEvents.length, 1);

    // Attempted PROD override from page is ignored under TEST stamp
    g.UDAPluginSDK({ environment: 'PROD', realm: 'PAGE_REALM' });
    assert.equal(rtEnv.getEffectiveEnvironment(), 'TEST');
    assert.equal(g.UDAGlobalConfig.realm, 'PAGE_REALM');
    eventTarget.removeEventListener('UDASdkReady', onReady);
});
