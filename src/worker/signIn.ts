/**
 * The Sign-in button in the background worker: which flow runs and what the tab hears.
 *
 * In the import order of `src/worker/` it comes after `environment` and `session`.
 */
import { hasClientSecret } from '@udan/digital-assistant-sdk';

import { getBrowserIdentity } from '../browser-auth/LoginWithBrowser';
import {
    KeycloakAuthError,
    signInWithKeycloak,
} from '../browser-auth/LoginWithKeycloak';
import { describeError } from '../util/describeError';
import {
    ALERT_CODE,
    TAB_ACTION,
    WORKER_ACTION,
    type AlertCode,
} from '../messaging/contract';
import {
    bindKeycloakSession,
    currentSession,
    keycloakSettings,
    legacySession,
    resumeKeycloakSession,
    sendToTab,
} from './session';

/**
 * The Chrome identity flow ends at the token service, which needs the client secret. Builds never
 * carry one (check-env-keys.sh); only a local test build has it added to its own copy.
 */
export function chromeIdentityCanSignIn(): boolean {
    return hasClientSecret();
}

/**
 * Sign-in button. A Chrome identity keeps the Chrome identity flow (compatibility until PK15)
 * when that flow can finish (a build with the client secret) and the user did not choose
 * Keycloak; otherwise the Keycloak sign-in runs: silently first, then in a window. A build
 * without the public client keeps the old answer. Every way out sends the tab a session or a
 * message code, or throws (the content script then shows "signin-failed").
 */
export async function signIn(
    tabId: number | undefined,
    keycloakChosen: boolean,
) {
    if (await resumeKeycloakSession(tabId)) return;
    const settings = keycloakSettings();
    const identity = await getBrowserIdentity();
    if (
        !settings ||
        (identity && !keycloakChosen && chromeIdentityCanSignIn())
    ) {
        if (!identity) {
            // the button did nothing before: tell the user why
            await sendToTab(
                tabId,
                TAB_ACTION.ALERT_MESSAGE_DATA,
                ALERT_CODE.SIGNIN_NO_IDENTITY,
            );
            return;
        }
        await legacySession(WORKER_ACTION.GET_USER_SESSION_DATA);
        // the token service gave no token: that flow stops without a word, so say it here
        if (!currentSession().authData?.token)
            await sendToTab(
                tabId,
                TAB_ACTION.ALERT_MESSAGE_DATA,
                ALERT_CODE.SIGNIN_FAILED,
            );
        return;
    }
    try {
        const tokens = await signInWithKeycloak(settings, {
            interactive: true,
            loginHint: identity?.email,
        });
        await bindKeycloakSession(tokens, tabId);
    } catch (err) {
        console.warn(
            '[UDA Background] Keycloak sign-in did not complete:',
            describeError(err),
        );
        await sendToTab(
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
