// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    safeExecute,
    setDefaultErrorReporter,
    getDefaultErrorReporter,
} from '../src/util/safeExecute.ts';
import {
    setToStore,
    getFromStore,
    removeFromStore,
} from '../src/util/store.ts';
import { buildShareUrl } from '../src/util/shareUrl.ts';
import { removeToolTip } from '../src/util/addToolTip.ts';
import { initClickTracking } from '../src/util/headers/clickTracking.ts';
import {
    SCREEN_ALERT_DISMISS_PREFIX,
    SCREEN_ALERT_HOST_ID,
    buildDisabledScreenAlertStyles,
    dismissScreenAlert,
    getScreenAlertDismissKey,
    getScreenAlertMessage,
    isScreenAlertDismissed,
    shouldShowDisabledScreenAlert,
    showDisabledScreenAlert,
} from '../src/util/screenAlert.ts';

afterEach(() => {
    setDefaultErrorReporter(null);
});

// ---------------------------------------------------------------------------
// safeExecute
// ---------------------------------------------------------------------------

test('safeExecute: returns normal result without calling reporter', () => {
    const reported: Array<{ error: unknown; context: string }> = [];
    setDefaultErrorReporter((error, context) =>
        reported.push({ error, context }),
    );

    const value = safeExecute(() => 42, 0, 'test.ok');
    assert.equal(value, 42);
    assert.equal(reported.length, 0);
});

test('safeExecute: returns fallback and invokes default reporter on throw', () => {
    const reported: Array<{ error: unknown; context: string }> = [];
    setDefaultErrorReporter((error, context) =>
        reported.push({ error, context }),
    );
    assert.equal(typeof getDefaultErrorReporter(), 'function');

    const boom = new Error('boom');
    const value = safeExecute(
        () => {
            throw boom;
        },
        'fallback',
        'test.fail',
    );

    assert.equal(value, 'fallback');
    assert.equal(reported.length, 1);
    assert.equal(reported[0].error, boom);
    assert.equal(reported[0].context, 'test.fail');
});

test('safeExecute: prefers custom onError over default reporter', () => {
    const defaultCalls: string[] = [];
    const customCalls: Array<{ error: unknown; context: string }> = [];
    setDefaultErrorReporter((_err, ctx) => defaultCalls.push(ctx));

    const err = new Error('custom');
    const value = safeExecute(
        () => {
            throw err;
        },
        null,
        'test.custom',
        (error, context) => customCalls.push({ error, context }),
    );

    assert.equal(value, null);
    assert.equal(defaultCalls.length, 0);
    assert.equal(customCalls.length, 1);
    assert.equal(customCalls[0].error, err);
    assert.equal(customCalls[0].context, 'test.custom');
});

test('safeExecute: a throwing reporter never crashes the caller', () => {
    setDefaultErrorReporter(() => {
        throw new Error('reporter exploded');
    });

    const value = safeExecute(
        () => {
            throw new Error('fn exploded');
        },
        'safe',
        'test.throwing-default',
    );
    assert.equal(value, 'safe');

    const value2 = safeExecute(
        () => {
            throw new Error('fn exploded');
        },
        'safe2',
        'test.throwing-custom',
        () => {
            throw new Error('custom reporter exploded');
        },
    );
    assert.equal(value2, 'safe2');
});

// ---------------------------------------------------------------------------
// store.ts
// ---------------------------------------------------------------------------

function withMockLocalStorage(storage: any, fn: () => void) {
    const original = Object.getOwnPropertyDescriptor(
        globalThis,
        'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
        value: storage,
        configurable: true,
        writable: true,
    });
    try {
        fn();
    } finally {
        if (original) {
            Object.defineProperty(globalThis, 'localStorage', original);
        } else {
            delete (globalThis as any).localStorage;
        }
    }
}

test('store: normal set/get/remove for JSON and raw values', () => {
    const map = new Map<string, string>();
    const mockStorage = {
        setItem: (k: string, v: string) => map.set(k, v),
        getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
        removeItem: (k: string) => map.delete(k),
    };

    withMockLocalStorage(mockStorage, () => {
        setToStore({ a: 1, b: 'two' }, 'objKey', false);
        assert.deepEqual(getFromStore('objKey', false), { a: 1, b: 'two' });

        setToStore('raw-value', 'rawKey', true);
        assert.equal(getFromStore('rawKey', true), 'raw-value');

        assert.equal(getFromStore('missingKey', false), undefined);

        removeFromStore('objKey');
        assert.equal(getFromStore('objKey', false), undefined);
    });
});

test('store: handles blocked localStorage (SecurityError)', () => {
    const reported: string[] = [];
    setDefaultErrorReporter((_err, ctx) => reported.push(ctx));

    const blocked = {
        setItem: () => {
            throw new DOMException('Access denied', 'SecurityError');
        },
        getItem: () => {
            throw new DOMException('Access denied', 'SecurityError');
        },
        removeItem: () => {
            throw new DOMException('Access denied', 'SecurityError');
        },
    };

    withMockLocalStorage(blocked, () => {
        assert.doesNotThrow(() => setToStore({ x: 1 }, 'k1', false));
        assert.equal(getFromStore('k1', false), undefined);
        assert.doesNotThrow(() => removeFromStore('k1'));
    });

    assert.deepEqual(reported, [
        'store.setToStore(k1)',
        'store.getFromStore(k1)',
        'store.removeFromStore(k1)',
    ]);
});

test('store: handles QuotaExceededError, circular objects, and malformed JSON', () => {
    const reported: Array<{ error: unknown; context: string }> = [];
    setDefaultErrorReporter((error, context) =>
        reported.push({ error, context }),
    );

    const map = new Map<string, string>();
    map.set('badJson', '{not valid json');

    const mockStorage = {
        setItem: (k: string, v: string) => {
            if (k === 'quotaKey') {
                throw new DOMException('Quota exceeded', 'QuotaExceededError');
            }
            map.set(k, v);
        },
        getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
        removeItem: (k: string) => map.delete(k),
    };

    withMockLocalStorage(mockStorage, () => {
        // QuotaExceededError
        assert.doesNotThrow(() => setToStore('big', 'quotaKey', true));

        // Circular object
        const circular: any = { name: 'loop' };
        circular.self = circular;
        assert.doesNotThrow(() => setToStore(circular, 'circKey', false));

        // Malformed JSON
        assert.equal(getFromStore('badJson', false), undefined);
    });

    assert.equal(reported.length, 3);
    assert.equal(reported[0].context, 'store.setToStore(quotaKey)');
    assert.equal(reported[1].context, 'store.setToStore(circKey)');
    assert.equal(reported[2].context, 'store.getFromStore(badJson)');
});

// ---------------------------------------------------------------------------
// shareUrl.ts (buildShareUrl)
// ---------------------------------------------------------------------------

test('buildShareUrl: builds URLs with and without existing query params', () => {
    assert.equal(
        buildShareUrl('rec-123', 'https://example.com/app', 'uda_rec'),
        'https://example.com/app?uda_rec=rec-123',
    );
    assert.equal(
        buildShareUrl('rec-456', 'https://example.com/app?foo=bar', 'uda_rec'),
        'https://example.com/app?foo=bar&uda_rec=rec-456',
    );
    assert.equal(
        buildShareUrl(
            'rec-new',
            'https://example.com/app?uda_rec=old&x=1',
            'uda_rec',
        ),
        'https://example.com/app?uda_rec=rec-new&x=1',
    );
    assert.equal(
        buildShareUrl(
            'rec-789',
            'https://example.com/app?a=1#section',
            'uda_rec',
        ),
        'https://example.com/app?a=1&uda_rec=rec-789#section',
    );
    // The Server's ids are numbers.
    assert.equal(
        buildShareUrl(42, 'https://example.com/app', 'uda_rec'),
        'https://example.com/app?uda_rec=42',
    );
});

test('buildShareUrl: returns empty string for empty or invalid inputs and reports malformed URL', () => {
    const reported: string[] = [];
    setDefaultErrorReporter((_err, ctx) => reported.push(ctx));

    assert.equal(buildShareUrl('', 'https://example.com', 'uda_rec'), '');
    assert.equal(buildShareUrl('   ', 'https://example.com', 'uda_rec'), '');
    assert.equal(buildShareUrl('rec-1', '', 'uda_rec'), '');
    assert.equal(buildShareUrl('rec-1', 'https://example.com', ''), '');
    assert.equal(reported.length, 0);

    // Malformed URL throws inside new URL() -> caught and reported
    assert.equal(buildShareUrl('rec-1', 'not-a-valid-url', 'uda_rec'), '');
    assert.deepEqual(reported, ['util.buildShareUrl']);
});

// ---------------------------------------------------------------------------
// addToolTip.ts (removeToolTip)
// ---------------------------------------------------------------------------

function withMockDocument(doc: any, fn: () => void) {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'document');
    if (doc === undefined) {
        delete (globalThis as any).document;
    } else {
        Object.defineProperty(globalThis, 'document', {
            value: doc,
            configurable: true,
            writable: true,
        });
    }
    try {
        fn();
    } finally {
        if (original) {
            Object.defineProperty(globalThis, 'document', original);
        } else {
            delete (globalThis as any).document;
        }
    }
}

test('removeToolTip: no-ops safely when document or shadowRoot is missing', () => {
    withMockDocument(undefined, () => {
        assert.doesNotThrow(() => removeToolTip());
    });

    withMockDocument({ getElementById: () => null }, () => {
        assert.doesNotThrow(() => removeToolTip());
    });

    withMockDocument({ getElementById: () => ({ shadowRoot: null }) }, () => {
        assert.doesNotThrow(() => removeToolTip());
    });
});

test('removeToolTip: removes tooltip when present and catches removeChild errors', () => {
    const removed: unknown[] = [];
    const tooltipNode = { id: 'uda-tooltip' };

    withMockDocument(
        {
            getElementById: (id: string) =>
                id === 'udan-react-root'
                    ? {
                          shadowRoot: {
                              getElementById: (innerId: string) =>
                                  innerId === 'uda-tooltip'
                                      ? tooltipNode
                                      : null,
                              removeChild: (node: unknown) =>
                                  removed.push(node),
                          },
                      }
                    : null,
        },
        () => {
            removeToolTip();
        },
    );
    assert.deepEqual(removed, [tooltipNode]);

    // Throwing removeChild is caught and reported
    const reported: string[] = [];
    setDefaultErrorReporter((_err, ctx) => reported.push(ctx));

    withMockDocument(
        {
            getElementById: () => ({
                shadowRoot: {
                    getElementById: () => tooltipNode,
                    removeChild: () => {
                        throw new Error('NotFoundError');
                    },
                },
            }),
        },
        () => {
            assert.doesNotThrow(() => removeToolTip());
        },
    );
    assert.deepEqual(reported, ['addToolTip.removeToolTip']);
});

// ---------------------------------------------------------------------------
// clickTracking.ts
// ---------------------------------------------------------------------------

test('clickTracking: original addEventListener still executes even if tracking fails', () => {
    const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');

    const calls: Array<{ type: string; listener: unknown }> = [];
    class MockElement {
        addEventListener(type: string, listener: unknown) {
            calls.push({ type, listener });
            return 'listener-registered';
        }
    }

    // Hostile window where UDAClickObjects getter throws
    const hostileWindow = {};
    Object.defineProperty(hostileWindow, 'UDAClickObjects', {
        get() {
            throw new Error('hostile window');
        },
        configurable: true,
    });

    Object.defineProperty(globalThis, 'window', {
        value: hostileWindow,
        configurable: true,
        writable: true,
    });
    Object.defineProperty(globalThis, 'Element', {
        value: MockElement,
        configurable: true,
        writable: true,
    });

    try {
        assert.doesNotThrow(() => initClickTracking());

        const el = new MockElement();
        const handler = () => {};
        const result = el.addEventListener('click', handler);

        assert.equal(result, 'listener-registered');
        assert.equal(calls.length, 1);
        assert.equal(calls[0].type, 'click');
        assert.equal(calls[0].listener, handler);
    } finally {
        if (origWindow) {
            Object.defineProperty(globalThis, 'window', origWindow);
        } else {
            delete (globalThis as any).window;
        }
        if (origElement) {
            Object.defineProperty(globalThis, 'Element', origElement);
        } else {
            delete (globalThis as any).Element;
        }
    }
});

// ---------------------------------------------------------------------------
// screenAlert.ts
// ---------------------------------------------------------------------------

test('screenAlert: getScreenAlertDismissKey scopes key by origin', () => {
    assert.equal(
        getScreenAlertDismissKey('https://app.example.com'),
        `${SCREEN_ALERT_DISMISS_PREFIX}:https://app.example.com`,
    );
    assert.equal(
        getScreenAlertDismissKey('  https://app.example.com  '),
        `${SCREEN_ALERT_DISMISS_PREFIX}:https://app.example.com`,
    );
    assert.equal(
        getScreenAlertDismissKey(''),
        `${SCREEN_ALERT_DISMISS_PREFIX}:default`,
    );
});

test('screenAlert: getScreenAlertMessage guards disabled state and non-empty message', () => {
    assert.equal(getScreenAlertMessage(null), null);
    assert.equal(getScreenAlertMessage(undefined), null);
    assert.equal(
        getScreenAlertMessage({
            enablePluginForScreen: true,
            message: 'Warning only',
        }),
        null,
    );
    assert.equal(
        getScreenAlertMessage({ enablePluginForScreen: false, message: null }),
        null,
    );
    assert.equal(
        getScreenAlertMessage({ enablePluginForScreen: false, message: '   ' }),
        null,
    );
    assert.equal(
        getScreenAlertMessage({
            enablePluginForScreen: false,
            message: '  Detected 1024x600 at 100% scale.  ',
        }),
        'Detected 1024x600 at 100% scale.',
    );
});

test('screenAlert: sessionStorage dismissal persistence and blocked-storage safety', () => {
    const store = new Map<string, string>();
    const mockSessionStorage = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
            store.set(k, v);
        },
    };
    const disabledResult = {
        enablePluginForScreen: false,
        showScreenAlert: true,
        message: 'Screen resolution 1024x600 (100%) is below minimum 1280x720.',
    };

    assert.equal(
        isScreenAlertDismissed(mockSessionStorage, 'https://a.example'),
        false,
    );
    assert.equal(
        shouldShowDisabledScreenAlert(
            disabledResult,
            mockSessionStorage,
            'https://a.example',
        ),
        true,
    );

    assert.equal(
        dismissScreenAlert(mockSessionStorage, 'https://a.example'),
        true,
    );
    assert.equal(
        isScreenAlertDismissed(mockSessionStorage, 'https://a.example'),
        true,
    );
    assert.equal(
        shouldShowDisabledScreenAlert(
            disabledResult,
            mockSessionStorage,
            'https://a.example',
        ),
        false,
    );
    // Different origin is not dismissed
    assert.equal(
        shouldShowDisabledScreenAlert(
            disabledResult,
            mockSessionStorage,
            'https://b.example',
        ),
        true,
    );

    // Blocked sessionStorage throws SecurityError -> caught via safeExecute, never throws
    const reported: string[] = [];
    setDefaultErrorReporter((_err, ctx) => reported.push(ctx));
    const blockedStorage = {
        getItem: () => {
            throw new DOMException('Blocked', 'SecurityError');
        },
        setItem: () => {
            throw new DOMException('Blocked', 'SecurityError');
        },
    };

    assert.equal(
        isScreenAlertDismissed(blockedStorage, 'https://a.example'),
        false,
    );
    assert.equal(
        dismissScreenAlert(blockedStorage, 'https://a.example'),
        false,
    );
    assert.equal(
        shouldShowDisabledScreenAlert(
            disabledResult,
            blockedStorage,
            'https://a.example',
        ),
        true,
    );
    assert.deepEqual(reported, [
        'screenAlert.isScreenAlertDismissed',
        'screenAlert.dismissScreenAlert',
        'screenAlert.isScreenAlertDismissed',
    ]);
});

test('screenAlert: showDisabledScreenAlert mounts uda_exclude ShadowRoot banner with inline style and dismisses cleanly', () => {
    const store = new Map<string, string>();
    const origSessionStorage = Object.getOwnPropertyDescriptor(
        globalThis,
        'sessionStorage',
    );
    Object.defineProperty(globalThis, 'sessionStorage', {
        value: {
            getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
            setItem: (k: string, v: string) => store.set(k, v),
        },
        configurable: true,
        writable: true,
    });

    const createdNodes: any[] = [];
    const bodyChildren: any[] = [];

    const makeMockElement = (tag: string) => {
        const listeners = new Map<string, Array<() => void>>();
        const attrs = new Map<string, string>();
        const el: any = {
            tagName: tag.toUpperCase(),
            id: '',
            className: '',
            textContent: '',
            type: '',
            children: [] as any[],
            shadowRoot: null as any,
            appendChild(child: any) {
                this.children.push(child);
                return child;
            },
            setAttribute(name: string, val: string) {
                attrs.set(name, val);
            },
            getAttribute(name: string) {
                return attrs.get(name) ?? null;
            },
            addEventListener(event: string, cb: () => void) {
                const list = listeners.get(event) ?? [];
                list.push(cb);
                listeners.set(event, list);
            },
            click() {
                for (const cb of listeners.get('click') ?? []) cb();
            },
            attachShadow() {
                const sr: any = {
                    children: [] as any[],
                    appendChild(child: any) {
                        this.children.push(child);
                        return child;
                    },
                    querySelector() {
                        return null;
                    },
                };
                this.shadowRoot = sr;
                return sr;
            },
            remove() {
                const idx = bodyChildren.indexOf(this);
                if (idx >= 0) bodyChildren.splice(idx, 1);
            },
        };
        createdNodes.push(el);
        return el;
    };

    const mockDoc = {
        getElementById: (id: string) =>
            bodyChildren.find((c) => c.id === id) ?? null,
        createElement: makeMockElement,
        body: {
            appendChild(child: any) {
                bodyChildren.push(child);
                return child;
            },
        },
    };

    try {
        withMockDocument(mockDoc, () => {
            const mounted = showDisabledScreenAlert({
                enablePluginForScreen: false,
                showScreenAlert: true,
                message:
                    'Detected 1024x600 (100% scale). Minimum required is 1280x720.',
            });
            assert.equal(mounted, true);
            assert.equal(bodyChildren.length, 1);

            const host = bodyChildren[0];
            assert.equal(host.id, SCREEN_ALERT_HOST_ID);
            assert.equal(host.className, 'uda_exclude');
            assert.ok(host.shadowRoot);

            const styleNode = host.shadowRoot.children[0];
            assert.equal(styleNode.tagName, 'STYLE');
            assert.equal(
                styleNode.textContent,
                buildDisabledScreenAlertStyles(),
            );

            const banner = host.shadowRoot.children[1];
            assert.equal(banner.getAttribute('role'), 'alert');
            const closeBtn = banner.children[1];
            assert.equal(closeBtn.tagName, 'BUTTON');

            // Dismissing stores flag in sessionStorage and removes host
            closeBtn.click();
            assert.equal(bodyChildren.length, 0);
            assert.equal(isScreenAlertDismissed(), true);

            // Subsequent call in same session does not re-mount
            assert.equal(
                showDisabledScreenAlert({
                    enablePluginForScreen: false,
                    showScreenAlert: true,
                    message: 'Detected 1024x600 (100% scale).',
                }),
                false,
            );
        });
    } finally {
        if (origSessionStorage) {
            Object.defineProperty(
                globalThis,
                'sessionStorage',
                origSessionStorage,
            );
        } else {
            delete (globalThis as any).sessionStorage;
        }
    }
});
