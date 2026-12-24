// A single step is played in the real panel shell: the look for its target closes the panel, which
// removes the opened recording until the panel is opened again. Real HomePageUser, Layout and
// providers; jsdom + user-event; the SDK mocked at its boundary.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent } from '../helpers/domAssert.ts';
import React from 'react';
import { makeRecording, makeConfig } from '../helpers/uiFixtures.ts';
import { makeJwt } from '../helpers/mockBrowser.ts';

const { render, cleanup, screen, act } = await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { installRealStore } = await import('../helpers/realStore.ts');
installRealStore();

const { AuthProvider } = await import('../../src/contexts/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/contexts/PanelPositionContext.tsx');
const HomePageUser = (await import('../../src/components/HomePageUser.tsx'))
    .default;

const { CONFIG, StorageUtil } = sdk;
const { impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });
type User = ReturnType<typeof setup>;

let panel: ReturnType<typeof captureDocumentEvents>;
beforeEach(() => {
    window.localStorage.clear();
    sdk.clearAuthToken();
    boundary.resetBoundary();
    core.resetCoreSdk();
    sdk.store.dispatch(sdk.setSelectedRecordingDetails(null));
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
    // The recording that the list opened.
    StorageUtil.setToStore(makeRecording(), CONFIG.SELECTED_RECORDING, false);
    panel = captureDocumentEvents(['closePanel', 'openPanel']);
});
afterEach(() => {
    panel.stop();
    cleanup();
});
after(() => {
    assert.deepEqual(env.blockedRequests, []);
    assert.deepEqual(boundary.strayRequests, []);
    env.teardown();
});

/** Each look for a step waits for the test: `answers[n](found)` answers the n-th. */
function deferMatches() {
    const answers: Array<(found: boolean) => void> = [];
    impl.matchNode = () =>
        new Promise<boolean>((resolve) => {
            answers.push(resolve);
        });
    return async (n: number, found: boolean) => {
        await act(async () => {
            answers[n](found);
        });
    };
}

const openPanel = async (user: User) => {
    await user.click(
        await screen.findByRole('button', { name: 'Open UDAN panel' }),
    );
    await screen.findByRole('button', { name: 'Delete' });
};

/** Opens the panel on the recording and plays a step, which closes the panel. */
async function playStep(user: User, title: string) {
    await openPanel(user);
    await user.click(screen.getByText(title));
    assertAbsent(screen.queryByText('Steps'), 'the panel is closed');
}

const renderShell = (strict = false) =>
    render(
        h(
            strict ? React.StrictMode : React.Fragment,
            null,
            h(
                AuthProvider,
                null,
                h(PanelPositionProvider, null, h(HomePageUser)),
            ),
        ),
    );

const storedRecording = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);
const storedStatuses = () =>
    storedRecording().userclicknodesSet.map(
        (n: { status?: string }) => n.status,
    );
/** Whether the step of this title shows the completed icon. */
const isShownCompleted = (title: string) =>
    screen
        .getByText(title)
        .closest('.content-stretch.h-\\[44px\\]')
        ?.querySelector('path')
        ?.getAttribute('fill') === 'hsl(var(--widget-status-success))';
const selectedDispatches = () =>
    core.dispatched.filter(
        (a) => a.type === sdk.setSelectedRecordingDetails(null).type,
    );

test('a played step is completed and shown as such when the panel opens again', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');

    await answer(0, true);
    await openPanel(user);

    assert.deepEqual(storedStatuses(), [undefined, undefined, 'completed']);
    assert.equal(isShownCompleted('Pay'), true);
    assert.equal(isShownCompleted('Open the cart'), false);
    assert.equal(
        selectedDispatches().at(-1)?.payload.userclicknodesSet[2].status,
        'completed',
        "the SDK's store has it too",
    );
});

test('two steps played quickly both stay completed', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Open the cart');
    await playStep(user, 'Pay');

    await answer(0, true);
    await answer(1, true);

    assert.deepEqual(storedStatuses(), ['completed', undefined, 'completed']);
});

test('a step found after the recording was left writes nothing', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    const dispatchedBefore = selectedDispatches().length;

    await answer(0, true);

    assert.deepEqual(storedRecording(), {});
    assert.equal(selectedDispatches().length, dispatchedBefore);
});

test('a step not found after the recording was left does not open the panel', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    panel.seen.length = 0;

    await answer(0, false);

    assert.deepEqual(panel.types(), []);
    assert.ok(screen.getByRole('button', { name: 'Open UDAN panel' }));
});

test('a step not found after the player was started from the reopened panel leaves it closed', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Play' }));
    panel.seen.length = 0;

    await answer(0, false);

    assert.deepEqual(panel.types(), []);
    assert.ok(screen.getByRole('button', { name: 'Open UDAN panel' }));
});

test('a step not found opens the panel again', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');

    await answer(0, false);

    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));
});

test('Restart: the reopened panel shows the recording as playing, not as completed', async () => {
    const user = setup();
    const data = makeRecording({
        steps: [
            { id: 1, label: 'One', status: 'completed' },
            { id: 2, label: 'Two', status: 'completed' },
        ],
    });
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
    renderShell();
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Restart' }));

    await openPanel(user);

    assert.ok(screen.getByRole('button', { name: 'Pause' }));
    assertAbsent(screen.queryByRole('button', { name: 'Restart' }));
});

// ── what the SDK's store keeps between two mounts ──────────────────────────

/** Hides the panel with its own close button and opens it again. */
async function reopenPanel(user: User) {
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await openPanel(user);
}

async function editLabels(user: User) {
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    return screen.getByLabelText('Recording name') as HTMLInputElement;
}

test('a new name stays after a step was played and the panel was opened again twice', async () => {
    const user = setup();
    const answer = deferMatches();
    renderShell();
    await playStep(user, 'Pay');
    await answer(0, true);
    await openPanel(user);
    const name = await editLabels(user);
    await user.clear(name);
    await user.type(name, 'New name');
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByRole('heading', { name: 'New name' });

    await reopenPanel(user);

    assert.equal((await editLabels(user)).value, 'New name');
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByRole('heading', { name: 'New name' });
    assert.deepEqual(
        JSON.parse(boundary.calls.updateRecording.at(-1)?.[0].name),
        ['New name'],
    );
});

for (const strict of [false, true]) {
    const where = strict ? ' in React StrictMode' : '';

    test(`Restart after a played step: the reopened panel shows Pause${where}`, async () => {
        const user = setup();
        const answer = deferMatches();
        StorageUtil.setToStore(
            makeRecording({
                steps: [
                    { id: 1, label: 'One', status: 'completed' },
                    { id: 2, label: 'Two' },
                ],
            }),
            CONFIG.SELECTED_RECORDING,
            false,
        );
        renderShell(strict);
        await playStep(user, 'Two');
        await answer(0, true);
        await openPanel(user);
        await user.click(screen.getByRole('button', { name: 'Restart' }));

        await openPanel(user);

        assert.ok(screen.getByRole('button', { name: 'Pause' }));
        assertAbsent(screen.queryByRole('button', { name: 'Restart' }));
    });

    test(`a panel that is open again shows the step that is found then${where}`, async () => {
        const user = setup();
        const answer = deferMatches();
        renderShell(strict);
        await playStep(user, 'Pay');
        await openPanel(user);

        await answer(0, true);

        assert.equal(isShownCompleted('Pay'), true);
    });
}

test('a step not found after Play on a card leaves the panel closed', async () => {
    const user = setup();
    const answer = deferMatches();
    impl.fetchSearchResults = async () => [makeRecording()];
    renderShell();
    await playStep(user, 'Pay');
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Go back' }));
    let started = () => {};
    const isStarted = new Promise<void>((resolve) => {
        started = resolve;
    });
    document.addEventListener('ContinuePlay', started, { once: true });
    await user.click(
        await screen.findByRole('button', { name: 'Play Checkout flow' }),
    );
    // The card sends `ContinuePlay` a moment after the click.
    await act(() => isStarted);
    panel.seen.length = 0;

    await answer(0, false);

    assert.deepEqual(panel.types(), []);
    assert.ok(screen.getByRole('button', { name: 'Open UDAN panel' }));
});

test('a new name stays after a late step name check wrote to the store while the panel was hidden', async () => {
    const user = setup();
    window.UDAGlobalConfig = makeConfig({ enableEditClickedName: true });
    const check = Promise.withResolvers<unknown>();
    renderShell();
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Step name'));
    await user.type(screen.getByLabelText('Step name'), 'Basket');
    impl.validateStepNameWithProfanity = () => check.promise;
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]);
    await act(async () => {
        check.resolve({
            success: true,
            data: { hasProfanity: false, cleanedValue: 'Basket' },
        });
    });
    assert.ok(selectedDispatches().at(-1)?.payload, 'the store has a copy');
    impl.validateStepNameWithProfanity =
        boundary.defaults.validateStepNameWithProfanity;

    // End the step edit, then rename the recording.
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    const name = screen.getByLabelText('Recording name') as HTMLInputElement;
    await user.clear(name);
    await user.type(name, 'New name');
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByRole('heading', { name: 'New name' });
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await openPanel(user);

    assert.equal((await editLabels(user)).value, 'New name');
});
