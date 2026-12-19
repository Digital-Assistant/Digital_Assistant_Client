// jsdom test environment for the UI behaviour tests (`tests/ui/*.test.ts`).
//
// `installJsdomEnv()` creates one jsdom window and installs it as the globals the components read
// (`window`, `document`, `navigator`, `localStorage`, `CustomEvent`, `MutationObserver`,
// `getComputedStyle`, ...), adds stubs for what jsdom does not have (`ResizeObserver`,
// `IntersectionObserver`, `matchMedia`, pointer capture) and installs the chrome mock of
// `mockBrowser.ts`. It also makes every network door fail loudly: `fetch` and XMLHttpRequest throw,
// so a test that lets a request out fails instead of reaching a server.
//
// Do not mix this helper and `installDomMocks()` of `mockBrowser.ts` in one test file: both define
// `window` and `document`. Import this file first in a test file, and call `register` of the module
// loaders (`registerUiLoaders()`) before the dynamic imports of anything in `src/`.
import { register } from 'node:module';
import { JSDOM } from 'jsdom';
import { installMockBrowser, resetMockChrome } from './mockBrowser.ts';

export interface JsdomEnv {
    dom: JSDOM;
    window: any;
    /** Requests that tried to leave the process (fetch or XMLHttpRequest); must stay empty. */
    blockedRequests: string[];
    /** Closes the window; with `removeGlobals` it also puts the previous globals back. */
    teardown: (options?: { removeGlobals?: boolean }) => void;
}

/** Mutes `console.log` and `console.info` (the components log on every render); warn and error stay. */
export function silenceConsoleLog(): void {
    console.log = () => {};
    console.info = () => {};
}

export interface EventCapture {
    seen: Array<{ type: string; detail: any }>;
    /** The captured event types, oldest first. */
    types: () => string[];
    stop: () => void;
}

/** Records the events of these types that reach `document` (the SDK's event bus is the document). */
export function captureDocumentEvents(
    types: string[],
    target: EventTarget = document,
): EventCapture {
    const seen: EventCapture['seen'] = [];
    const listeners = types.map((type) => {
        const listener = (event: Event) =>
            seen.push({
                type: event.type,
                detail: (event as CustomEvent).detail,
            });
        target.addEventListener(type, listener);
        return { type, listener };
    });
    return {
        seen,
        types: () => seen.map((entry) => entry.type),
        stop: () =>
            listeners.forEach(({ type, listener }) =>
                target.removeEventListener(type, listener),
            ),
    };
}

/** Registers the module loaders: TypeScript/TSX sources of `src/`, and the SDK boundary mocks. */
export function registerUiLoaders(): void {
    register('./tsx-loader.mjs', import.meta.url);
    register('./ui-mocks-loader.mjs', import.meta.url);
}

// Names that are replaced even when Node has a global of its own: the DOM versions must be the
// ones of the jsdom window, or `dispatchEvent` refuses the events.
const FORCED = new Set([
    'window',
    'self',
    'document',
    'navigator',
    'localStorage',
    'sessionStorage',
    'location',
    'history',
    'Event',
    'EventTarget',
    'CustomEvent',
    'MouseEvent',
    'KeyboardEvent',
    'FocusEvent',
    'InputEvent',
    'PointerEvent',
    'MutationObserver',
    'getComputedStyle',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'DOMException',
]);

// Never copied from the window: Node's own versions are the ones the tests, timers and React need.
const KEPT_FROM_NODE = new Set([
    'globalThis',
    'console',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'setImmediate',
    'clearImmediate',
    'queueMicrotask',
    'performance',
    'structuredClone',
    'process',
    'Buffer',
]);

/**
 * A render loop in an effect never ends: React only warns ("Maximum update depth exceeded") and the test
 * run hangs. Turn that warning into an error. It is thrown inside the effect, so React unmounts the tree,
 * which stops the loop, and the test that mounted it fails with a clear message.
 */
function failOnRenderLoop(): void {
    const original = console.error;
    console.error = (...args: any[]) => {
        if (String(args[0]).includes('Maximum update depth exceeded')) {
            throw new Error(
                "Render loop: React reports 'Maximum update depth exceeded' (an effect sets state on each render)",
            );
        }
        original(...args);
    };
}

export function installJsdomEnv(options: { url?: string } = {}): JsdomEnv {
    const g = globalThis as any;
    const dom = new JSDOM(
        '<!doctype html><html><head></head><body></body></html>',
        {
            url: options.url ?? 'https://app.example.test/',
            pretendToBeVisual: true,
        },
    );
    const win: any = dom.window;

    // ── jsdom gaps ───────────────────────────────────────────────────────────
    class NoopObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
            return [];
        }
    }
    win.ResizeObserver = NoopObserver;
    win.IntersectionObserver = NoopObserver;
    win.matchMedia = (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
    });
    win.scrollTo = () => {};
    win.HTMLElement.prototype.scrollIntoView = () => {};
    win.Element.prototype.hasPointerCapture = () => false;
    win.Element.prototype.setPointerCapture = () => {};
    win.Element.prototype.releasePointerCapture = () => {};
    win.navigator.clipboard = { writeText: async () => {} };
    // Tests that need a clipboard spy replace `navigator.clipboard.writeText` themselves.

    // ── globals ──────────────────────────────────────────────────────────────
    const previous = new Map<string, PropertyDescriptor | undefined>();
    const installed: string[] = [];
    const define = (name: string) => {
        previous.set(name, Object.getOwnPropertyDescriptor(g, name));
        Object.defineProperty(g, name, {
            configurable: true,
            enumerable: false,
            get: () => win[name],
            set: (value) => {
                Object.defineProperty(g, name, {
                    value,
                    configurable: true,
                    writable: true,
                    enumerable: false,
                });
            },
        });
        installed.push(name);
    };
    for (const name of Object.getOwnPropertyNames(win)) {
        if (KEPT_FROM_NODE.has(name)) continue;
        if (name in g && !FORCED.has(name)) continue;
        define(name);
    }
    for (const name of FORCED) {
        if (!installed.includes(name)) define(name);
    }
    g.IS_REACT_ACT_ENVIRONMENT = true;
    // A failed query prints the DOM; keep that to a readable length.
    process.env.DEBUG_PRINT_LIMIT ??= '1500';

    // ── the network must not be reachable ────────────────────────────────────
    const blockedRequests: string[] = [];
    const previousFetch = g.fetch;
    g.fetch = (input: any) => {
        blockedRequests.push(String(input?.url ?? input));
        return Promise.reject(
            new Error('Network is disabled in the UI tests (fetch)'),
        );
    };
    win.fetch = g.fetch;
    win.XMLHttpRequest = class BlockedXhr {
        open(_method: string, url: string) {
            blockedRequests.push(String(url));
            throw new Error(
                'Network is disabled in the UI tests (XMLHttpRequest)',
            );
        }
    };

    // ── chrome mock (chrome.runtime, storage, ...) ───────────────────────────
    installMockBrowser();
    resetMockChrome();

    // Closes the window (stops its timers). The globals stay by default: a timer of a library
    // (a toast, for example) can still fire after the last test, and must find `window`. Every test
    // file runs in its own process, so nothing leaks. `removeGlobals: true` puts the old ones back.
    const teardown = (teardownOptions: { removeGlobals?: boolean } = {}) => {
        if (teardownOptions.removeGlobals) {
            for (const name of installed.reverse()) {
                const before = previous.get(name);
                if (before) Object.defineProperty(g, name, before);
                else delete g[name];
            }
            g.fetch = previousFetch;
            delete g.IS_REACT_ACT_ENVIRONMENT;
        }
        win.close();
    };

    failOnRenderLoop();

    return { dom, window: win, blockedRequests, teardown };
}
