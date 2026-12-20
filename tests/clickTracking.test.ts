// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
// `src/util/headers/clickTracking.ts` wraps `addEventListener` so that an element with a click
// listener lands in `window.UDAClickObjects`. This file runs in its own process (node:test starts
// one for each file), so the wrapping of the prototypes does not reach other tests. The globals
// that the file reads (`window`, `Element`) are small doubles; Node's own `EventTarget` is wrapped
// too, which is harmless: it holds no `tagName`, so nothing is recorded for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

interface Tracked {
    element?: { tagName?: string };
    id: number;
}

const win: { UDAClickObjects?: Tracked[]; UDARemovedClickObjects?: unknown[] } =
    {};
const calls: Array<{ type: string; listener: unknown; options: unknown }> = [];

class FakeElement {
    tagName: string;
    classList: { contains: (name: string) => boolean };
    constructor(tagName: string, classes: string[] = []) {
        this.tagName = tagName;
        this.classList = { contains: (name) => classes.includes(name) };
    }
    isSameNode(other: unknown) {
        return other === this;
    }
    addEventListener(type: string, listener: unknown, options?: unknown) {
        calls.push({ type, listener, options });
        return 'original-result';
    }
}

// The file reads `window` and `Element` when it loads and when `initClickTracking` runs.
Object.defineProperty(globalThis, 'window', {
    value: win,
    configurable: true,
    writable: true,
});
Object.defineProperty(globalThis, 'Element', {
    value: FakeElement,
    configurable: true,
    writable: true,
});

const { initClickTracking } =
    await import('../src/util/headers/clickTracking.ts');
initClickTracking();

const WRAPPED_FLAG = Symbol.for('__udaAddEventListenerWrapped');
const ORIGINAL_KEY = Symbol.for('__udaOriginalAddEventListener');

test('clickTracking: the click arrays exist on the window after the file loads', () => {
    assert.deepEqual(win.UDAClickObjects, []);
    assert.deepEqual(win.UDARemovedClickObjects, []);
});

test('clickTracking: the prototype carries the two Symbol.for keys, set once', () => {
    const proto = FakeElement.prototype as unknown as Record<
        string | symbol,
        unknown
    >;
    const wrapped = proto.addEventListener;
    assert.equal(proto[WRAPPED_FLAG], true);
    assert.equal(typeof proto[ORIGINAL_KEY], 'function');
    assert.notEqual(proto[ORIGINAL_KEY], wrapped);
    initClickTracking();
    assert.equal(
        proto.addEventListener,
        wrapped,
        'a second call does not wrap the wrapper',
    );
});

test('clickTracking: a click listener records its element once, and the original still runs', () => {
    win.UDAClickObjects = [];
    calls.length = 0;
    const first = new FakeElement('DIV');
    const second = new FakeElement('BUTTON');
    const listener = () => {};
    const options = { passive: true };

    assert.equal(
        first.addEventListener('click', listener, options),
        'original-result',
    );
    first.addEventListener('click', listener);
    second.addEventListener('click', listener);

    assert.deepEqual(
        (win.UDAClickObjects ?? []).map((entry) => [entry.element, entry.id]),
        [
            [first, 0],
            [second, 1],
        ],
    );
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[0], { type: 'click', listener, options });
});

test('clickTracking: another event type records nothing', () => {
    win.UDAClickObjects = [];
    calls.length = 0;
    const element = new FakeElement('DIV');

    element.addEventListener('keydown', () => {});

    assert.deepEqual(win.UDAClickObjects, []);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].type, 'keydown');
});

test('clickTracking: the ignored tags and the uda_exclude class record nothing', () => {
    win.UDAClickObjects = [];
    calls.length = 0;
    const ignored = [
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
    for (const tag of ignored) {
        // The tag is compared in lower case, so an upper-case tag name is ignored too.
        new FakeElement(tag.toUpperCase()).addEventListener('click', () => {});
    }
    new FakeElement('DIV', ['uda_exclude']).addEventListener('click', () => {});

    assert.deepEqual(win.UDAClickObjects, []);
    assert.equal(calls.length, ignored.length + 1, 'every original ran');
});
