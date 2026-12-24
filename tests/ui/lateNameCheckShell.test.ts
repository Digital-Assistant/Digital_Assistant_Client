// A name check of the step form answers after the form is gone: the panel is hidden, or the edit is
// over. Real HomePageUser, Layout and providers; jsdom + user-event; the SDK mocked at its boundary,
// and the test plays the SDK's editing state.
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
import React from 'react';
import { makeRecording, makeConfig, makeNode } from '../helpers/uiFixtures.ts';
import { makeJwt } from '../helpers/mockBrowser.ts';

const { render, cleanup, screen, act } = await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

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
    const config = makeConfig({ enableEditClickedName: true });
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
    panel = captureDocumentEvents(['ContinuePlay']);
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

/** The name check waits until the test answers it. */
function holdNameCheck() {
    const check = Promise.withResolvers<unknown>();
    impl.validateStepNameWithProfanity = () => check.promise;
    return (name: string) =>
        act(async () => {
            check.resolve({
                success: true,
                data: { hasProfanity: false, cleanedValue: name },
            });
        });
}

const openPanel = async (user: User) =>
    user.click(await screen.findByRole('button', { name: 'Open UDAN panel' }));
/** The close button of the panel's header; the step form has one too. */
const hidePanel = (user: User) =>
    user.click(screen.getAllByRole('button', { name: 'Close' })[0]);

const renderShell = () =>
    render(
        h(AuthProvider, null, h(PanelPositionProvider, null, h(HomePageUser))),
    );

async function typeNewName(user: User) {
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Step name'));
    await user.type(screen.getByLabelText('Step name'), 'Basket');
}

const displayText = (step: { objectdata: string }) =>
    JSON.parse(step.objectdata).meta.displayText;

// ── recording ──────────────────────────────────────────────────────────────

const recordedStep = (label: string) => {
    const step = makeNode({ id: 0, label });
    delete step.id;
    step.objectdata = JSON.stringify({
        meta: { displayText: label },
        node: { outerHTML: `<button>${label}</button>` },
    });
    return step;
};
const recordedNames = () =>
    (StorageUtil.getFromStore(CONFIG.RECORDING_SEQUENCE, false) ?? []).map(
        displayText,
    );

/** The panel while a recording of one step runs, with a new name typed for it. */
async function recordAndRename(user: User) {
    StorageUtil.setToStore(true, CONFIG.RECORDING_SWITCH_KEY, true);
    StorageUtil.setToStore(
        [recordedStep('Open the cart')],
        CONFIG.RECORDING_SEQUENCE,
        false,
    );
    renderShell();
    await openPanel(user);
    await typeNewName(user);
    const answer = holdNameCheck();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    return answer;
}

/** As the SDK records a click while the panel is hidden. */
const recordClick = (label: string) =>
    StorageUtil.setToStore(
        [
            ...StorageUtil.getFromStore(CONFIG.RECORDING_SEQUENCE, false),
            recordedStep(label),
        ],
        CONFIG.RECORDING_SEQUENCE,
        false,
    );

test('recording: a hidden panel keeps the new name and a step recorded meanwhile', async () => {
    const user = setup();
    const answer = await recordAndRename(user);
    await hidePanel(user);
    recordClick('Pay');

    await answer('Basket');

    assert.deepEqual(recordedNames(), ['Basket', 'Pay']);
});

test('recording: a panel that is open again reads the step that a late check wrote', async () => {
    const user = setup();
    const answer = await recordAndRename(user);
    await hidePanel(user);
    await openPanel(user);

    await answer('Basket');

    assert.deepEqual(recordedNames(), ['Basket']);
    await user.click(screen.getByRole('button', { name: 'Finish Recording' }));
    assert.ok(screen.getByText('1. Basket'));
});

test('recording: a name check that answers after Cancel brings no step back', async () => {
    const user = setup();
    const answer = await recordAndRename(user);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await answer('Basket');

    assert.deepEqual(recordedNames(), []);
});

// ── editing ────────────────────────────────────────────────────────────────

const editing = (isEditing: boolean) =>
    act(async () => {
        core.setCoreState({
            editableStepForm: {
                currentEditingIndex: isEditing ? 0 : null,
                editingWorkflow: { isEditing, validationRequired: true },
            },
        });
    });

const storedRecording = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);
const validations = () =>
    core.dispatched.filter((a) => a.type === sdk.startValidation().type).length;

/** The panel on an opened recording, in the edit of its first step. */
async function editFirstStep(user: User) {
    StorageUtil.setToStore(makeRecording(), CONFIG.SELECTED_RECORDING, false);
    renderShell();
    await openPanel(user);
    await user.click(
        await screen.findByRole('button', { name: 'Edit recording' }),
    );
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );
    await editing(true);
}

test('editing: a name saved while the panel is hidden is stored and validated', async () => {
    const user = setup();
    await editFirstStep(user);
    await typeNewName(user);
    const answer = holdNameCheck();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await hidePanel(user);
    const before = validations();

    await answer('Basket');

    assert.equal(displayText(storedRecording().userclicknodesSet[0]), 'Basket');
    assert.equal(validations(), before + 1);
});

test('editing: Validate goes on while the panel is hidden', async () => {
    const user = setup();
    await editFirstStep(user);
    const answer = holdNameCheck();
    await user.click(screen.getByRole('button', { name: 'Validate' }));
    await hidePanel(user);

    await answer('Open the cart');

    assert.deepEqual(panel.types(), ['ContinuePlay']);
});

for (const [what, leave] of [
    ['Cancel of the step', 'Cancel'],
    ['leaving the recording', 'Go back'],
] as const) {
    test(`editing: a name check that answers after ${what} writes and validates nothing`, async () => {
        const user = setup();
        await editFirstStep(user);
        await typeNewName(user);
        const answer = holdNameCheck();
        await user.click(screen.getByRole('button', { name: 'Save' }));
        await user.click(screen.getByRole('button', { name: leave }));
        await editing(false);
        const before = [storedRecording(), validations()];

        await answer('Basket');

        assert.deepEqual([storedRecording(), validations()], before);
    });
}
