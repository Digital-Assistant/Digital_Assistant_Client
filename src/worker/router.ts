/**
 * The messages to the background worker: one handler for each action and the
 * `runtime.onMessage` listener that `src/Background.ts` registers.
 *
 * Last of the parts in the import order of `src/worker/`: only the entry imports it.
 */
import { keyCloakStore } from '@udan/digital-assistant-sdk';

import { LoginWithBrowser } from '../browser-auth/LoginWithBrowser';
import { allowedEnvironment } from '../config/runtimeEnvironment';
import { describeError } from '../util/describeError';
import { ALERT_CODE, TAB_ACTION, WORKER_ACTION } from '../messaging/contract';
import {
    applyEnvironment,
    environmentInfo,
    whenEnvironmentReady,
} from './environment';
import {
    currentSession,
    ensureSessionKey,
    keycloakSettings,
    legacySession,
    panelAccessToken,
    resumeKeycloakSession,
    sendToTab,
    signOut,
} from './session';
import { chromeIdentityCanSignIn, signIn } from './signIn';

/** A message that a page or the panel sends to the worker through the content script. */
interface WorkerRequest {
    action: string;
    pageEnvironment?: unknown;
    data?: unknown;
}

/** One handler for each worker action; the extra keys of its result join `{ success: true }`. */
type WorkerHandler = (
    request: WorkerRequest,
    tabId: number | undefined,
) => Promise<Record<string, unknown> | void>;

/** `getusersessiondata` and `UDAGetNewToken` share this logic (`UDAGetNewToken` forces a token refresh). */
const handleSessionRequest: WorkerHandler = async (request, tabId) => {
    if (
        await resumeKeycloakSession(
            tabId,
            request.action === WORKER_ACTION.GET_NEW_TOKEN,
        )
    )
        return;
    if (keycloakSettings() && !chromeIdentityCanSignIn()) {
        // the Chrome identity flow cannot finish without the secret: signed out (session key
        // only, as for a signed-out profile) until the Sign-in button runs the Keycloak sign-in
        await ensureSessionKey();
        await sendToTab(tabId, TAB_ACTION.ALERT_MESSAGE_DATA, ALERT_CODE.LOGIN);
        return;
    }
    await legacySession(request.action);
};

/**
 * The handlers by action. A `Map`, not a plain object: `get('constructor')` is `undefined`.
 * `UDAGetEnvironment` is not here: the listener answers it before any other work.
 */
const workerHandlers = new Map<string, WorkerHandler>([
    [WORKER_ACTION.GET_USER_SESSION_DATA, handleSessionRequest],
    [WORKER_ACTION.GET_NEW_TOKEN, handleSessionRequest],
    [
        WORKER_ACTION.SIGN_IN,
        // the user pressed Sign in: the only place a sign-in window may open
        async (_request, tabId) => {
            await signIn(tabId, false);
        },
    ],
    [
        WORKER_ACTION.SIGN_IN_KEYCLOAK,
        async (_request, tabId) => {
            await signIn(tabId, true);
        },
    ],
    [
        WORKER_ACTION.SIGN_OUT,
        async () => {
            await signOut();
        },
    ],
    [
        WORKER_ACTION.RENEW_ACCESS_TOKEN,
        // the panel's token is about to expire: the access token only, never the refresh token
        async (_request, tabId) => ({
            accessToken: await panelAccessToken(tabId),
        }),
    ],
    [
        WORKER_ACTION.AUTHENTICATE,
        async () => {
            await LoginWithBrowser(currentSession(), false);
        },
    ],
    [
        WORKER_ACTION.CREATE_SESSION,
        async (request) => {
            await keyCloakStore(currentSession(), request.data);
        },
    ],
]);

// listen for the requests made from webpage for accessing userdata
export function onRuntimeMessage(
    request: WorkerRequest,
    sender: { tab?: { id?: number } } | undefined,
    sendResponse: (response?: unknown) => void,
) {
    if (request.action === WORKER_ACTION.GET_ENVIRONMENT) {
        whenEnvironmentReady().then(() => sendResponse(environmentInfo()));
        return true;
    }

    const tabId: number | undefined = sender?.tab?.id;
    const handleMessage = async (): Promise<Record<string, unknown> | void> => {
        await whenEnvironmentReady();
        // a page that set `environment` itself wins for its own messages
        const own = environmentInfo();
        applyEnvironment(
            allowedEnvironment(request.pageEnvironment, own.tierStamp) ??
                own.environment,
        );
        // `Map.get` never resolves an inherited name (`constructor`, `toString`, `__proto__`);
        // an unknown action runs nothing and still answers `{ success: true }`
        const handler = workerHandlers.get(request.action);
        if (handler) return handler(request, tabId);
    };

    handleMessage()
        .then((extra) => sendResponse({ success: true, ...(extra || {}) }))
        .catch((err) => {
            // The SDK rejects with a plain object, so `String(err)` would hide the message.
            const error = describeError(err);
            console.error('[UDA Background] onMessage error:', error);
            sendResponse({ success: false, error });
        });

    // Return true to keep the message channel open for async sendResponse
    return true;
}
