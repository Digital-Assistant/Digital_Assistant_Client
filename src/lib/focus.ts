/**
 * Focus helpers for the panel. The panel runs in a shadow root, so `document.activeElement` is the host
 * element of the panel and never the control that has focus. The root of a node (`getRootNode()`) is the
 * shadow root for a node in the panel and the document for a node in a plain page; both have `activeElement`.
 */

type FocusRoot = Document | ShadowRoot;

const FOCUSABLE =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The document or shadow root that holds `node`. */
function focusRootOf(node: Node): FocusRoot {
    const root = node.getRootNode();
    if ('activeElement' in root) return root as FocusRoot;
    return node.ownerDocument as Document;
}

/** The element that has focus in the root of `node` (inside the panel: the control, not the host). */
export function activeElementOf(node: Node): HTMLElement | null {
    const active = focusRootOf(node).activeElement;
    return active && 'focus' in active ? (active as HTMLElement) : null;
}

/** The focusable descendants of `container`, in tab order of the markup. */
function focusableIn(container: HTMLElement): HTMLElement[] {
    return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/**
 * Keeps Tab inside `container`: from the last control it goes to the first, and Shift+Tab the other way.
 * Returns true when it moved focus (the caller then cancels the key). Call it only for a key that was
 * pressed with focus inside `container`.
 */
export function trapTab(container: HTMLElement, shiftKey: boolean): boolean {
    const items = focusableIn(container);
    const active = activeElementOf(container);
    if (items.length === 0) {
        container.focus();
        return true;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (shiftKey && (active === first || active === container)) {
        last.focus();
        return true;
    }
    if (!shiftKey && active === last) {
        first.focus();
        return true;
    }
    return false;
}
