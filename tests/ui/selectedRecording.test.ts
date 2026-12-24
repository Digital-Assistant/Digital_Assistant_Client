// The selected recording in the real panel shell: Play on a card, a save that answers after the
// recording was left, and a recording that changes outside the panel. Real HomePageUser, Layout and
// providers; jsdom; the SDK mocked at its boundary.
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

const { render, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

const { AuthProvider } =
    await import('../../src/features/auth/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/app/PanelPositionContext.tsx');
const HomePageUser = (await import('../../src/app/HomePageUser.tsx')).default;

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });
type User = ReturnType<typeof setup>;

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
    window.localStorage.setItem(
        CONFIG.USER_AUTH_DATA_KEY,
        JSON.stringify({
            sessionKey: 'SK-UI',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: {
                id: '7',
                token: makeJwt({ sub: 'sub-ui', azp: 'uda-client' }),
                expiresAt: Date.now() + 600_000,
            },
        }),
    );
    impl.fetchSearchResults = async () => [makeRecording()];
    panel = captureDocumentEvents(['closePanel', 'ContinuePlay']);
});
afterEach(() => {
    panel.stop();
    cleanup();
    mock.timers.reset();
});
after(() => {
    assert.deepEqual(env.blockedRequests, []);
    assert.deepEqual(boundary.strayRequests, []);
    env.teardown();
});

async function openList() {
    render(
        h(AuthProvider, null, h(PanelPositionProvider, null, h(HomePageUser))),
    );
    await act(async () => {
        fireEvent.click(
            await screen.findByRole('button', { name: 'Open UDAN panel' }),
        );
    });
}

async function openRecording(user: User) {
    await openList();
    await user.click(
        await screen.findByRole('button', { name: 'View Checkout flow' }),
    );
    await screen.findByRole('button', { name: 'Delete' });
}

const storedRecording = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);

test('Play on a card closes the panel and starts the player in the same click', async () => {
    await openList();
    const card = await screen.findByRole('button', {
        name: 'Play Checkout flow',
    });
    // The clock is held: nothing that waits for a timer runs.
    mock.timers.enable({ apis: ['setTimeout'] });
    panel.seen.length = 0;

    await act(async () => {
        fireEvent.click(card);
    });

    assert.deepEqual(panel.types(), ['closePanel', 'ContinuePlay']);
    assert.equal(storedRecording().id, 42);
    assert.equal(
        StorageUtil.getFromStore(CONFIG.RECORDING_IS_PLAYING, true),
        'on',
    );
    await act(async () => {
        mock.timers.tick(1000);
    });
    assert.deepEqual(panel.types(), ['closePanel', 'ContinuePlay']);
});

test('the panel follows the stored recording at each change of the SDK store', async () => {
    await openList();
    await screen.findByRole('button', { name: 'View Checkout flow' });
    // As the SDK does it: it writes the page's storage itself, then changes its store.
    const sdkStores = async (value: unknown) => {
        await act(async () => {
            StorageUtil.setToStore(value, CONFIG.SELECTED_RECORDING, false);
            core.setCoreState({});
        });
    };

    await sdkStores(makeRecording());
    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));

    await sdkStores({});
    assert.ok(
        await screen.findByRole('button', { name: 'View Checkout flow' }),
    );
    assertAbsent(screen.queryByRole('heading', { name: 'Steps' }));
});

/** Holds the Server's answer to the update of a recording until `release` is called. */
function holdUpdate() {
    const held = Promise.withResolvers<void>();
    impl.updateRecording = async (recording: unknown) => {
        await held.promise;
        return recording;
    };
    return async () => {
        await act(async () => {
            held.resolve();
        });
    };
}

async function assertLeft() {
    assert.ok(
        await screen.findByRole('button', { name: 'View Checkout flow' }),
    );
    assertAbsent(screen.queryByRole('heading', { name: 'Steps' }));
    assert.deepEqual(storedRecording(), {});
}

test('a step save that answers after Go back does not put the recording back', async () => {
    const user = setup();
    await openRecording(user);
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );
    // The SDK's answer once the change of the step was validated by playing it.
    await act(async () => {
        core.setCoreState({
            editableStepForm: {
                currentEditingIndex: 0,
                editingWorkflow: {
                    isEditing: true,
                    validationCompleted: true,
                },
            },
        });
    });
    const release = holdUpdate();
    await user.click(screen.getByRole('button', { name: 'Save step' }));
    assert.equal(calls.updateRecording?.length, 1, 'the save is held');

    await user.click(screen.getByRole('button', { name: 'Go back' }));
    await release();

    await assertLeft();
});

test('a name save that answers after Go back does not put the recording back', async () => {
    const user = setup();
    await openRecording(user);
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    const release = holdUpdate();
    await user.click(screen.getByRole('button', { name: 'save' }));
    assert.equal(calls.updateRecording.length, 1, 'the save is held');

    // The label form has no Go back: the panel is closed and opened again, which shows the title bar.
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    await user.click(
        await screen.findByRole('button', { name: 'Open UDAN panel' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Go back' }));
    await release();

    await assertLeft();
});
