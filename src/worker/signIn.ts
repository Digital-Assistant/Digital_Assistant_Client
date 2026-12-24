/**
 * The Sign-in button in the background worker: which flow runs and what the tab hears.
 *
 * A sign-in that opens a window has three parts: `startSignIn` in one queued task,
 * `openSignInWindow` outside the queue (the user takes as long as they want), `finishSignIn` in a
 * second task. `router.ts` puts the two tasks in the queue.
 *
 * In the import order of `src/worker/` it comes after `environment` and `session`.
 */
import { hasClientSecret } from '@udan/digital-assistant-sdk';

import { getBrowserIdentity } from '../browser-auth/LoginWithBrowser';
import {
    KeycloakAuthError,
    saveKeycloakTokens,
    signInWithKeycloak,
    type KeycloakSettings,
    type KeycloakTokens,
} from '../browser-auth/LoginWithKeycloak';
import { describeError } from '../util/describeError';
import { forgetAttempts } from '../util/sharedAttempt';
import {
    ALERT_CODE,
    TAB_ACTION,
    WORKER_ACTION,
    type AlertCode,
} from '../messaging/contract';
import {
    bindKeycloakSession,
    currentSession,
    legacySession,
    resumeKeycloakSession,
    sendToTab,
    signOutCount,
    type WorkerTask,
} from './session';

/** A sign-in that needs the Keycloak window. */
export interface PendingSignIn {
    settings: KeycloakSettings;
    loginHint?: string;
    /** The sign-outs of the environment when the sign-in started. */
    signOuts: number;
}

export type SignInOutcome = { tokens: KeycloakTokens } | { error: unknown };

/**
 * The Chrome identity flow ends at the token service, which needs the client secret. Builds never
 * carry one (check-env-keys.sh); only a local test build has it added to its own copy.
 */
export function chromeIdentityCanSignIn(): boolean {
    return hasClientSecret();
}

/**
 * Sign-in button, first task. A Chrome identity keeps the Chrome identity flow (compatibility
 * until PK15) when that flow can finish (a build with the client secret) and the user did not
 * choose Keycloak; otherwise the Keycloak sign-in runs: silently first, then in a window. A build
 * without the public client keeps the old answer. Returns what the window needs, or null when the
 * sign-in is over. Every way out sends the tab a session or a message code, or throws (the content
 * script then shows "signin-failed").
 */
export async function startSignIn(
    tabId: number | undefined,
    keycloakChosen: boolean,
    task: WorkerTask,
): Promise<PendingSignIn | null> {
    // the user asks to sign in: try again, whatever failed before
    forgetAttempts(task.environment);
    if (await resumeKeycloakSession(tabId, task)) return null;
    const { settings, environment } = task;
    const identity = await getBrowserIdentity();
    task.signal.throwIfAborted();
    if (
        !settings ||
        (identity && !keycloakChosen && chromeIdentityCanSignIn())
    ) {
        if (!identity) {
            // the button did nothing before: tell the user why
            await sendToTab(
                task,
                tabId,
                TAB_ACTION.ALERT_MESSAGE_DATA,
                ALERT_CODE.SIGNIN_NO_IDENTITY,
            );
            return null;
        }
        await legacySession(WORKER_ACTION.GET_USER_SESSION_DATA, task);
        // the token service gave no token: that flow stops without a word, so say it here
        if (!currentSession(environment).authData?.token)
            await sendToTab(
                task,
                tabId,
                TAB_ACTION.ALERT_MESSAGE_DATA,
                ALERT_CODE.SIGNIN_FAILED,
            );
        return null;
    }
    return {
        settings,
        loginHint: identity?.email,
        signOuts: signOutCount(environment),
    };
}

/** The Keycloak sign-in itself, outside the queue: it stores nothing. */
export async function openSignInWindow({
    settings,
    loginHint,
}: PendingSignIn): Promise<SignInOutcome> {
    try {
        return {
            tokens: await signInWithKeycloak(settings, {
                interactive: true,
                loginHint,
            }),
        };
    } catch (error) {
        return { error };
    }
}

/**
 * Sign-in, second task, for the environment of the first one: saves the tokens and binds the
 * session. After a sign-out of that environment in the meantime it saves nothing.
 */
export async function finishSignIn(
    tabId: number | undefined,
    pending: PendingSignIn,
    outcome: SignInOutcome,
    task: WorkerTask,
) {
    forgetAttempts(task.environment);
    if (signOutCount(task.environment) !== pending.signOuts) {
        // without an answer the panel stays on "Signing in…"
        await sendToTab(
            task,
            tabId,
            TAB_ACTION.ALERT_MESSAGE_DATA,
            ALERT_CODE.SIGNIN_CANCELLED,
        );
        return;
    }
    try {
        if ('error' in outcome) throw outcome.error;
        await saveKeycloakTokens(pending.settings, outcome.tokens, task.signal);
        await bindKeycloakSession(outcome.tokens, tabId, task);
    } catch (err) {
        console.warn(
            '[UDA Background] Keycloak sign-in did not complete:',
            describeError(err),
        );
        await sendToTab(
            task,
            tabId,
            TAB_ACTION.ALERT_MESSAGE_DATA,
            signInFailureCode(err),
        );
    }
}

/** What the panel shows when the sign-in did not complete (texts live in the panel): cancelled, no connection, or failed. */
function signInFailureCode(err: unknown): AlertCode {
    if (err instanceof KeycloakAuthError) {
        if (err.code === 'cancelled') return ALERT_CODE.SIGNIN_CANCELLED;
        return err.code.startsWith('http_5')
            ? ALERT_CODE.SIGNIN_NETWORK
            : ALERT_CODE.SIGNIN_FAILED;
    }
    const message = (err as Error)?.message || '';
    return err instanceof TypeError ||
        /network|failed to fetch|timeout/i.test(message)
        ? ALERT_CODE.SIGNIN_NETWORK
        : ALERT_CODE.SIGNIN_FAILED;
}
