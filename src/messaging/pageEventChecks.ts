/**
 * Shape checks for the page events. Any script on a host page can dispatch these events with any
 * `detail`, so the content script reads nothing from a page event without these functions. Each
 * one returns the checked value, or `undefined` when the event is to be dropped. None of them
 * throws (a `detail` can have a getter that throws), and none of them logs: a payload can hold a
 * session key, a user id, an email or a token.
 */
import {
    WORKER_ACTION,
    type EnvironmentName,
    type PageSessionAction,
    type SessionPayload,
} from './contract';

/** The actions that `RequestUDASessionData` may carry. Each other value is dropped. */
const PAGE_SESSION_ACTIONS: readonly PageSessionAction[] = [
    WORKER_ACTION.GET_USER_SESSION_DATA,
    WORKER_ACTION.GET_NEW_TOKEN,
    WORKER_ACTION.SIGN_IN,
    WORKER_ACTION.SIGN_IN_KEYCLOAK,
    WORKER_ACTION.SIGN_OUT,
];

/** The sign-in actions: only a trusted click on the panel allows them. */
export function isSignInAction(action: PageSessionAction): boolean {
    return (
        action === WORKER_ACTION.SIGN_IN ||
        action === WORKER_ACTION.SIGN_IN_KEYCLOAK
    );
}

/** Reads one property; a missing object, a missing key or a getter that throws gives `undefined`. */
function readKey(source: unknown, key: string): unknown {
    try {
        if (typeof source !== 'object' || source === null) return undefined;
        return (source as Record<string, unknown>)[key];
    } catch {
        return undefined;
    }
}

/** `event.detail`, or `undefined`. */
export function readDetail(event: Event): unknown {
    return readKey(event, 'detail');
}

/** `event.detail.data`, or `undefined` when `detail` or `data` is missing or cannot be read. */
export function readData(event: Event): unknown {
    return readKey(readDetail(event), 'data');
}

/** `RequestUDASessionData`: the action, when it is one that a page may ask for. */
export function checkSessionRequest(
    event: Event,
): PageSessionAction | undefined {
    const data = readData(event);
    return PAGE_SESSION_ACTIONS.find((action) => action === data);
}

/**
 * `UDAPageEnvironment`: `{ value }` for TEST or PROD, `{ value: undefined }` for an empty value
 * (it clears the page's choice), and `undefined` (drop the event) for anything else.
 */
export function checkPageEnvironment(
    event: Event,
): { value: EnvironmentName | undefined } | undefined {
    try {
        const detail = readDetail(event);
        if (typeof detail !== 'object' || detail === null) return undefined;
        // Read here, not through `readData`: a getter that throws drops the event, it is not "empty".
        const data = (detail as Record<string, unknown>).data;
        if (data === 'TEST' || data === 'PROD') return { value: data };
        if (data === undefined || data === null || data === '')
            return { value: undefined };
        return undefined;
    } catch {
        return undefined;
    }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTextOrNone(value: unknown): boolean {
    return value === undefined || value === null || typeof value === 'string';
}

/**
 * The session that the SDK creates (`UDASessionData`): `sessionKey` and `authenticationSource`
 * are text or null, `authenticated` is a boolean, `authData` holds `id`, `email` and `token`
 * (each text or null; `token` is null for a session of the Chrome identity flow before the token
 * service answers, and the Keycloak session of the worker holds `expiresAt` too), `csp` is an
 * object. Each key is optional here; a key of another type, and an unknown key's value, is left
 * as it is (the worker's `keyCloakStore` reads only the keys it knows).
 */
function isSessionPayload(value: unknown): value is SessionPayload {
    if (!isPlainObject(value)) return false;
    if (!isTextOrNone(value.sessionKey)) return false;
    if (!isTextOrNone(value.authenticationSource)) return false;
    if (
        value.authenticated !== undefined &&
        typeof value.authenticated !== 'boolean'
    )
        return false;
    const authData = value.authData;
    if (authData !== undefined && authData !== null) {
        if (!isPlainObject(authData)) return false;
        if (
            !isTextOrNone(authData.id) ||
            !isTextOrNone(authData.email) ||
            !isTextOrNone(authData.token)
        )
            return false;
        if (
            authData.expiresAt !== undefined &&
            authData.expiresAt !== null &&
            typeof authData.expiresAt !== 'number'
        )
            return false;
    }
    const csp = value.csp;
    if (csp !== undefined && csp !== null && !isPlainObject(csp)) return false;
    return true;
}

/**
 * `CreateUDASessionData`: the checked session, or `undefined`. The action that the page sends is
 * ignored: the action is always `createSession`. The page's object is copied (as JSON, which is
 * also what `runtime.sendMessage` does) before it is checked, so a getter cannot answer
 * differently the second time.
 */
export function checkCreateSession(event: Event): SessionPayload | undefined {
    try {
        const data = readData(event);
        if (data === undefined) return undefined;
        const copy: unknown = JSON.parse(JSON.stringify(data));
        return isSessionPayload(copy) ? copy : undefined;
    } catch {
        return undefined;
    }
}
