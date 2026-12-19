// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
// The click rule of a sign-in request (`src/messaging/trustedClick.ts`) with plain objects: a jsdom
// event cannot be made trusted, and the check is a pure function of what it is given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    PANEL_ROOT_ID,
    TRUSTED_CLICK_WINDOW_MS,
    isTrustedPanelClick,
    takeTrustedClick,
} from '../src/messaging/trustedClick.ts';

const panelPath = [{ id: 'inner' }, { id: PANEL_ROOT_ID }, { id: 'html' }];

test('trusted click: the panel id and the window are the agreed values', () => {
    assert.equal(PANEL_ROOT_ID, 'udan-react-root');
    assert.equal(TRUSTED_CLICK_WINDOW_MS, 2000);
});

test('trusted click: a trusted click through the panel root counts', () => {
    assert.equal(
        isTrustedPanelClick({
            isTrusted: true,
            composedPath: () => panelPath,
        }),
        true,
    );
});

test('trusted click: an untrusted click does not count, even through the panel', () => {
    assert.equal(
        isTrustedPanelClick({
            isTrusted: false,
            composedPath: () => panelPath,
        }),
        false,
    );
});

test('trusted click: a trusted click outside the panel does not count', () => {
    assert.equal(
        isTrustedPanelClick({
            isTrusted: true,
            composedPath: () => [{ id: 'page-button' }, { id: 'html' }],
        }),
        false,
    );
    assert.equal(
        isTrustedPanelClick({ isTrusted: true, composedPath: () => [] }),
        false,
    );
});

test('trusted click: a path with odd entries does not count and does not throw', () => {
    assert.equal(
        isTrustedPanelClick({
            isTrusted: true,
            composedPath: () => [null, undefined, 5, 'udan-react-root', {}],
        }),
        false,
    );
    assert.equal(
        isTrustedPanelClick({
            isTrusted: true,
            composedPath: () => {
                throw new Error('no path');
            },
        }),
        false,
    );
});

test('trusted click: a flag that is not true does not count', () => {
    const click = {
        isTrusted: 'true' as unknown as boolean,
        composedPath: () => panelPath,
    };
    assert.equal(isTrustedPanelClick(click), false);
});

test('take click: no click allows nothing', () => {
    assert.deepEqual(takeTrustedClick(null, 5000), {
        allowed: false,
        clickAt: null,
    });
});

test('take click: a click at most 2 seconds ago allows the request and is used up', () => {
    assert.deepEqual(takeTrustedClick(10_000, 10_000), {
        allowed: true,
        clickAt: null,
    });
    assert.deepEqual(takeTrustedClick(10_000, 11_999), {
        allowed: true,
        clickAt: null,
    });
    assert.deepEqual(takeTrustedClick(10_000, 12_000), {
        allowed: true,
        clickAt: null,
    });
});

test('take click: an older click allows nothing', () => {
    assert.deepEqual(takeTrustedClick(10_000, 12_001), {
        allowed: false,
        clickAt: null,
    });
    assert.deepEqual(takeTrustedClick(10_000, 600_000), {
        allowed: false,
        clickAt: null,
    });
});

test('take click: a click from the future (the clock went back) allows nothing', () => {
    assert.deepEqual(takeTrustedClick(10_000, 9_999), {
        allowed: false,
        clickAt: null,
    });
});
