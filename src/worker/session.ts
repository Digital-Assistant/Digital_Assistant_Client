/**
 * The session of the signed-in user in the background worker, for TEST and for PROD: the setup of
 * a queued task, the Keycloak session, the session of the Chrome identity flow (compatibility) and
 * what goes to the tab.
 *
 * Every function here runs inside a queued task (`router.ts`) and takes that task. It reads the
 * environment and the Keycloak settings from the task, never from what is applied later, and it
 * checks `task.signal` before each storage or session write and each new SDK call.
 *
 * In the import order of `src/worker/` it comes after `environment` and imports only that one.
 */
import {
    getUDASessionName,
    updateSessionName,
    UDASessionData,
    UDAGetSessionKey,
    UDABindAuthenticatedAccount,
    UDASendSessionData,
    UDAStorageService,
    UDADigestMessage,
    apiClient,
    ENDPOINT,
    setAuthToken,
    clearAuthToken,
    setAuthTokenRenewer,
} from '@udan/digital-assistant-sdk';

import { LoginWithBrowser } from '../browser-auth/LoginWithBrowser';
import {
    clearKeycloakTokens,
    getKeycloakTokens,
    keycloakTokensKey,
    LEGACY_TOKENS_KEY,
    ownerOf,
    refreshKeycloakTokens,
    signOutOfKeycloak,
    storedKeycloakTokens,
    type KeycloakSettings,
    type KeycloakTokens,
} from '../browser-auth/LoginWithKeycloak';
import { buildConfig } from '../config/buildConfig';
import type { Environment } from '../config/runtimeEnvironment';
import { ALERT_CODE, TAB_ACTION, WORKER_ACTION } from '../messaging/contract';
import { forgetAttempts, sharedAttempt } from '../util/sharedAttempt';
import { anyBrowser, applyEnvironment, environmentInfo } from './environment';

/** What a queued task hands to each function that it calls. */
export interface WorkerTask {
    readonly environment: Environment;
    /** Keycloak settings of that environment; null = this build has no public client. */
    readonly settings: KeycloakSettings | null;
    /** When it was put in the queue (`sharedAttempt`). */
    readonly queuedAt: number;
    /** Aborts when the queue gives the task up. */
    readonly signal: AbortSignal;
    /** Runs an SDK call that writes on its own: the task is not given up inside it. */
    hold<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Name of the session in storage in earlier versions, one for both environments. The session of
 * an environment has `-TEST` or `-PROD` after it (the SDK's `updateSessionName`).
 */
const LEGACY_SESSION_KEY = 'udaUserData';

/** The sessions that the worker holds in memory. */
const sessions = new Map<Environment, UDASessionData>();
/** How often the user signed out of each environment since the worker started. */
const signOuts = new Map<Environment, number>();
/** How many tasks have set up the SDK: a token renewer belongs to one of them. */
let setups = 0;
let oldKeysRead = false;

/** The session that the worker holds in memory for one environment. */
export function currentSession(environment: Environment): UDASessionData {
    let session = sessions.get(environment);
    if (!session) {
        session = new UDASessionData();
        sessions.set(environment, session);
    }
    return session;
}

export function signOutCount(environment: Environment): number {
    return signOuts.get(environment) ?? 0;
}

/**
 * Gets a new session key from the Server for the session of the task's environment. The tasks
 * that waited while this failed, or was given up, fail with the same error and do not ask again.
 */
async function newSessionKey(task: WorkerTask) {
    task.signal.throwIfAborted();
    const next = await sharedAttempt(
        `${task.environment} session-key`,
        task,
        // the SDK writes the key into the object that it gets: hand it a copy
        () =>
            UDAGetSessionKey(
                Object.assign(
                    new UDASessionData(),
                    currentSession(task.environment),
                ) as UDASessionData,
            ),
        // a success is not shared: the session in memory holds the key
        () => false,
    );
    task.signal.throwIfAborted();
    sessions.set(task.environment, next);
}

/** Gets a session key from the Server when the held session has none. */
export async function ensureSessionKey(task: WorkerTask) {
    if (!currentSession(task.environment).sessionKey) await newSessionKey(task);
}

/**
 * Keycloak sign-in (authorization code + PKCE, public client, no secret). Settings come from the
 * build (keycloakPublicClientId, the environment's keycloakUrl, keycloakRealm); null = this build
 * has no public client, so only the Chrome identity flow exists.
 */
export function keycloakSettings(
    environment: Environment,
): KeycloakSettings | null {
    const baseUrl = buildConfig[environment].keycloakUrl;
    const { keycloakRealm: realm, keycloakPublicClientId: clientId } =
        buildConfig;
    // users sign in with Google only (no Keycloak password): the window goes straight to Google.
    // A realm without that alias ignores the hint and shows its own page.
    const idpHint = buildConfig.keycloakIdpHint || DEFAULT_IDP_HINT;
    return baseUrl && realm && clientId
        ? { environment, baseUrl, realm, clientId, idpHint }
        : null;
}

/** Identity provider alias sent as kc_idp_hint when the build names none. */
const DEFAULT_IDP_HINT = 'google';

const hostToken = (tokens: KeycloakTokens) => ({
    token: tokens.accessToken,
    expiresAt: tokens.expiresAt,
    authsource: 'keycloak' as const,
    sub: tokens.sub,
});

/** The worker's SDK sends the Keycloak access token on its calls and asks for a fresh one before it expires. */
function applyKeycloakToken(tokens: KeycloakTokens, task: WorkerTask) {
    setAuthToken(hostToken(tokens));
    const { settings, signal, queuedAt } = task;
    const registered = setups;
    setAuthTokenRenewer(async () => {
        const next = settings
            ? await getKeycloakTokens(settings, signal, queuedAt)
            : null;
        // the SDK puts this answer into its one token: for an ended task, throw instead, so
        // that the token of a later task stays
        if (signal.aborted || registered !== setups)
            throw new Error('the worker task of this renewer has ended');
        return next ? hostToken(next) : null;
    });
}

/**
 * Moves the session and tokens of earlier versions to the keys of one environment, once for each
 * start of the worker. Tokens and their session go to the environment whose owner matches (both:
 * the extension's own); a session without tokens goes to the extension's own environment. Tokens
 * of no environment stay where they are, with their session.
 */
async function moveOldKeys(task: WorkerTask) {
    if (oldKeysRead) return;
    const { local } = anyBrowser.storage;
    const found = await local.get([LEGACY_TOKENS_KEY, LEGACY_SESSION_KEY]);
    const tokens = found?.[LEGACY_TOKENS_KEY];
    const session = found?.[LEGACY_SESSION_KEY];
    const own = environmentInfo().environment;
    let target: Environment | undefined = own;
    if (tokens) {
        const matches = (['TEST', 'PROD'] as const).filter((environment) => {
            const settings = keycloakSettings(environment);
            return !!settings && ownerOf(settings) === tokens.owner;
        });
        target = matches.includes(own) ? own : matches[0];
    }
    if (target && (tokens || session)) {
        const moved: Record<string, unknown> = {};
        if (tokens) moved[keycloakTokensKey(target)] = tokens;
        if (session) moved[`${LEGACY_SESSION_KEY}-${target}`] = session;
        // what is already under the new names wins: a move that stopped before the remove wrote
        // it. After a rollback and a new update it can be older than the old keys, and still wins.
        const present = await local.get(Object.keys(moved));
        task.signal.throwIfAborted();
        if (!Object.keys(present).length) await local.set(moved);
        task.signal.throwIfAborted();
        await local.remove([LEGACY_TOKENS_KEY, LEGACY_SESSION_KEY]);
    }
    oldKeysRead = true;
}

/**
 * The start of each task. The SDK holds one config, one token and one renewer for the whole
 * worker: they become the ones of the task's environment.
 */
export async function setUpTask(task: WorkerTask) {
    task.signal.throwIfAborted();
    applyEnvironment(task.environment);
    clearAuthToken();
    updateSessionName(task.environment);
    setups++;
    await moveOldKeys(task);
    // tokens without a session (a sign-in whose binding failed, a sign-out that stopped half way)
    // are not sent; the binding of a sign-in sets its token itself
    const tokens =
        task.settings && (await storedKeycloakSession())
            ? await storedKeycloakTokens(task.settings)
            : null;
    task.signal.throwIfAborted();
    if (tokens) applyKeycloakToken(tokens, task);
}

/** The stored session if it came from the Keycloak sign-in. */
async function storedKeycloakSession(): Promise<UDASessionData | null> {
    let stored = await UDAStorageService.get(getUDASessionName());
    if (typeof stored === 'string') {
        try {
            stored = JSON.parse(stored);
        } catch {
            return null;
        }
    }
    return stored?.authenticated &&
        stored.authenticationSource === 'keycloak' &&
        stored.sessionKey
        ? stored
        : null;
}

export async function sendToTab(
    task: WorkerTask,
    tabId: number | undefined,
    action: string,
    data: string,
) {
    task.signal.throwIfAborted();
    if (tabId === undefined) {
        // not asked by a tab: the SDK finds the active tab itself (and may bind the account)
        await task.hold(() =>
            UDASendSessionData(currentSession(task.environment), action, data),
        );
        return;
    }
    await anyBrowser.tabs.sendMessage(tabId, { action, data });
}

/** Stores a session that came from the Keycloak sign-in and sends it to the tab. */
async function keepSession(
    session: UDASessionData,
    tabId: number | undefined,
    task: WorkerTask,
) {
    task.signal.throwIfAborted();
    sessions.set(task.environment, session);
    await UDAStorageService.add(session, getUDASessionName());
    await sendToTab(
        task,
        tabId,
        TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA,
        JSON.stringify(session),
    );
}

/** Drops the stored and the held session of the task's environment. */
async function forgetSession(task: WorkerTask) {
    task.signal.throwIfAborted();
    clearAuthToken();
    await UDAStorageService.remove(getUDASessionName());
    task.signal.throwIfAborted();
    sessions.delete(task.environment);
}

/**
 * A stored Keycloak session: refresh the access token if needed (`force`: the Server refused it) and
 * send the session to the tab. False when there is none, or Keycloak ended it (the stored session
 * is dropped, so the caller continues signed out).
 */
export async function resumeKeycloakSession(
    tabId: number | undefined,
    task: WorkerTask,
    force = false,
): Promise<boolean> {
    const stored = await storedKeycloakSession();
    if (!stored) return false;
    const { settings, signal, queuedAt } = task;
    signal.throwIfAborted();
    const tokens = settings
        ? await (force
              ? refreshKeycloakTokens(settings, signal, queuedAt)
              : getKeycloakTokens(settings, signal, queuedAt))
        : null;
    signal.throwIfAborted();
    if (!tokens) {
        await forgetSession(task);
        return false;
    }
    applyKeycloakToken(tokens, task);
    stored.authData = {
        ...stored.authData,
        token: tokens.accessToken,
        expiresAt: tokens.expiresAt,
    } as UDASessionData['authData'];
    await keepSession(stored, tabId, task);
    return true;
}

/**
 * Binds a Keycloak sign-in to a UDAN session: checkauthid and checkusersession with the access
 * token (the Server takes the user from the token: sub, authsource keycloak), then stores the
 * session and sends it to the tab. The session holds the access token only.
 */
export async function bindKeycloakSession(
    tokens: KeycloakTokens,
    tabId: number | undefined,
    task: WorkerTask,
) {
    task.signal.throwIfAborted();
    applyKeycloakToken(tokens, task);
    await ensureSessionKey(task);
    const session = currentSession(task.environment);
    const email = tokens.email
        ? await UDADigestMessage(tokens.email, 'SHA-512')
        : null;
    task.signal.throwIfAborted();
    const account = await apiClient.post(ENDPOINT.CheckUserId, {
        authid: tokens.sub,
        emailid: email,
        authsource: 'keycloak',
    });
    const userId = account?.data?.id;
    if (userId === undefined || userId === null)
        throw new Error('checkauthid returned no user id');
    task.signal.throwIfAborted();
    await apiClient.post(ENDPOINT.CheckUserSession, {
        userauthid: userId,
        usersessionid: session.sessionKey,
    });
    task.signal.throwIfAborted();
    session.authenticated = true;
    session.authenticationSource = 'keycloak';
    // the Server's owner key of a Keycloak user is this row id; the panel compares it with authData.id
    session.authData = {
        id: String(userId),
        email,
        token: tokens.accessToken,
        expiresAt: tokens.expiresAt,
    } as UDASessionData['authData'];
    await keepSession(session, tabId, task);
}

/** The Chrome identity flow with the session of the task's environment. */
async function loginWithBrowser(task: WorkerTask) {
    task.signal.throwIfAborted();
    await LoginWithBrowser(currentSession(task.environment), false, task);
}

/** Sends a stored session of the Chrome identity flow; the SDK binds it first when it has no token. */
async function sendStoredSession(task: WorkerTask) {
    task.signal.throwIfAborted();
    await task.hold(() => UDASendSessionData(currentSession(task.environment)));
}

/**
 * The session of the Chrome identity flow (compatibility until PK15), as before the Keycloak sign-in.
 * @future legacySession - needed until PK15; do not delete before then
 */
export async function legacySession(action: string, task: WorkerTask) {
    const storedSessionData = await UDAStorageService.get(getUDASessionName());
    task.signal.throwIfAborted();
    if (!storedSessionData) {
        await newSessionKey(task);
        await loginWithBrowser(task);
    } else {
        // looks like browser storage might have changed so changing the reading the data has been changed. For to work with old version have added the new code to else if statement
        if (
            storedSessionData.hasOwnProperty('sessionKey') &&
            storedSessionData['sessionKey'] &&
            typeof storedSessionData['sessionKey'] != 'object'
        ) {
            sessions.set(task.environment, storedSessionData);
            if (action === WORKER_ACTION.GET_NEW_TOKEN) {
                await generateNewToken(task);
            } else if (
                storedSessionData.hasOwnProperty('authenticated') &&
                storedSessionData.authenticated
            ) {
                await sendStoredSession(task);
            } else {
                await loginWithBrowser(task);
            }
        } else if (
            storedSessionData.hasOwnProperty(LEGACY_SESSION_KEY) &&
            storedSessionData[LEGACY_SESSION_KEY].hasOwnProperty(
                'sessionKey',
            ) &&
            storedSessionData[LEGACY_SESSION_KEY]['sessionKey'] &&
            typeof storedSessionData[LEGACY_SESSION_KEY]['sessionKey'] !=
                'object'
        ) {
            sessions.set(
                task.environment,
                storedSessionData[LEGACY_SESSION_KEY],
            );
            if (
                storedSessionData.hasOwnProperty('authenticated') &&
                storedSessionData.authenticated
            ) {
                await sendStoredSession(task);
            } else {
                await loginWithBrowser(task);
            }
        } else {
            await newSessionKey(task);
            await loginWithBrowser(task);
        }
    }
}

/**
 * Sign-out of the task's environment: ends its Keycloak session (if any) and forgets its stored
 * session and tokens. The other environment keeps its own.
 */
export async function signOut(task: WorkerTask) {
    const { environment, settings, signal } = task;
    signOuts.set(environment, signOutCount(environment) + 1);
    forgetAttempts(environment);
    await forgetSession(task);
    if (settings) await signOutOfKeycloak(settings, signal);
    else await clearKeycloakTokens(environment, signal);
}

/** A fresh access token for the panel, or null when there is no Keycloak session. */
export async function panelAccessToken(
    tabId: number | undefined,
    task: WorkerTask,
): Promise<{ token: string; expiresAt: number } | null> {
    const { settings, signal, queuedAt } = task;
    if (!settings || !(await storedKeycloakSession())) return null;
    signal.throwIfAborted();
    const tokens = await getKeycloakTokens(settings, signal, queuedAt);
    if (!tokens) {
        // Keycloak ended the session (refresh token expired or revoked): sign out here, the panel shows the Sign-in button
        await forgetSession(task);
        await sendToTab(
            task,
            tabId,
            TAB_ACTION.ALERT_MESSAGE_DATA,
            ALERT_CODE.SESSION_EXPIRED,
        );
        return null;
    }
    return { token: tokens.accessToken, expiresAt: tokens.expiresAt };
}

async function generateNewToken(task: WorkerTask) {
    // No log line here: the session holds the session key, the user id, the email and the token.
    task.signal.throwIfAborted();
    await task.hold(() =>
        UDABindAuthenticatedAccount(currentSession(task.environment), true),
    );
}
