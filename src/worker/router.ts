/**
 * The messages to the background worker: one handler for each action, the listeners that
 * `src/Background.ts` registers and the startup call.
 *
 * All work of the worker runs in the one queue (`queue.ts`), and only this file puts work in it.
 * `UDAGetEnvironment` alone is answered outside it.
 *
 * Last of the parts in the import order of `src/worker/`: only the entry imports it.
 */
import { keyCloakStore } from '@udan/digital-assistant-sdk';

import { LoginWithBrowser } from '../browser-auth/LoginWithBrowser';
import {
    allowedEnvironment,
    type Environment,
} from '../config/runtimeEnvironment';
import { describeError } from '../util/describeError';
import { ALERT_CODE, TAB_ACTION, WORKER_ACTION } from '../messaging/contract';
import {
    chooseAgainOnOverrideChange,
    environmentInfo,
    startEnvironment,
    whenEnvironmentReady,
} from './environment';
import { enqueue } from './queue';
import {
    currentSession,
    ensureSessionKey,
    keycloakSettings,
    legacySession,
    panelAccessToken,
    resumeKeycloakSession,
    sendToTab,
    setUpTask,
    signOut,
    type WorkerTask,
} from './session';
import {
    chromeIdentityCanSignIn,
    finishSignIn,
    openSignInWindow,
    startSignIn,
} from './signIn';

/** A message that a page or the panel sends to the worker through the content script. */
interface WorkerRequest {
    action: string;
    pageEnvironment?: unknown;
    data?: unknown;
}

/** Puts one task for the environment of a message in the queue. */
type RunTask = <T>(work: (task: WorkerTask) => Promise<T>) => Promise<T>;

/** One handler for each worker action; the extra keys of its result join `{ success: true }`. */
type WorkerHandler = (
    request: WorkerRequest,
    tabId: number | undefined,
    run: RunTask,
) => Promise<Record<string, unknown> | void>;

/**
 * One task: it waits for the choice of the environment, then sets up the SDK for the environment
 * that `pick` names, then runs `work`.
 */
function runTask<T>(
    pick: () => Environment,
    work: (task: WorkerTask) => Promise<T>,
): Promise<T> {
    return enqueue(async ({ queuedAt, signal, hold }) => {
        await whenEnvironmentReady();
        const environment = pick();
        const task: WorkerTask = {
            environment,
            settings: keycloakSettings(environment),
            queuedAt,
            signal,
            hold,
        };
        await setUpTask(task);
        signal.throwIfAborted();
        return work(task);
    });
}

/**
 * The tasks of one message. A page that set `environment` itself wins for its own messages. The
 * first task chooses the environment, and a later task of the same message keeps it.
 */
function tasksOfMessage(pageEnvironment: unknown): RunTask {
    let environment: Environment | undefined;
    const pick = () => {
        const own = environmentInfo();
        environment ??=
            allowedEnvironment(pageEnvironment, own.tierStamp) ??
            own.environment;
        return environment;
    };
    return (work) => runTask(pick, work);
}

/** `getusersessiondata` and `UDAGetNewToken` share this logic (`UDAGetNewToken` forces a token refresh). */
const handleSessionRequest: WorkerHandler = (request, tabId, run) =>
    run(async (task) => {
        if (
            await resumeKeycloakSession(
                tabId,
                task,
                request.action === WORKER_ACTION.GET_NEW_TOKEN,
            )
        )
            return;
        if (task.settings && !chromeIdentityCanSignIn()) {
            // the Chrome identity flow cannot finish without the secret: signed out (session key
            // only, as for a signed-out profile) until the Sign-in button runs the Keycloak sign-in
            await ensureSessionKey(task);
            await sendToTab(
                task,
                tabId,
                TAB_ACTION.ALERT_MESSAGE_DATA,
                ALERT_CODE.LOGIN,
            );
            return;
        }
        await legacySession(request.action, task);
    });

/** The Sign-in button: a task, the window outside the queue, then a second task. */
async function handleSignIn(
    tabId: number | undefined,
    keycloakChosen: boolean,
    run: RunTask,
) {
    const pending = await run((task) =>
        startSignIn(tabId, keycloakChosen, task),
    );
    if (!pending) return;
    const outcome = await openSignInWindow(pending);
    await run((task) => finishSignIn(tabId, pending, outcome, task));
}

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
        (_request, tabId, run) => handleSignIn(tabId, false, run),
    ],
    [
        WORKER_ACTION.SIGN_IN_KEYCLOAK,
        (_request, tabId, run) => handleSignIn(tabId, true, run),
    ],
    [WORKER_ACTION.SIGN_OUT, (_request, _tabId, run) => run(signOut)],
    [
        WORKER_ACTION.RENEW_ACCESS_TOKEN,
        // the panel's token is about to expire: the access token only, never the refresh token
        (_request, tabId, run) =>
            run(async (task) => ({
                accessToken: await panelAccessToken(tabId, task),
            })),
    ],
    [
        WORKER_ACTION.AUTHENTICATE,
        (_request, _tabId, run) =>
            run(async (task) => {
                await LoginWithBrowser(
                    currentSession(task.environment),
                    false,
                    task,
                );
            }),
    ],
    [
        WORKER_ACTION.CREATE_SESSION,
        (request, _tabId, run) =>
            run((task) =>
                task.hold(() =>
                    keyCloakStore(
                        currentSession(task.environment),
                        request.data,
                    ),
                ),
            ),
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
    const run = tasksOfMessage(request.pageEnvironment);
    // `Map.get` never resolves an inherited name (`constructor`, `toString`, `__proto__`); an
    // unknown action runs no handler, only the setup of its task, and answers `{ success: true }`
    const handler = workerHandlers.get(request.action);
    const answer = handler ? handler(request, tabId, run) : run(async () => {});

    answer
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

/** Applies the worker's own environment: at startup and after a change of the options override. */
function applyOwnEnvironment() {
    runTask(
        () => environmentInfo().environment,
        async () => {},
    ).catch((err) => {
        console.warn(
            '[UDA Background] applying the environment failed:',
            describeError(err),
        );
    });
}

/** Startup: choose the worker's own environment and apply it. */
export function startWorker() {
    startEnvironment();
    applyOwnEnvironment();
}

/** `storage.onChanged`: the options page may have changed the override. */
export function onStorageChanged(
    changes: Record<string, unknown>,
    area: string,
) {
    if (chooseAgainOnOverrideChange(changes, area)) applyOwnEnvironment();
}
