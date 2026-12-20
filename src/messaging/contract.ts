/**
 * The one definition of the messages between the page (panel and host page), the content script
 * and the background worker. Message names are defined only here; other files import them.
 *
 * Every string VALUE is fixed: host pages, the SDK and old extension versions that run next to
 * this one use them. Only the constant names are clean (the value `authtenicate` keeps its
 * spelling). This file imports no SDK and no React and has no side effect, so the small bundles
 * (`UDAHeaders`, `UDAInjectHeaders`) stay small. Use `import type` only, and prefer plain types.
 *
 * Page events are untrusted: any script on a host page can dispatch them. The content script
 * checks them; the payload types below describe the shapes it accepts.
 *
 * Path of a message:
 *   page --(DOM event on `document`)--> content script --(runtime message)--> worker
 *   worker --(tab message)--> content script --(DOM event on `document`)--> page
 */

// ---------------------------------------------------------------------------
// DOM events: page -> content script
// ---------------------------------------------------------------------------

/**
 * DOM events that the page dispatches on `document` and the content script listens to.
 * Sent by the panel (this repo) and by the SDK. `detail` is `{ data }` unless noted.
 */
export const PAGE_EVENT = {
    /**
     * Sent by the panel and by the SDK (with `getusersessiondata`). `detail.data` is a worker
     * action: `getusersessiondata`, `UDAGetNewToken`, `UDASignIn`, `UDASignInKeycloak` or
     * `UDASignOut`.
     */
    REQUEST_SESSION_DATA: 'RequestUDASessionData',
    /**
     * Sent by nothing in the Client or the SDK, and the worker has no action for it. The old
     * content script forwards `detail.data.action` to the worker; that forwarding is to be removed.
     * The name stays here so that the removal is documented.
     */
    DEBUG_SET: 'UDADebugSetEvent',
    /** Sent by the SDK (the panel listens to it too and clears its session). */
    GET_NEW_TOKEN: 'UDAGetNewToken',
    /** Sent by the panel (`runtimeEnvironment`): asks the worker for the environment. */
    GET_ENVIRONMENT: 'UDAGetEnvironment',
    /** Sent by the panel (`AuthContext`): asks the worker for a fresh access token. `detail` is empty. */
    REQUEST_ACCESS_TOKEN: 'UDARequestAccessToken',
    /** Sent by the panel (`runtimeEnvironment`) when the host page sets `environment`. */
    PAGE_ENVIRONMENT: 'UDAPageEnvironment',
    /** Sent by the panel (`AuthContext`): the session that the SDK created, to store in the worker. `detail` is `{ action, data }`. */
    CREATE_SESSION_DATA: 'CreateUDASessionData',
} as const;

export type PageEvent = (typeof PAGE_EVENT)[keyof typeof PAGE_EVENT];

// ---------------------------------------------------------------------------
// DOM events: content script -> page
// ---------------------------------------------------------------------------

/**
 * DOM events that the content script dispatches on `document` and the page listens to.
 * Each is sent by the content script; the panel listens to them. The SDK itself also sends
 * `UDAUserSessionData`, `UDAAuthenticatedUserSessionData` and `UDAAlertMessageData`.
 */
export const CONTENT_EVENT = {
    /** The answer to `UDAGetEnvironment`, or the worker's `UDAEnvironmentChanged`. `detail.data` is an `EnvironmentInfo` or null. */
    ENVIRONMENT_DATA: 'UDAEnvironmentData',
    /** The answer to `UDARequestAccessToken`: an `AccessTokenPayload` or null. */
    ACCESS_TOKEN_DATA: 'UDAAccessTokenData',
    /** An `AlertCode` (the worker's, or the content script's own `signin-failed` and `signin-reload`). Also used by the SDK. */
    ALERT_MESSAGE_DATA: 'UDAAlertMessageData',
    /** A session (JSON string or object) of a signed-out or Chrome identity user. Also used by the SDK. */
    USER_SESSION_DATA: 'UDAUserSessionData',
    /** A session (JSON string or object) of a signed-in user. Also used by the SDK. */
    AUTHENTICATED_USER_SESSION_DATA: 'UDAAuthenticatedUserSessionData',
} as const;

export type ContentEvent = (typeof CONTENT_EVENT)[keyof typeof CONTENT_EVENT];

// ---------------------------------------------------------------------------
// Page-internal events (the panel and the SDK in the same page; the content script does not see them)
// ---------------------------------------------------------------------------

/**
 * Events inside the page. They never reach the worker. The panel listens to `UDAClearSessionData`,
 * `UDAConfigUpdated` (a window event) and `UDAPlaybackCompleted`; the panel sends `UDASdkReady` on
 * `window`; `UDAPanelClosed` is the name that the panel gives `recordUserClickData`.
 */
export const PANEL_EVENT = {
    /** Listened to by the panel: the session is cleared. */
    CLEAR_SESSION_DATA: 'UDAClearSessionData',
    /** Listened to by the panel on `window`: an SDK setting (environment, URLs, realm) changed. */
    CONFIG_UPDATED: 'UDAConfigUpdated',
    /** Sent by the panel on `window` once the SDK is configured; documented for host pages. */
    SDK_READY: 'UDASdkReady',
    /** Listened to by the panel: a recording finished playing. */
    PLAYBACK_COMPLETED: 'UDAPlaybackCompleted',
    /** Sent by the panel: a click name for `recordUserClickData`, not a DOM event. */
    PANEL_CLOSED: 'UDAPanelClosed',
} as const;

export type PanelEvent = (typeof PANEL_EVENT)[keyof typeof PANEL_EVENT];

// ---------------------------------------------------------------------------
// Worker actions: content script -> worker (`runtime.sendMessage({ action, ... })`)
// ---------------------------------------------------------------------------

/**
 * The `action` of a message that the content script sends to the worker. The page chooses one of
 * these only through a page event (`RequestUDASessionData`, `UDAGetNewToken`, ...).
 */
export const WORKER_ACTION = {
    /** The page asks for its session. Sent by the SDK and by the panel. */
    GET_USER_SESSION_DATA: 'getusersessiondata',
    /** The page asks for a new token. Sent by the SDK. */
    GET_NEW_TOKEN: 'UDAGetNewToken',
    /** The Sign-in button. Sent by the panel; the worker may open a sign-in window. */
    SIGN_IN: 'UDASignIn',
    /** The Sign-in button, Keycloak chosen. Sent by the panel. */
    SIGN_IN_KEYCLOAK: 'UDASignInKeycloak',
    /** The Sign-out button. Sent by the panel. */
    SIGN_OUT: 'UDASignOut',
    /** The panel's access token is about to expire. Sent by the content script for `UDARequestAccessToken`. */
    RENEW_ACCESS_TOKEN: 'UDARenewAccessToken',
    /** The environment (TEST or PROD). Sent by the content script and by the options page (`Options.ts`). */
    GET_ENVIRONMENT: 'UDAGetEnvironment',
    /** Stores a session that the SDK created. Sent by the content script for `CreateUDASessionData`. */
    CREATE_SESSION: 'createSession',
    /**
     * The old Chrome identity sign-in (`LoginWithBrowser`). The value keeps its old spelling: do
     * not correct it.
     */
    AUTHENTICATE: 'authtenicate',
} as const;

export type WorkerAction = (typeof WORKER_ACTION)[keyof typeof WORKER_ACTION];

/**
 * The actions that a page may ask for through `RequestUDASessionData` (and `UDAGetNewToken`).
 * These are the actions that this event may carry.
 */
export type PageSessionAction =
    | typeof WORKER_ACTION.GET_USER_SESSION_DATA
    | typeof WORKER_ACTION.GET_NEW_TOKEN
    | typeof WORKER_ACTION.SIGN_IN
    | typeof WORKER_ACTION.SIGN_IN_KEYCLOAK
    | typeof WORKER_ACTION.SIGN_OUT;

// ---------------------------------------------------------------------------
// Tab actions: worker -> content script (`tabs.sendMessage({ action, data })`)
// ---------------------------------------------------------------------------

/**
 * The `action` of a message that the worker sends to a tab. The content script turns each one into
 * a DOM event for the page (`UDAEnvironmentChanged` becomes `UDAEnvironmentData`). The values of
 * the other three equal the names of the DOM events that they become.
 */
export const TAB_ACTION = {
    /** A session of a signed-out or Chrome identity user. */
    USER_SESSION_DATA: 'UDAUserSessionData',
    /** A session of a signed-in user (`data` is a JSON string). */
    AUTHENTICATED_USER_SESSION_DATA: 'UDAAuthenticatedUserSessionData',
    /** The options override changed; `data` is an `EnvironmentInfo`. */
    ENVIRONMENT_CHANGED: 'UDAEnvironmentChanged',
    /** A code for the user; `data` is an `AlertCode`. */
    ALERT_MESSAGE_DATA: 'UDAAlertMessageData',
} as const;

export type TabAction = (typeof TAB_ACTION)[keyof typeof TAB_ACTION];

// ---------------------------------------------------------------------------
// Alert codes (`UDAAlertMessageData`)
// ---------------------------------------------------------------------------

/**
 * The codes of `UDAAlertMessageData`. The worker sends them; the content script sends
 * `signin-failed` and `signin-reload` when the worker cannot answer; the page sends `login` itself
 * (`AuthService`). The panel shows a text for each code except `login` (`AuthContext`).
 */
export const ALERT_CODE = {
    /** Not signed in. */
    LOGIN: 'login',
    SIGNIN_NO_IDENTITY: 'signin-no-identity',
    SIGNIN_CANCELLED: 'signin-cancelled',
    SIGNIN_FAILED: 'signin-failed',
    SIGNIN_NETWORK: 'signin-network',
    SIGNIN_RELOAD: 'signin-reload',
    SESSION_EXPIRED: 'session-expired',
} as const;

export type AlertCode = (typeof ALERT_CODE)[keyof typeof ALERT_CODE];

// ---------------------------------------------------------------------------
// Payload types (plain types: no import)
// ---------------------------------------------------------------------------

/** TEST or PROD. */
export type EnvironmentName = 'TEST' | 'PROD';

/** Where the worker's environment choice comes from. */
export type EnvironmentSourceName =
    'page' | 'override' | 'stamp' | 'install-type' | 'default';

/** `detail` of a page event that carries one value. */
export interface DataDetail<T> {
    data: T;
}

/** The session that the worker or the SDK holds. The panel and the SDK may add more keys. */
export interface SessionPayload {
    sessionKey?: string;
    authenticated?: boolean;
    authenticationSource?: string;
    authData?: {
        id?: string;
        email?: string | null;
        /** Absent for a session of the Chrome identity flow before the token service answers. */
        token?: string;
        expiresAt?: number;
    };
    [key: string]: unknown;
}

/** The access token that the worker gives the panel. */
export interface AccessTokenPayload {
    token: string;
    expiresAt: number;
}

/** What the worker answers to `UDAGetEnvironment` and sends as `UDAEnvironmentChanged`. */
export interface EnvironmentInfo {
    environment: EnvironmentName;
    source: EnvironmentSourceName;
    installType?: string;
    /** The tier stamp of the build; a TEST stamp locks the build to TEST. */
    tierStamp?: EnvironmentName;
}

/** `RequestUDASessionData`: `detail.data` is the action. */
export type RequestSessionDataDetail = DataDetail<PageSessionAction>;

/** `UDADebugSetEvent` (to be removed): the forwarding sends `action` and `value` to the worker. */
export type DebugSetDetail = DataDetail<{ action: string; value?: unknown }>;

/** `UDAGetNewToken`: `detail.data` is the action. */
export type GetNewTokenDetail = DataDetail<typeof WORKER_ACTION.GET_NEW_TOKEN>;

/** `UDAGetEnvironment`: `detail.data` is the action. */
export type GetEnvironmentDetail = DataDetail<
    typeof WORKER_ACTION.GET_ENVIRONMENT
>;

/** `UDAPageEnvironment`: the environment that the host page chose. */
export type PageEnvironmentDetail = DataDetail<EnvironmentName>;

/** `CreateUDASessionData`: the action is always `createSession`. */
export interface CreateSessionDetail {
    action: typeof WORKER_ACTION.CREATE_SESSION;
    data: SessionPayload;
}

/** `UDAEnvironmentData`: the environment, or null when the worker did not answer. */
export type EnvironmentDataDetail = DataDetail<EnvironmentInfo | null>;

/** `UDAAccessTokenData`: a token, or null when there is no Keycloak session. */
export type AccessTokenDataDetail = DataDetail<AccessTokenPayload | null>;

/** `UDAAlertMessageData`. */
export type AlertDetail = DataDetail<AlertCode>;

/** `UDAUserSessionData` and `UDAAuthenticatedUserSessionData`: a session object or its JSON text. */
export type SessionDataDetail = DataDetail<SessionPayload | string>;

/** A message from the content script to the worker. */
export interface WorkerRequest {
    action: WorkerAction;
    /** The action again, or the payload of `createSession`. */
    data?: unknown;
    /** The environment that the host page set, sent with every message so the worker uses it. */
    pageEnvironment?: EnvironmentName;
}

/** The worker's answer to a `WorkerRequest`. `UDAGetEnvironment` answers an `EnvironmentInfo` instead. */
export interface WorkerResponse {
    success: boolean;
    error?: string;
    /** Only for `UDARenewAccessToken`. */
    accessToken?: AccessTokenPayload | null;
}

/** A message from the worker to a tab; the `data` of each action has its own type. */
export type TabMessage =
    | {
          action: typeof TAB_ACTION.USER_SESSION_DATA;
          data: SessionPayload | string;
      }
    | {
          action: typeof TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA;
          data: SessionPayload | string;
      }
    | {
          action: typeof TAB_ACTION.ENVIRONMENT_CHANGED;
          data: EnvironmentInfo | null;
      }
    | { action: typeof TAB_ACTION.ALERT_MESSAGE_DATA; data: AlertCode };
