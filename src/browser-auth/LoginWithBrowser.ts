/**
 * Browser Extension Authentication Adapter
 *
 * This file contains browser-extension-specific authentication logic that uses
 * the Chrome Identity API. This CANNOT be moved to the core package because:
 * - chrome.identity API only works in browser extensions
 * - Requires extension manifest permissions (identity, identity.email)
 *
 * For standalone SDK usage, implement alternative authentication methods
 * (OAuth, JWT, etc.) that don't rely on browser extension APIs.
 *
 * @future loginWithBrowser - the old Chrome identity flow; needed until PK15, do not delete before then
 */

import {
    UDADigestMessage,
    UDABindAuthenticatedAccount,
    UDASendSessionData,
    UDASessionData,
    getBrowserVar,
} from '@udan/digital-assistant-sdk';
import { ALERT_CODE, CONTENT_EVENT } from '../messaging/contract';

/** The queued task of the worker that runs the flow (`src/worker/queue.ts`). */
export interface LoginTask {
    /** Aborts when the task is given up: nothing is written or sent after that. */
    readonly signal: AbortSignal;
    /** Runs an SDK call that writes on its own: the task is not given up inside it. */
    hold<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Authenticate user using Chrome Identity API (Browser Extension Only)
 *
 * This function:
 * 1. Gets user profile from Chrome Identity API
 * 2. Encrypts user ID and email using SHA-512
 * 3. Binds the authenticated account using core package utilities
 *
 * @param sessionData - The UDA session data object
 * @param renewToken - Whether to renew the authentication token
 * @param task - The queued task that runs this
 * @returns Promise<boolean> - true if login successful, false otherwise
 *
 * @example
 * ```typescript
 * const sessionData = new UDASessionData();
 * await LoginWithBrowser(sessionData, false, task);
 * ```
 */
export const LoginWithBrowser = async (
    sessionData: UDASessionData,
    renewToken: boolean,
    task: LoginTask,
): Promise<boolean> => {
    const browserVar = getBrowserVar();
    sessionData.authenticationSource = 'google';

    // Chrome Identity API - only available in browser extensions with proper permissions
    // Requires: "identity" and "identity.email" permissions in manifest.json
    const data = await browserVar.identity.getProfileUserInfo({
        accountStatus: 'ANY',
    });

    task.signal.throwIfAborted();
    if (data && data?.id !== '' && data?.email !== '') {
        sessionData.authenticated = true;
        sessionData.authData = data;

        // Encrypt user ID and email for privacy
        const encryptedId = await UDADigestMessage(data.id, 'SHA-512');
        task.signal.throwIfAborted();
        sessionData.authData.id = encryptedId;

        const encryptedEmail = await UDADigestMessage(data.email, 'SHA-512');
        task.signal.throwIfAborted();
        sessionData.authData.email = encryptedEmail;

        // Bind the authenticated account using core package utility
        await task.hold(() =>
            UDABindAuthenticatedAccount(sessionData, renewToken),
        );
    } else {
        // Send alert if authentication fails
        await UDASendSessionData(
            sessionData,
            CONTENT_EVENT.ALERT_MESSAGE_DATA,
            ALERT_CODE.LOGIN,
        );
    }

    return true;
};

/** The browser's signed-in profile (id and email), or null when none is signed in or the API is missing. */
export const getBrowserIdentity = async (): Promise<{
    id: string;
    email: string;
} | null> => {
    try {
        const data = await (
            getBrowserVar() as any
        ).identity?.getProfileUserInfo?.({ accountStatus: 'ANY' });
        return data?.id && data?.email
            ? { id: data.id, email: data.email }
            : null;
    } catch {
        return null;
    }
};
