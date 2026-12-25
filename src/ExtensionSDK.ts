// Migrated to use @udan/digital-assistant-sdk package
// Only the small entry of the SDK: this script runs on every page, and the main entry is about
// 900 KB. `tests/contentScriptImports.test.ts` fails on another package here or in an imported file.
import {
    checkBrowser,
    checkScreenSize,
} from '@udan/digital-assistant-sdk/browser-env';
import {
    ALERT_CODE,
    CONTENT_EVENT,
    PAGE_EVENT,
    TAB_ACTION,
    WORKER_ACTION,
    type AccessTokenDataDetail,
    type AlertCode,
    type AlertDetail,
    type EnvironmentDataDetail,
    type EnvironmentInfo,
    type EnvironmentName,
    type PageEvent,
    type SessionDataDetail,
    type TabMessage,
    type WorkerRequest,
    type WorkerResponse,
} from './messaging/contract';
import {
    checkCreateSession,
    checkPageEnvironment,
    checkSessionRequest,
    isSignInAction,
} from './messaging/pageEventChecks';
import {
    isTrustedPanelClick,
    takeTrustedClick,
} from './messaging/trustedClick';
import { showDisabledScreenAlert } from './util/screenAlert';

const { enableUDAPlugin, udaBrowserVar, udaIdentifiedBrowser } = checkBrowser();

const screenResult = checkScreenSize();

if (enableUDAPlugin === false) {
    // `udaIdentifiedBrowser` is null for a browser that the SDK does not know.
    console.log('Plugin disabled for browser: ' + udaIdentifiedBrowser?.name);
} else if (screenResult.enablePluginForScreen === false) {
    showDisabledScreenAlert(screenResult);
} else {
    console.log('Browser Enabled');
    // The SDK types `udaBrowserVar` as `any`; this annotation gives it the Chrome API types.
    const browserVar: typeof chrome = udaBrowserVar;
    // lets the page-side code tell the extension from a host-page (CDN) load
    document.documentElement.setAttribute('data-udan-extension', '1');
    const s1 = document.createElement('script');
    const scriptPath = browserVar?.runtime?.getURL('assets/UDASdk.js');
    s1.src = scriptPath;
    s1.onload = function () {};
    (document.body || document.documentElement).appendChild(s1);

    // Environment of the page (set by the page through UDAPluginSDK({environment})), if any.
    // It is sent with every message so the background uses it for that page's requests.
    let pageEnvironment: EnvironmentName | undefined;
    const sendToBackground = function (message: WorkerRequest) {
        return browserVar.runtime.sendMessage<
            WorkerRequest,
            WorkerResponse | undefined
        >(
            pageEnvironment
                ? Object.assign({}, message, {
                      pageEnvironment: pageEnvironment,
                  })
                : message,
        );
    };
    /**
     * Listens to a page event. Any script on the page can dispatch it with any `detail`, so a
     * handler reads the event only through `pageEventChecks.ts`.
     */
    const onPageEvent = function (
        type: PageEvent,
        handler: (event: Event) => void,
    ) {
        document.addEventListener(type, handler);
    };

    // The time of the last trusted click on the panel, or null. A sign-in request uses it up.
    // The listener is on `window` in the capture phase: the content script runs in an isolated
    // world, so a page script cannot remove it or stop the event before it.
    let trustedClickAt: number | null = null;
    window.addEventListener(
        'click',
        function (event) {
            if (isTrustedPanelClick(event)) trustedClickAt = Date.now();
        },
        true,
    );
    const dispatchToPage = function <Detail>(type: string, detail: Detail) {
        document.dispatchEvent(
            new CustomEvent(type, {
                detail: detail,
                bubbles: false,
                cancelable: false,
            }),
        );
    };
    const sendEnvironmentToPage = function (data: EnvironmentInfo | null) {
        const detail: EnvironmentDataDetail = { data: data };
        dispatchToPage(CONTENT_EVENT.ENVIRONMENT_DATA, detail);
    };
    const sendAccessTokenToPage = function (
        data: AccessTokenDataDetail['data'],
    ) {
        const detail: AccessTokenDataDetail = { data: data };
        dispatchToPage(CONTENT_EVENT.ACCESS_TOKEN_DATA, detail);
    };
    const sendAlertToPage = function (code: AlertCode) {
        const detail: AlertDetail = { data: code };
        dispatchToPage(CONTENT_EVENT.ALERT_MESSAGE_DATA, detail);
    };

    /**
     * Sign-in: the worker answers with a session or a message code. When it cannot (it failed, or
     * the extension was reloaded and this page still runs the old content script), the panel is
     * told here; otherwise the Sign-in button would seem to do nothing.
     */
    onPageEvent(PAGE_EVENT.REQUEST_SESSION_DATA, function (event) {
        // Only the five actions of `PageSessionAction` pass; any other value is dropped.
        const action = checkSessionRequest(event);
        if (action === undefined) return;
        const signIn = isSignInAction(action);
        if (signIn) {
            // A sign-in needs a trusted click on the panel at most 2 s ago; the click is used up.
            const decision = takeTrustedClick(trustedClickAt, Date.now());
            trustedClickAt = decision.clickAt;
            if (!decision.allowed) {
                sendAlertToPage(ALERT_CODE.SIGNIN_FAILED);
                return;
            }
        }
        let answer: Promise<WorkerResponse | undefined>;
        try {
            answer = Promise.resolve(
                sendToBackground({ action: action, data: action }),
            );
        } catch (err) {
            answer = Promise.reject(err);
        }
        answer.then(
            function (response) {
                if (signIn && (!response || response.success === false))
                    sendAlertToPage(ALERT_CODE.SIGNIN_FAILED);
            },
            function (err: { message?: unknown } | null | undefined) {
                if (signIn)
                    sendAlertToPage(
                        /context invalidated/i.test(String(err && err.message))
                            ? ALERT_CODE.SIGNIN_RELOAD
                            : ALERT_CODE.SIGNIN_FAILED,
                    );
            },
        );
    });

    // `UDADebugSetEvent` has no listener: nothing sends it and the worker has no action for it.

    // The action is fixed: whatever the page sends in `detail`, the worker gets `UDAGetNewToken`.
    onPageEvent(PAGE_EVENT.GET_NEW_TOKEN, function () {
        sendToBackground({
            action: WORKER_ACTION.GET_NEW_TOKEN,
            data: WORKER_ACTION.GET_NEW_TOKEN,
        });
    });

    /**
     * environment (TEST or PROD): the page asks, the background answers with
     * {environment, source}; the page is told again when the options override changes.
     */
    onPageEvent(PAGE_EVENT.GET_ENVIRONMENT, function () {
        Promise.resolve(
            browserVar.runtime.sendMessage<
                WorkerRequest,
                EnvironmentInfo | null
            >({ action: WORKER_ACTION.GET_ENVIRONMENT }),
        )
            .then(sendEnvironmentToPage)
            .catch(function () {
                sendEnvironmentToPage(null);
            });
    });

    /**
     * Keycloak sign-in: the panel asks for a fresh access token before its own expires. The worker
     * answers with {token, expiresAt} or null; the refresh token never leaves the worker.
     */
    onPageEvent(PAGE_EVENT.REQUEST_ACCESS_TOKEN, function () {
        Promise.resolve(
            sendToBackground({ action: WORKER_ACTION.RENEW_ACCESS_TOKEN }),
        )
            .then(function (response) {
                sendAccessTokenToPage(
                    response && response.accessToken
                        ? response.accessToken
                        : null,
                );
            })
            .catch(function () {
                sendAccessTokenToPage(null);
            });
    });

    // TEST, PROD or an empty value (clears it); any other value or shape is dropped.
    onPageEvent(PAGE_EVENT.PAGE_ENVIRONMENT, function (event) {
        const checked = checkPageEnvironment(event);
        if (checked) pageEnvironment = checked.value;
    });

    /**
     * create keycloak storage to browserVar. The action is always `createSession`; the page
     * chooses only the session, and a session of a wrong shape is dropped.
     */
    onPageEvent(PAGE_EVENT.CREATE_SESSION_DATA, function (event) {
        const session = checkCreateSession(event);
        if (session === undefined) return;
        sendToBackground({
            action: WORKER_ACTION.CREATE_SESSION,
            data: session,
        });
    });

    browserVar.runtime.onMessage.addListener(function (request: TabMessage) {
        if (request.action === TAB_ACTION.USER_SESSION_DATA) {
            const detail: SessionDataDetail = { data: request.data };
            dispatchToPage(CONTENT_EVENT.USER_SESSION_DATA, detail);
        } else if (
            request.action === TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA
        ) {
            const detail: SessionDataDetail = { data: request.data };
            dispatchToPage(
                CONTENT_EVENT.AUTHENTICATED_USER_SESSION_DATA,
                detail,
            );
        } else if (request.action === TAB_ACTION.ENVIRONMENT_CHANGED) {
            sendEnvironmentToPage(request.data);
        } else if (request.action === TAB_ACTION.ALERT_MESSAGE_DATA) {
            const detail: AlertDetail = { data: request.data };
            dispatchToPage(CONTENT_EVENT.ALERT_MESSAGE_DATA, detail);
        }
    });
}
