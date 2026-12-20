// Migrated to use @udan/digital-assistant-sdk package
import { checkBrowser, checkScreenSize } from '@udan/digital-assistant-sdk';
import {
    ALERT_CODE,
    CONTENT_EVENT,
    PAGE_EVENT,
    TAB_ACTION,
    WORKER_ACTION,
    type AccessTokenDataDetail,
    type AlertCode,
    type AlertDetail,
    type CreateSessionDetail,
    type DebugSetDetail,
    type EnvironmentDataDetail,
    type EnvironmentInfo,
    type EnvironmentName,
    type GetNewTokenDetail,
    type PageEnvironmentDetail,
    type PageEvent,
    type RequestSessionDataDetail,
    type SessionDataDetail,
    type TabMessage,
    type WorkerAction,
    type WorkerRequest,
    type WorkerResponse,
} from './messaging/contract';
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
    /** Listens to a page event. The page sends a `CustomEvent`, so the handler is typed with one. */
    const onPageEvent = function <Detail>(
        type: PageEvent,
        handler: (event: CustomEvent<Detail>) => void,
    ) {
        // Cast: `addEventListener` types a handler for `Event`; each of these events is a
        // `CustomEvent` (its `detail` is not checked here yet).
        document.addEventListener(type, handler as EventListener);
    };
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
    onPageEvent<RequestSessionDataDetail>(
        PAGE_EVENT.REQUEST_SESSION_DATA,
        function (data) {
            const action = data.detail.data;
            const signIn =
                action === WORKER_ACTION.SIGN_IN ||
                action === WORKER_ACTION.SIGN_IN_KEYCLOAK;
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
                            /context invalidated/i.test(
                                String(err && err.message),
                            )
                                ? ALERT_CODE.SIGNIN_RELOAD
                                : ALERT_CODE.SIGNIN_FAILED,
                        );
                },
            );
        },
    );

    onPageEvent<DebugSetDetail>(PAGE_EVENT.DEBUG_SET, function (data) {
        sendToBackground({
            // Cast: the page chooses this action. The forwarding is to be removed.
            action: data.detail.data.action as WorkerAction,
            data: data.detail.data.value,
        });
    });

    onPageEvent<GetNewTokenDetail>(PAGE_EVENT.GET_NEW_TOKEN, function (data) {
        sendToBackground({ action: data.detail.data, data: data.detail.data });
    });

    /**
     * environment (TEST or PROD): the page asks, the background answers with
     * {environment, source}; the page is told again when the options override changes.
     */
    onPageEvent<undefined>(PAGE_EVENT.GET_ENVIRONMENT, function () {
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
    onPageEvent<undefined>(PAGE_EVENT.REQUEST_ACCESS_TOKEN, function () {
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

    onPageEvent<PageEnvironmentDetail | undefined>(
        PAGE_EVENT.PAGE_ENVIRONMENT,
        function (data) {
            pageEnvironment =
                data.detail && data.detail.data ? data.detail.data : undefined;
        },
    );

    /**
     * create keycloak storage to browserVar
     */
    onPageEvent<CreateSessionDetail>(
        PAGE_EVENT.CREATE_SESSION_DATA,
        function (data) {
            sendToBackground({
                action: data.detail.action,
                data: data.detail.data,
            });
        },
    );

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
