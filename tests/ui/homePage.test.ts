// UI behaviour tests of the panel shell: Layout (floating button, open and close, position,
// minimised while recording) and HomePageUser (sign-in screen, recordings list, search, open a
// recording, start a recording). Real components with the real AuthProvider and
// PanelPositionProvider; jsdom + user-event; the SDK mocked at its boundary.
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
import { assertAbsent } from '../helpers/domAssert.ts';
import React from 'react';
import { makeRecording, makeConfig } from '../helpers/uiFixtures.ts';
import { makeJwt } from '../helpers/mockBrowser.ts';

const { render, cleanup, screen, act, fireEvent, waitFor } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

const { AuthProvider } = await import('../../src/contexts/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/contexts/PanelPositionContext.tsx');
const { Layout } = await import('../../src/components/Layout.tsx');
const HomePageUser = (await import('../../src/components/HomePageUser.tsx'))
    .default;

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

function signIn() {
    const session = {
        sessionKey: 'SK-UI',
        authenticated: true,
        authenticationSource: 'keycloak',
        authData: {
            id: '7',
            token: makeJwt({ sub: 'sub-ui', azp: 'uda-client' }),
            expiresAt: Date.now() + 600_000,
        },
    };
    window.localStorage.setItem(
        CONFIG.USER_AUTH_DATA_KEY,
        JSON.stringify(session),
    );
}

function configure(overrides: Record<string, unknown> = {}) {
    const config = makeConfig(overrides);
    sdk.AppConfig({
        environment: 'TEST',
        apiBaseUrl: config.apiBaseUrl,
        realm: config.realm,
        clientId: config.clientId,
    });
    window.UDAGlobalConfig = config;
    return config;
}

let panel: ReturnType<typeof captureDocumentEvents>;
beforeEach(() => {
    window.localStorage.clear();
    sdk.clearAuthToken();
    boundary.resetBoundary();
    core.resetCoreSdk();
    configure();
    panel = captureDocumentEvents([
        'closePanel',
        'openPanel',
        'ContinuePlay',
        'RequestUDASessionData',
    ]);
});
afterEach(() => {
    panel.stop();
    cleanup();
    mock.timers.reset();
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

const openPanelButton = () =>
    screen.findByRole('button', { name: 'Open UDAN panel' });
async function openPanel() {
    await act(async () => {
        fireEvent.click(await openPanelButton());
    });
}

// ── Layout ─────────────────────────────────────────────────────────────────

function renderLayout(props: Record<string, any> = {}) {
    return render(
        providers(
            h(Layout, { ...props, children: h('p', null, 'panel content') }),
        ),
    );
}

test('Layout: starts as the floating button, opens the panel on click and closes it from the header', async () => {
    const user = setup();
    renderLayout();

    assert.ok(await openPanelButton());
    assertAbsent(screen.queryByText('panel content'));

    await user.click(screen.getByRole('button', { name: 'Open UDAN panel' }));
    assert.ok(screen.getByText('panel content'));
    assert.ok(screen.getByRole('heading', { name: 'UDAN' }), 'the header');
    assert.ok(screen.getByText(/Copyrights Reserved/), 'the footer');
    assertAbsent(screen.queryByRole('button', { name: 'Open UDAN panel' }));

    await user.click(screen.getByRole('button', { name: 'Close' }));
    assertAbsent(screen.queryByText('panel content'));
    assert.ok(screen.getByRole('button', { name: 'Open UDAN panel' }));
    assert.deepEqual(calls.recordUserClickData.at(-1), ['UDAPanelClosed']);
});

test("Layout: the SDK's openPanel and closePanel events show and hide the panel", async () => {
    renderLayout();
    await openPanelButton();

    await act(async () => {
        document.dispatchEvent(new CustomEvent('openPanel'));
    });
    assert.ok(screen.getByText('panel content'));

    await act(async () => {
        document.dispatchEvent(new CustomEvent('closePanel'));
    });
    assertAbsent(screen.queryByText('panel content'));
});

test('Layout: with enableUdaIcon off there is no floating button and the page element opens the panel', async () => {
    const trigger = document.createElement('div');
    trigger.id = 'my-open-button';
    document.body.appendChild(trigger);
    renderLayout({
        config: makeConfig({
            enableUdaIcon: false,
            udaDivId: 'my-open-button',
        }),
    });
    await act(async () => {});

    assertAbsent(screen.queryByRole('button', { name: 'Open UDAN panel' }));
    assert.ok(
        trigger.classList.contains('uda_exclude'),
        'the page element is excluded from recording',
    );

    await act(async () => {
        trigger.click();
    });
    assert.ok(screen.getByText('panel content'));
});

test('Layout: the panel snaps to the other side with Toggle panel position', async () => {
    const user = setup();
    renderLayout();
    await openPanel();
    const panelBox = () =>
        screen.getByRole('main').parentElement as HTMLElement;

    assert.equal(panelBox().style.right, '20px');
    await user.click(
        screen.getByRole('button', { name: 'Toggle panel position' }),
    );
    assert.equal(panelBox().style.left, '20px');
    assert.equal(panelBox().style.right, '');
});

test('Layout: minimised for recording shows only the floating button, which asks the parent to reopen', async () => {
    const user = setup();
    const onFloatingButtonClick = mock.fn();
    renderLayout({ minimizeForRecording: true, onFloatingButtonClick });

    assertAbsent(screen.queryByText('panel content'));
    await user.click(await openPanelButton());
    assert.equal(onFloatingButtonClick.mock.callCount(), 1);
});

test('Layout: the Record button shows only when a handler is given', async () => {
    const user = setup();
    const onRecClick = mock.fn();
    const { rerender } = renderLayout();
    await openPanel();
    assertAbsent(screen.queryByRole('button', { name: 'Record' }));

    rerender(
        providers(
            h(Layout, { onRecClick, children: h('p', null, 'panel content') }),
        ),
    );
    await user.click(screen.getByRole('button', { name: 'Record' }));
    assert.equal(onRecClick.mock.callCount(), 1);
});

// ── HomePageUser ───────────────────────────────────────────────────────────

function renderHome() {
    return render(providers(h(HomePageUser)));
}

test('HomePageUser: signed out shows the sign-in screen without search or Record, and Sign in asks the worker', async () => {
    const user = setup();
    renderHome();
    await openPanel();

    const button = await screen.findByRole('button', {
        name: 'Sign in with Google',
    });
    assertAbsent(screen.queryByRole('button', { name: 'Record' }));
    assertAbsent(screen.queryByPlaceholderText('Search'));

    await user.click(button);
    const requests = panel.seen
        .filter((e) => e.type === 'RequestUDASessionData')
        .map((e) => e.detail?.data);
    assert.ok(
        requests.includes('UDASignIn'),
        'the sign-in request reaches the content script',
    );
});

test('HomePageUser: signed in lists the recordings of the search', async () => {
    signIn();
    impl.fetchSearchResults = async () => [
        makeRecording({ id: '1', names: ['Checkout flow'] }),
        makeRecording({ id: '2', names: ['Reset password'] }),
    ];
    renderHome();
    await openPanel();

    assert.ok(await screen.findByText('Checkout flow'));
    assert.ok(screen.getByText('Reset password'));
    assert.deepEqual(Object.keys(calls.fetchSearchResults[0][0]).sort(), [
        'domain',
        'keyword',
        'page',
    ]);
    assert.equal(calls.fetchSearchResults[0][0].keyword, '');
    assert.equal(calls.fetchSearchResults[0][0].page, 0);
    assert.ok(screen.getByRole('button', { name: 'Record' }));
});

test('HomePageUser: an empty search result says so', async () => {
    signIn();
    renderHome();
    await openPanel();

    assert.ok(await screen.findByText('No recordings found.'));
});

test('HomePageUser: a failing search shows the empty list, not a crash', async () => {
    signIn();
    impl.fetchSearchResults = async () => {
        throw new Error('search failed');
    };
    renderHome();
    await openPanel();

    assert.ok(await screen.findByText('No recordings found.'));
});

test('HomePageUser: typing a search and pressing Enter searches for the keyword', async () => {
    const user = setup();
    signIn();
    renderHome();
    await openPanel();
    await screen.findByText('No recordings found.');

    await user.type(screen.getAllByPlaceholderText('Search')[0], 'cart{Enter}');

    // the list waits 500 ms after the last change before it searches
    await waitFor(
        () => assert.equal(calls.fetchSearchResults.at(-1)![0].keyword, 'cart'),
        { timeout: 3000 },
    );
});

test('HomePageUser: the link that a card shares opens that recording', async (t) => {
    const user = setup();
    signIn();
    // The Server's ids are numbers.
    const recording = makeRecording({ id: 9, names: ['Checkout flow'] });
    impl.fetchSearchResults = async () => [recording];
    impl.fetchRecord = async () => recording;
    renderHome();
    await openPanel();

    await user.click(
        await screen.findByRole('button', { name: 'Share Checkout flow' }),
    );
    const link = new URL(window.location.href);
    link.searchParams.set(CONFIG.UDA_URL_Param, '9');
    assert.ok(screen.getByText(link.toString()));
    assert.ok(!('fetchRecord' in calls), 'nothing is opened yet');
    cleanup();

    const before = window.location.href;
    t.after(() => window.history.replaceState(null, '', before));
    window.history.replaceState(null, '', link);
    renderHome();
    await openPanel();

    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));
    assert.deepEqual(
        calls.fetchRecord?.map(([request]) => request.id),
        ['9'],
    );
});

test('HomePageUser: opening a recording shows its detail and Go back returns to the list', async () => {
    const user = setup();
    signIn();
    const recording = makeRecording({ id: '9', names: ['Checkout flow'] });
    impl.fetchSearchResults = async () => [recording];
    renderHome();
    await openPanel();

    await user.click(
        await screen.findByRole('button', { name: 'View Checkout flow' }),
    );
    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));
    assert.ok(screen.getByText('Enter the address'));
    assert.equal(
        StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false).id,
        '9',
    );

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    assert.ok(
        await screen.findByRole('button', { name: 'View Checkout flow' }),
    );
    assertAbsent(screen.queryByRole('heading', { name: 'Steps' }));
});

test('HomePageUser: Play on a card hides the panel and opens the recording in play mode', async () => {
    const user = setup();
    signIn();
    impl.fetchSearchResults = async () => [
        makeRecording({ id: '9', names: ['Checkout flow'] }),
    ];
    renderHome();
    await openPanel();

    await user.click(
        await screen.findByRole('button', { name: 'Play Checkout flow' }),
    );

    assert.ok(panel.types().includes('closePanel'));
    assert.deepEqual(
        calls.recordUserClickData.find((c) => c[0] === 'play'),
        ['play', '', '9'],
    );
    assert.equal(
        StorageUtil.getFromStore(CONFIG.RECORDING_IS_PLAYING, true),
        'on',
    );
    // The panel is hidden while the page is played; the floating button brings it back on the detail.
    assertAbsent(screen.queryByRole('heading', { name: 'Steps' }));
    await user.click(await openPanelButton());
    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));
});

test('HomePageUser: Record, Start and the countdown start the SDK recording and show the recording screen', async () => {
    const user = setup();
    signIn();
    renderHome();
    await openPanel();
    await user.click(await screen.findByRole('button', { name: 'Record' }));
    assert.ok(screen.getByText('Click here to start recording'));
    // The countdown runs on the fake clock: it is on before Start, and Start is a fireEvent
    // (user-event waits on a real timer after each action).
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    });
    assert.ok(screen.getByText('Starting Recording in'));
    assert.ok(screen.getByText('3'));

    await act(async () => {
        mock.timers.tick(1000);
    });
    assert.ok(screen.getByText('2'));
    await act(async () => {
        mock.timers.tick(1000);
    });
    assert.ok(screen.getByText('1'));
    assert.equal(
        calls.startRecording?.length,
        undefined,
        'the SDK starts on the last tick',
    );
    await act(async () => {
        mock.timers.tick(1000);
    });

    assert.equal(calls.startRecording.length, 1);
    assert.ok(screen.getByText('Recording Sequence'));
    assertAbsent(
        screen.queryByRole('button', { name: 'Record' }),
        'no second recording while one runs',
    );
});

test('HomePageUser: Cancel on the start screen goes back to the list and stops the SDK recording', async () => {
    const user = setup();
    signIn();
    renderHome();
    await openPanel();
    await user.click(await screen.findByRole('button', { name: 'Record' }));

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assert.equal(calls.cancelRecording.length, 1);
    assert.ok(await screen.findByText('No recordings found.'));
    assert.ok(screen.getByRole('button', { name: 'Record' }));
});

test('HomePageUser: a recording that was running before a page reload comes back and the SDK is re-attached', async () => {
    signIn();
    StorageUtil.setToStore('true', CONFIG.RECORDING_SWITCH_KEY, true);
    renderHome();
    await openPanel();

    assert.ok(await screen.findByText('Recording Sequence'));
    assert.equal(calls.startRecording.length, 1);
});

test('HomePageUser: with enableUDAIconDuringRecording the panel hides while recording and the icon brings it back', async () => {
    const user = setup();
    signIn();
    configure({ enableUDAIconDuringRecording: true });
    StorageUtil.setToStore('true', CONFIG.RECORDING_SWITCH_KEY, true);
    renderHome();

    // minimised: only the floating button, no panel
    const icon = await openPanelButton();
    assertAbsent(screen.queryByText('Recording Sequence'));

    await user.click(icon);
    assert.ok(await screen.findByText('Recording Sequence'));
});
