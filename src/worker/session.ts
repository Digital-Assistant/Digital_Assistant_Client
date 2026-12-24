/**
 * The session of the signed-in user in the background worker: the Keycloak session, the session
 * of the Chrome identity flow (compatibility) and what goes to the tab.
 *
 * In the import order of `src/worker/` it comes after `environment` and imports only that one.
 */
import {
    getUDASessionName,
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
    getKeycloakTokens,
    refreshKeycloakTokens,
    signOutOfKeycloak,
    type KeycloakSettings,
    type KeycloakTokens,
} from '../browser-auth/LoginWithKeycloak';
import { buildConfig } from '../config/buildConfig';
import { ALERT_CODE, TAB_ACTION, WORKER_ACTION } from '../messaging/contract';
import { anyBrowser, currentEnvironment } from './environment';

const UDASessionName = getUDASessionName();

let sessionData: UDASessionData = new UDASessionData();

/** The session that the worker holds in memory. */
export function currentSession(): UDASessionData {
    return sessionData;
}

/** Gets a session key from the Server when the held session has none. */
export async function ensureSessionKey() {
    if (!sessionData.sessionKey)
        sessionData = await UDAGetSessionKey(sessionData);
}

/**
 * Keycloak sign-in (authorization code + PKCE, public client, no secret). Settings come from the
 * build (keycloakPublicClientId, the environment's keycloakUrl, keycloakRealm); null = this build
 * has no public client, so only the Chrome identity flow exists.
 */
export function keycloakSettings(): KeycloakSettings | null {
    const environment = currentEnvironment();
    const baseUrl = buildConfig[environment].keycloakUrl;
    const { keycloakRealm: realm, keycloakPublicClientId: clientId } =
        buildConfig;
    // users sign in with Google only (no Keycloak password): the window goes straight to Google.
    // A realm without that alias ignores the hint and shows its own page.
    const idpHint = buildConfig.keycloakIdpHint || DEFAULT_IDP_HINT;
    return baseUrl && realm && clientId
        ? { baseUrl, realm, clientId, idpHint }
        : null;
}

/** Identity provider alias sent as kc_idp_hint when the build names none. */
const DEFAULT_IDP_HINT = 'google';

/** The worker's SDK sends the Keycloak access token on its calls and asks for a fresh one before it expires. */
function applyKeycloakToken(tokens: KeycloakTokens) {
    setAuthToken({
        token: tokens.accessToken,
        expiresAt: tokens.expiresAt,
        authsource: 'keycloak',
        sub: tokens.sub,
    });
    setAuthTokenRenewer(async () => {
        const settings = keycloakSettings();
        const next = settings ? await getKeycloakTokens(settings) : null;
        return next
            ? {
                  token: next.accessToken,
                  expiresAt: next.expiresAt,
                  authsource: 'keycloak',
                  sub: next.sub,
              }
            : null;
    });
}

/** The stored session if it came from the Keycloak sign-in. */
async function storedKeycloakSession(): Promise<UDASessionData | null> {
    let stored = await UDAStorageService.get(UDASessionName);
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
    tabId: number | undefined,
    action: string,
    data: string,
) {
    if (tabId === undefined) {
        // not asked by a tab: the SDK finds the active tab itself
        await UDASendSessionData(sessionData, action, data);
        return;
    }
    await anyBrowser.tabs.sendMessage(tabId, { action, data });
}

/**
 * A stored Keycloak session: refresh the access token if needed (`force`: the Server refused it) and
 * send the session to the tab. False when there is none, or Keycloak ended it (the stored session
 * is dropped, so the caller continues signed out).
 */
export async function resumeKeycloakSession(
    tabId: number | undefined,
    force = false,
): Promise<boolean> {
    const stored = await storedKeycloakSession();
    if (!stored) return false;
    const settings = keycloakSettings();
    const tokens = settings
        ? await (force
              ? refreshKeycloakTokens(settings)
              : getKeycloakTokens(settings))
        : null;
    if (!tokens) {
        clearAuthToken();
        await UDAStorageService.remove(UDASessionName);
        sessionData = new UDASessionData();
        return false;
    }
    applyKeycloakToken(tokens);
    sessionData = stored;
    sessionData.authData = {
        ...sessionData.authData,
        token: tokens.accessToken,
        expiresAt: tokens.expiresAt,
    } as UDASessionData['authData'];
    await UDAStorageService.add(sessionData, UDASessionName);
    await sendToTab(
        tabId,
        TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA,
        JSON.stringify(sessionData),
    );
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
) {
    applyKeycloakToken(tokens);
    await ensureSessionKey();
    const email = tokens.email
        ? await UDADigestMessage(tokens.email, 'SHA-512')
        : null;
    const account = await apiClient.post(ENDPOINT.CheckUserId, {
        authid: tokens.sub,
        emailid: email,
        authsource: 'keycloak',
    });
    const userId = account?.data?.id;
    if (userId === undefined || userId === null)
        throw new Error('checkauthid returned no user id');
    await apiClient.post(ENDPOINT.CheckUserSession, {
        userauthid: userId,
        usersessionid: sessionData.sessionKey,
    });
    sessionData.authenticated = true;
    sessionData.authenticationSource = 'keycloak';
    // the Server's owner key of a Keycloak user is this row id; the panel compares it with authData.id
    sessionData.authData = {
        id: String(userId),
        email,
        token: tokens.accessToken,
        expiresAt: tokens.expiresAt,
    } as UDASessionData['authData'];
    await UDAStorageService.add(sessionData, UDASessionName);
    await sendToTab(
        tabId,
        TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA,
        JSON.stringify(sessionData),
    );
}

/**
 * The session of the Chrome identity flow (compatibility until PK15), as before the Keycloak sign-in.
 * @future legacySession - needed until PK15; do not delete before then
 */
export async function legacySession(action: string) {
    const storedSessionData = await UDAStorageService.get(UDASessionName);
    if (!storedSessionData) {
        sessionData = await UDAGetSessionKey(sessionData);
        await LoginWithBrowser(sessionData, false);
    } else {
        // looks like browser storage might have changed so changing the reading the data has been changed. For to work with old version have added the new code to else if statement
        if (
            storedSessionData.hasOwnProperty('sessionKey') &&
            storedSessionData['sessionKey'] &&
            typeof storedSessionData['sessionKey'] != 'object'
        ) {
            sessionData = storedSessionData;
            if (action === WORKER_ACTION.GET_NEW_TOKEN) {
                await generateNewToken();
            } else if (
                storedSessionData.hasOwnProperty('authenticated') &&
                storedSessionData.authenticated
            ) {
                await UDASendSessionData(sessionData);
            } else {
                await LoginWithBrowser(sessionData, false);
            }
        } else if (
            storedSessionData.hasOwnProperty(UDASessionName) &&
            storedSessionData[UDASessionName].hasOwnProperty('sessionKey') &&
            storedSessionData[UDASessionName]['sessionKey'] &&
            typeof storedSessionData[UDASessionName]['sessionKey'] != 'object'
        ) {
            sessionData = storedSessionData[UDASessionName];
            if (
                storedSessionData.hasOwnProperty('authenticated') &&
                storedSessionData.authenticated
            ) {
                await UDASendSessionData(sessionData);
            } else {
                await LoginWithBrowser(sessionData, false);
            }
        } else {
            sessionData = await UDAGetSessionKey(sessionData);
            await LoginWithBrowser(sessionData, false);
        }
    }
}

/** Sign-out: ends the Keycloak session (if any) and forgets the stored session and tokens. */
export async function signOut() {
    clearAuthToken();
    await UDAStorageService.remove(UDASessionName);
    sessionData = new UDASessionData();
    await signOutOfKeycloak(keycloakSettings());
}

/** A fresh access token for the panel, or null when there is no Keycloak session. */
export async function panelAccessToken(
    tabId: number | undefined,
): Promise<{ token: string; expiresAt: number } | null> {
    const settings = keycloakSettings();
    if (!settings || !(await storedKeycloakSession())) return null;
    const tokens = await getKeycloakTokens(settings);
    if (!tokens) {
        // Keycloak ended the session (refresh token expired or revoked): sign out here, the panel shows the Sign-in button
        clearAuthToken();
        await UDAStorageService.remove(UDASessionName);
        sessionData = new UDASessionData();
        await sendToTab(
            tabId,
            TAB_ACTION.ALERT_MESSAGE_DATA,
            ALERT_CODE.SESSION_EXPIRED,
        );
        return null;
    }
    return { token: tokens.accessToken, expiresAt: tokens.expiresAt };
}

async function generateNewToken() {
    // No log line here: `sessionData` holds the session key, the user id, the email and the token.
    await UDABindAuthenticatedAccount(sessionData, true);
}
