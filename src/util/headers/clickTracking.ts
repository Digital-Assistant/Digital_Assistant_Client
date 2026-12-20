// Click tracking for UDAHeaders.js. Self-contained on purpose: this file loads at document_start
// (extension) and in the <head> of host pages, so it must not import the SDK (the SDK root pulls in
// the logger, auth and the rest, ~800 KB, and defines the SDK globals too early).
// Same behavior as initializeClickTracking in the SDK (src/util/headers); same Symbol.for keys, so
// the SDK skips prototypes already wrapped here.

/** A prototype whose `addEventListener` is wrapped; the two flags are keyed by `Symbol.for`. */
interface Wrappable {
    addEventListener?: unknown;
    [key: symbol]: unknown;
}

type AddEventListener = EventTarget['addEventListener'];

const ignoreTags = [
    'body',
    'document',
    'window',
    'html',
    'script',
    'style',
    'iframe',
    'doctype',
    'link',
    'svg',
    'path',
    'meta',
    'circle',
    'rect',
    'stop',
    'defs',
    'lineargradient',
    'g',
];
const WRAPPED_FLAG = Symbol.for('__udaAddEventListenerWrapped');
const ORIGINAL_KEY = Symbol.for('__udaOriginalAddEventListener');

try {
    if (typeof window !== 'undefined') {
        window.UDAClickObjects = window.UDAClickObjects || [];
        window.UDARemovedClickObjects = window.UDARemovedClickObjects || [];
    }
} catch (_) {
    // Ignore restricted window environments
}

function addToClickObjects(node: Element): void {
    try {
        if (typeof window === 'undefined') return;
        if (!Array.isArray(window.UDAClickObjects)) window.UDAClickObjects = [];
        if (
            (node as unknown) === window ||
            typeof node?.tagName === 'undefined'
        )
            return;
        const tag = String(node.tagName || '').toLowerCase();
        if (tag && ignoreTags.indexOf(tag) !== -1) return;
        if (node.classList && node.classList.contains('uda_exclude')) return;
        for (let i = 0; i < window.UDAClickObjects.length; i++) {
            try {
                const existing = window.UDAClickObjects[i]?.element;
                if (!existing) continue;
                if (
                    typeof existing.isSameNode === 'function'
                        ? existing.isSameNode(node)
                        : existing === node
                )
                    return;
            } catch (_) {
                /* skip invalid entries */
            }
        }
        window.UDAClickObjects.push({
            element: node,
            id: window.UDAClickObjects.length,
        });
    } catch (e) {
        try {
            console.log('Unable to process clickable object - ' + node, e);
        } catch (_) {
            /* ignore logging failure */
        }
    }
}

function wrapPrototype(proto: Wrappable | false | undefined): void {
    try {
        if (!proto || Object.prototype.hasOwnProperty.call(proto, WRAPPED_FLAG))
            return;
        // Cast: the field is `unknown` here; when it is a function, it is the DOM's `addEventListener`.
        const original = proto.addEventListener as AddEventListener | undefined;
        if (typeof original !== 'function') return;
        try {
            Object.defineProperty(proto, ORIGINAL_KEY, {
                value: original,
                configurable: true,
                writable: false,
                enumerable: false,
            });
            Object.defineProperty(proto, WRAPPED_FLAG, {
                value: true,
                configurable: true,
                writable: false,
                enumerable: false,
            });
        } catch (_) {
            proto[ORIGINAL_KEY] = original;
            proto[WRAPPED_FLAG] = true;
        }
        proto.addEventListener = function (
            this: EventTarget,
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | AddEventListenerOptions,
        ) {
            if (type === 'click') {
                try {
                    // Cast: `this` is an element when a click listener is added to one;
                    // `addToClickObjects` skips a window, a document and anything else.
                    addToClickObjects(this as Element);
                } catch (_) {
                    // Never block the host page's addEventListener call
                }
            }
            // Cast: the value under the flag is the original function that this file stored.
            return (
                (proto[ORIGINAL_KEY] as AddEventListener | undefined) ||
                original
            ).call(this, type, listener, options);
        };
    } catch (_) {
        // Ignore frozen or non-writable prototypes
    }
}

export function initClickTracking(): void {
    try {
        // Cast: a prototype is an `EventTarget` to the compiler; `wrapPrototype` also reads and sets
        // keys that the DOM types do not list (the two `Symbol.for` flags).
        const protos = [
            typeof EventTarget !== 'undefined' && EventTarget.prototype,
            typeof Node !== 'undefined' && Node.prototype,
            typeof Element !== 'undefined' && Element.prototype,
            typeof Document !== 'undefined' && Document.prototype,
            typeof Window !== 'undefined' && Window.prototype,
        ] as Array<Wrappable | false>;
        for (let i = 0; i < protos.length; i++) {
            try {
                wrapPrototype(protos[i]);
            } catch (_) {
                // Continue wrapping remaining prototypes
            }
        }
    } catch (_) {
        // Never crash host page at document_start
    }
}
