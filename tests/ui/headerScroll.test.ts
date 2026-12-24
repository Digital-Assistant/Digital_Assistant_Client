// UI behaviour test of the header scroll handler: the header finds the scrolling `main` of the
// layout through a ref, and the search bar changes its spacing once `main` is scrolled past 10.
// Real Layout and Header with the real providers; jsdom; the SDK mocked at its boundary.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { makeConfig } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

const { AuthProvider } = await import('../../src/contexts/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/contexts/PanelPositionContext.tsx');
const { Layout } = await import('../../src/components/Layout.tsx');
const { Header } = await import('../../src/components/Header.tsx');

const h = React.createElement;

let panel: ReturnType<typeof captureDocumentEvents>;
beforeEach(() => {
    window.localStorage.clear();
    sdk.clearAuthToken();
    boundary.resetBoundary();
    core.resetCoreSdk();
    const config = makeConfig();
    sdk.AppConfig({
        environment: 'TEST',
        apiBaseUrl: config.apiBaseUrl,
        realm: config.realm,
        clientId: config.clientId,
    });
    window.UDAGlobalConfig = config;
    panel = captureDocumentEvents(['closePanel', 'openPanel']);
});
afterEach(() => {
    panel.stop();
    cleanup();
    mock.restoreAll();
    document.body.innerHTML = '';
});
after(() => {
    assert.deepEqual(
        env.blockedRequests,
        [],
        'no fetch or XMLHttpRequest may leave the process',
    );
    assert.deepEqual(
        boundary.strayRequests,
        [],
        'no SDK request may leave the process',
    );
    env.teardown();
});

const providers = (child: React.ReactElement) =>
    h(AuthProvider, null, h(PanelPositionProvider, null, child));

// The search bar sits below the header with a wider gap once the content is scrolled.
const searchBarSpacing = () => {
    const input = screen.getByPlaceholderText('Search');
    return input.parentElement?.parentElement?.className ?? '';
};

async function scrollMain(main: HTMLElement, scrollTop: number) {
    await act(async () => {
        main.scrollTop = scrollTop;
        main.dispatchEvent(new window.Event('scroll'));
    });
}

test('Header: the search bar follows the scroll position of the layout main element', async () => {
    const added: Array<[EventTarget, string, unknown]> = [];
    const removed: Array<[EventTarget, string, unknown]> = [];
    const proto = window.EventTarget.prototype;
    const originalAdd = proto.addEventListener;
    const originalRemove = proto.removeEventListener;
    type Args = Parameters<typeof originalAdd>;
    mock.method(
        proto,
        'addEventListener',
        function (this: EventTarget, ...args: Args) {
            if ((this as Element).tagName === 'MAIN')
                added.push([this, args[0], args[1]]);
            return originalAdd.apply(this, args);
        },
    );
    mock.method(
        proto,
        'removeEventListener',
        function (this: EventTarget, ...args: Args) {
            if ((this as Element).tagName === 'MAIN')
                removed.push([this, args[0], args[1]]);
            return originalRemove.apply(this, args);
        },
    );

    render(providers(h(Layout, { children: h('p', null, 'panel content') })));
    await act(async () => {
        fireEvent.click(
            await screen.findByRole('button', { name: 'Open UDAN panel' }),
        );
    });

    const main = screen.getByRole('main');
    const scrollListeners = added.filter(
        ([target, type]) => target === main && type === 'scroll',
    );
    assert.equal(
        scrollListeners.length,
        1,
        'one scroll listener on the layout main element',
    );

    assert.match(searchBarSpacing(), /\bmb-4\b/, 'at the top');

    await scrollMain(main, 10);
    assert.match(searchBarSpacing(), /\bmb-4\b/, '10 is not past the limit');

    await scrollMain(main, 11);
    assert.match(searchBarSpacing(), /\bmb-7\b/, 'scrolled past 10');

    await scrollMain(main, 0);
    assert.match(searchBarSpacing(), /\bmb-4\b/, 'back at the top');

    cleanup();
    const gone = removed.filter(
        ([target, type, handler]) =>
            target === main &&
            type === 'scroll' &&
            handler === scrollListeners[0][2],
    );
    assert.equal(gone.length, 1, 'the scroll listener is removed on unmount');
});

test('Header: it follows the element of the ref it is given, whatever its classes', async () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    render(providers(h(Header, { scrollContainerRef: { current: box } })));

    assert.match(searchBarSpacing(), /\bmb-4\b/);
    await scrollMain(box, 11);
    assert.match(searchBarSpacing(), /\bmb-7\b/);
    await scrollMain(box, 0);
    assert.match(searchBarSpacing(), /\bmb-4\b/);
});

test('Header: without a scroll container it renders and the search bar stays', async () => {
    const other = document.createElement('main');
    document.body.appendChild(other);
    render(providers(h(Header, {})));

    assert.ok(screen.getByRole('heading', { name: 'UDAN' }));
    await scrollMain(other, 50);
    assert.match(searchBarSpacing(), /\bmb-4\b/);
});
