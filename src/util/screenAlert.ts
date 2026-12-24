import { safeExecute } from './safeExecute';

export interface ScreenResolutionDetails {
    rawWidth: number | null;
    rawHeight: number | null;
    devicePixelRatio: number | null;
    scalePercent: number | null;
    effectiveWidth: number | null;
    effectiveHeight: number | null;
}

export interface ScreenAlertResult {
    enablePluginForScreen: boolean;
    showScreenAlert?: boolean;
    resolution?: ScreenResolutionDetails;
    message?: string | null;
    reason?: string;
}

export const SCREEN_ALERT_HOST_ID = 'udan-screen-alert-root';
/** Marks the message element, so that code finds it without a style class. */
const MESSAGE_ATTRIBUTE = 'data-uda-screen-alert-message';
export const SCREEN_ALERT_DISMISS_PREFIX = 'udan:screen-alert-dismissed';

type SessionStorageReader = Pick<Storage, 'getItem'>;
type SessionStorageWriter = Pick<Storage, 'setItem'>;

const resolveOrigin = (origin?: string | null): string => {
    if (typeof origin === 'string' && origin.trim().length > 0) {
        return origin.trim();
    }
    return safeExecute(
        () => {
            if (
                typeof window !== 'undefined' &&
                window.location &&
                window.location.origin
            ) {
                return window.location.origin;
            }
            return 'default';
        },
        'default',
        'screenAlert.resolveOrigin',
    );
};

export const getScreenAlertDismissKey = (origin?: string | null): string => {
    return `${SCREEN_ALERT_DISMISS_PREFIX}:${resolveOrigin(origin)}`;
};

export const getScreenAlertMessage = (
    screenResult: ScreenAlertResult | null | undefined,
): string | null => {
    if (!screenResult || screenResult.enablePluginForScreen !== false) {
        return null;
    }
    if (typeof screenResult.message !== 'string') {
        return null;
    }
    const trimmed = screenResult.message.trim();
    return trimmed.length > 0 ? trimmed : null;
};

export const isScreenAlertDismissed = (
    storage?: SessionStorageReader | null,
    origin?: string | null,
): boolean => {
    return safeExecute(
        () => {
            const targetStorage =
                storage !== undefined
                    ? storage
                    : typeof sessionStorage !== 'undefined'
                      ? sessionStorage
                      : null;
            if (!targetStorage) {
                return false;
            }
            return (
                targetStorage.getItem(getScreenAlertDismissKey(origin)) === '1'
            );
        },
        false,
        'screenAlert.isScreenAlertDismissed',
    );
};

export const dismissScreenAlert = (
    storage?: SessionStorageWriter | null,
    origin?: string | null,
): boolean => {
    return safeExecute(
        () => {
            const targetStorage =
                storage !== undefined
                    ? storage
                    : typeof sessionStorage !== 'undefined'
                      ? sessionStorage
                      : null;
            if (!targetStorage) {
                return false;
            }
            targetStorage.setItem(getScreenAlertDismissKey(origin), '1');
            return true;
        },
        false,
        'screenAlert.dismissScreenAlert',
    );
};

export const shouldShowDisabledScreenAlert = (
    screenResult: ScreenAlertResult | null | undefined,
    storage?: SessionStorageReader | null,
    origin?: string | null,
): boolean => {
    if (!getScreenAlertMessage(screenResult)) {
        return false;
    }
    return !isScreenAlertDismissed(storage, origin);
};

export const buildDisabledScreenAlertStyles = (): string => `
:host {
    all: initial;
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2147483647;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
}

.uda-screen-alert {
    box-sizing: border-box;
    width: min(380px, calc(100vw - 32px));
    background: #fffbeb;
    color: #78350f;
    border: 1px solid #f59e0b;
    border-radius: 10px;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.16);
    padding: 12px 14px;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    line-height: 1.45;
    font-size: 13px;
}

.uda-screen-alert__body {
    flex: 1;
    min-width: 0;
}

.uda-screen-alert__title {
    margin: 0 0 4px 0;
    font-size: 13px;
    font-weight: 600;
    color: #92400e;
}

.uda-screen-alert__message {
    margin: 0;
    word-wrap: break-word;
}

.uda-screen-alert__close {
    flex-shrink: 0;
    appearance: none;
    border: 1px solid rgba(146, 64, 14, 0.25);
    background: transparent;
    color: #92400e;
    border-radius: 6px;
    padding: 2px 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    line-height: 1.5;
}

.uda-screen-alert__close:hover {
    background: rgba(245, 158, 11, 0.16);
}

.uda-screen-alert__close:focus-visible {
    outline: 2px solid #d97706;
    outline-offset: 2px;
}
`;

/**
 * Mounts a lightweight, non-blocking top-right Shadow-DOM banner when the plugin
 * is disabled due to screen resolution/scale (`enablePluginForScreen === false`).
 *
 * Uses an inline <style> inside its own ShadowRoot (never imports .css/.scss) so
 * webpack's customStyleLoader (#udan-react-root) is not triggered when the main
 * React app is not mounted.
 */
export const showDisabledScreenAlert = (
    screenResult: ScreenAlertResult | null | undefined,
): boolean => {
    return safeExecute(
        () => {
            const message = getScreenAlertMessage(screenResult);
            if (!message || isScreenAlertDismissed()) {
                return false;
            }
            if (typeof document === 'undefined') {
                return false;
            }

            const existing = document.getElementById(SCREEN_ALERT_HOST_ID);
            if (existing) {
                const msgEl = existing.shadowRoot?.querySelector(
                    `[${MESSAGE_ATTRIBUTE}]`,
                );
                if (msgEl) {
                    msgEl.textContent = message;
                }
                return true;
            }

            const host = document.createElement('div');
            host.id = SCREEN_ALERT_HOST_ID;
            host.className = 'uda_exclude';

            const shadowRoot = host.attachShadow({ mode: 'open' });

            const style = document.createElement('style');
            style.textContent = buildDisabledScreenAlertStyles();
            shadowRoot.appendChild(style);

            const banner = document.createElement('div');
            banner.className = 'uda-screen-alert';
            banner.setAttribute('role', 'alert');
            banner.setAttribute('aria-live', 'polite');

            const body = document.createElement('div');
            body.className = 'uda-screen-alert__body';

            const title = document.createElement('p');
            title.className = 'uda-screen-alert__title';
            title.textContent = 'UDAN Assistant Disabled';

            const messageEl = document.createElement('p');
            messageEl.className = 'uda-screen-alert__message';
            messageEl.setAttribute(MESSAGE_ATTRIBUTE, '');
            messageEl.textContent = message;

            body.appendChild(title);
            body.appendChild(messageEl);

            const closeButton = document.createElement('button');
            closeButton.type = 'button';
            closeButton.className = 'uda-screen-alert__close';
            closeButton.setAttribute(
                'aria-label',
                'Dismiss screen resolution alert',
            );
            closeButton.textContent = 'Dismiss';
            closeButton.addEventListener('click', () => {
                dismissScreenAlert();
                safeExecute(
                    () => {
                        host.remove();
                    },
                    undefined,
                    'screenAlert.removeHost',
                );
            });

            banner.appendChild(body);
            banner.appendChild(closeButton);
            shadowRoot.appendChild(banner);

            const container = document.body || document.documentElement;
            if (!container) {
                return false;
            }
            container.appendChild(host);
            return true;
        },
        false,
        'screenAlert.showDisabledScreenAlert',
    );
};
