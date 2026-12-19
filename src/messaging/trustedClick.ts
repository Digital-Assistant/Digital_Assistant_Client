/**
 * The click rule for a sign-in request. A script on a host page can dispatch any page event, so
 * the content script forwards a sign-in request only after a real click on the panel: the click
 * is trusted (`isTrusted`: the browser made it, a script cannot), it passed through the panel
 * (`composedPath()` holds `#udan-react-root`), it happened at most 2 seconds ago, and one click
 * allows one request. Keyboard activation of a button also gives a trusted click.
 *
 * Both functions are pure: they take plain values (no DOM, no clock), so a test passes them plain
 * objects and a time it controls.
 */

/** The id of the panel root (`src/main.tsx`). */
export const PANEL_ROOT_ID = 'udan-react-root';

/** How long a click allows a sign-in request, in milliseconds. */
export const TRUSTED_CLICK_WINDOW_MS = 2000;

/** The part of a click `Event` that the check reads. */
export interface ClickLike {
    isTrusted: boolean;
    composedPath: () => readonly unknown[];
}

function isPanelRoot(node: unknown): boolean {
    return (
        typeof node === 'object' &&
        node !== null &&
        (node as { id?: unknown }).id === PANEL_ROOT_ID
    );
}

/** True for a trusted click whose path goes through the panel root. Never throws. */
export function isTrustedPanelClick(click: ClickLike): boolean {
    try {
        return (
            click.isTrusted === true && click.composedPath().some(isPanelRoot)
        );
    } catch {
        return false;
    }
}

export interface ClickDecision {
    /** True when a click at most `TRUSTED_CLICK_WINDOW_MS` ago allows this request. */
    allowed: boolean;
    /** The click that is left: always none, because one click allows one request. */
    clickAt: null;
}

/**
 * Decides one sign-in request. `clickAt` is the time of the last trusted panel click (or null),
 * `now` the time of the request. The click is used up whatever the answer is.
 */
export function takeTrustedClick(
    clickAt: number | null,
    now: number,
): ClickDecision {
    const allowed =
        clickAt !== null &&
        now >= clickAt &&
        now - clickAt <= TRUSTED_CLICK_WINDOW_MS;
    return { allowed, clickAt: null };
}
