// UI behaviour tests of recording a sequence: the live step list, naming, saving, and a failed save
// (RecordingScreen with StepForm and FinalSaveScreen). jsdom + user-event; the SDK mocked at its
// boundary (the recorded steps come from the SDK's storage, the save is `finalSaveSequence`).
import {
    registerUiLoaders,
    installJsdomEnv,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent } from '../helpers/domAssert.ts';
import React from 'react';
import { makeNode, makeConfig } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { Toaster } = await import('sonner');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingScreen } =
    await import('../../src/features/recording/RecordingScreen.tsx');
const { translate } = await import('../../src/util/translation.ts');

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

const recordedSteps = () => [
    makeNode({ id: 1, label: 'Open the shop' }),
    makeNode({ id: 2, label: 'Add to cart' }),
];
const seedRecording = (steps = recordedSteps()) =>
    StorageUtil.setToStore(steps, CONFIG.RECORDING_SEQUENCE, false);

function renderScreen(props: Record<string, any> = {}) {
    const handlers = {
        onCancel: mock.fn(),
        recordHandler: mock.fn(),
        refetchSearch: mock.fn(),
        showLoader: mock.fn(),
    };
    render(
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(RecordingScreen, { config: makeConfig(), ...handlers, ...props }),
        ),
    );
    return handlers;
}

beforeEach(() => {
    window.localStorage.clear();
    boundary.resetBoundary();
    core.resetCoreSdk();
});
afterEach(() => {
    cleanup();
    mock.timers.reset();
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

/** Finish Recording, then type the sequence name: the naming phase. */
async function goToNaming(user: ReturnType<typeof setup>, name?: string) {
    await user.click(screen.getByRole('button', { name: 'Finish Recording' }));
    assert.ok(screen.getByText('Save Recording'), 'the naming screen is shown');
    if (name)
        await user.type(screen.getAllByPlaceholderText('Enter Label')[0], name);
}
/** Number of recorded steps the SDK's storage holds (the cancel and the save leave it empty or unset). */
const recordedCount = () =>
    (StorageUtil.getFromStore(CONFIG.RECORDING_SEQUENCE, false) ?? []).length;
const savePayload = () => calls.finalSaveSequence.at(-1)![0];
/**
 * Lets the promise chain of the component run to its end. Only microtasks are waiting, so one turn
 * of the event loop (`setImmediate`, which the fake clock does not touch) is enough.
 */
const settle = () =>
    act(async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
    });
/**
 * Clicks save with the wait for the search index on the fake clock, and ends it. A save that
 * succeeds waits `CONFIG.indexInterval` before it clears the recorded steps and closes the screen;
 * on the real clock that timer outlives the test and clears the steps of a later one. user-event
 * waits on a real setTimeout after each action, so the click is a fireEvent.
 */
async function saveOnFakeClock() {
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
    });
    await settle();
    assert.ok(calls.finalSaveSequence, 'the save reached the SDK');
}
/** Runs out the wait for the search index of `saveOnFakeClock`; the screen closes. */
async function finishSave() {
    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });
    await settle();
    mock.timers.reset();
}

test('record: with nothing recorded yet the screen asks the user to click through the site', () => {
    renderScreen();
    assert.ok(screen.getByText('Recording Sequence'));
    assert.ok(
        screen.getByText(
            'Navigate and click through the website to capture steps here',
        ),
    );
    assertAbsent(screen.queryByRole('button', { name: 'Finish Recording' }));
});

test('record: the steps captured by the SDK are listed and the last one is open in the form', async () => {
    seedRecording();
    renderScreen();

    assert.ok(screen.getByText('Open the shop'), 'the earlier step is listed');
    assert.ok(
        screen.getByText('Step 2'),
        'the last step is the one in the form',
    );
    assert.ok(screen.getByRole('button', { name: 'Finish Recording' }));
});

test('record: a step captured while the screen is open appears when the SDK says the data was updated', async () => {
    seedRecording([makeNode({ id: 1, label: 'Open the shop' })]);
    renderScreen();
    assert.ok(screen.getByText('Step 1'));

    await act(async () => {
        seedRecording();
        document.dispatchEvent(new CustomEvent('updateRecordedData'));
    });

    assert.ok(screen.getByText('Step 2'));
});

test('record: Cancel clears the recorded steps and tells the parent', async () => {
    const user = setup();
    seedRecording();
    const { onCancel, recordHandler } = renderScreen();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assert.equal(recordedCount(), 0);
    assert.deepEqual(
        recordHandler.mock.calls.map((c) => c.arguments),
        [['cancel']],
    );
    assert.equal(onCancel.mock.callCount(), 1);
});

test('name: Finish Recording opens the naming screen with the recorded steps, aliases and permissions', async () => {
    const user = setup();
    seedRecording();
    renderScreen();

    await goToNaming(user);

    assert.ok(screen.getByText('Recorded Steps'));
    assert.ok(screen.getByText('1. Open the shop'));
    assert.ok(screen.getByText('2. Add to cart'));
    // The permissions are folded away; those of the config start ticked on a new recording.
    assertAbsent(
        screen.queryByRole('checkbox', { name: 'enableForAllDomains' }),
    );
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));
    assert.equal(
        (
            screen.getByRole('checkbox', {
                name: 'enableForAllDomains',
            }) as HTMLInputElement
        ).checked,
        true,
    );
});

test('name: an empty name shows the input error', async () => {
    const user = setup();
    seedRecording();
    renderScreen();
    await goToNaming(user, 'Buy');

    await user.clear(screen.getAllByPlaceholderText('Enter Label')[0]);

    assert.ok(screen.getByText(translate('inputError')));
});

test('name: saving without a name is refused with a validation message and stays on the naming screen', async () => {
    const user = setup();
    seedRecording();
    const { onCancel } = renderScreen();
    await goToNaming(user);

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.ok(await screen.findByText('Step name is required'));
    assert.ok(screen.getByText('Validation Error'));
    assert.equal(calls.finalSaveSequence, undefined, 'nothing was sent');
    assert.ok(screen.getByText('Save Recording'));
    assert.equal(onCancel.mock.callCount(), 0);
});

test('name: aliases can be added and removed before the save', async () => {
    const user = setup();
    seedRecording();
    renderScreen();
    await goToNaming(user, 'Buy');

    await user.click(screen.getByRole('button', { name: 'Add Alias' }));
    await user.click(screen.getByRole('button', { name: 'Add Alias' }));
    const inputs = () =>
        screen.getAllByPlaceholderText('Enter Label') as HTMLInputElement[];
    assert.equal(inputs().length, 3);
    await user.type(inputs()[1], 'Purchase');
    await user.type(inputs()[2], 'Order');
    // remove the first alias: the button next to its input
    const row = inputs()[1].parentElement as HTMLElement;
    await user.click(row.querySelector('button') as HTMLElement);

    assert.deepEqual(
        inputs().map((i) => i.value),
        ['Buy', 'Order'],
    );
});

test('save: the name, aliases, steps and permissions go to the SDK, progress is shown, then the screen closes', async () => {
    const user = setup();
    seedRecording();
    let reportProgress!: (percent: number) => void;
    let finish!: (value: any) => void;
    impl.finalSaveSequence = (
        _payload: any,
        _data: any[],
        onProgress: (p: number) => void,
    ) => {
        reportProgress = onProgress;
        return new Promise((resolve) => {
            finish = resolve;
        });
    };
    const { onCancel, recordHandler, refetchSearch } = renderScreen();
    await goToNaming(user, 'Buy a ticket');
    await user.click(screen.getByRole('button', { name: 'Add Alias' }));
    await user.type(
        screen.getAllByPlaceholderText('Enter Label')[1],
        'Purchase',
    );
    // the index-wait after the save runs on the fake clock; fireEvent because user-event waits on a real timer
    mock.timers.enable({ apis: ['setTimeout'] });

    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
    });

    assert.ok(screen.getByText('Saving Recording…'));
    assert.ok(screen.getByText('0%'));
    await act(async () => {
        reportProgress(40);
    });
    assert.ok(screen.getByText('40%'));

    const payload = savePayload();
    assert.equal(payload.name, JSON.stringify(['Buy a ticket', 'Purchase']));
    assert.equal(payload.domain, 'app.example.test');
    assert.deepEqual(
        payload.userclicknodesSet.map((n: any) => n.id),
        [1, 2],
    );
    assert.deepEqual(payload.additionalParams, {
        enableForAllDomains: true,
        hidden: true,
    });
    assert.deepEqual(
        calls.finalSaveSequence[0][1].map((n: any) => n.id),
        [1, 2],
        'the steps are passed a second time for the per-click saves',
    );

    await act(async () => {
        finish({ response: { id: 99 } });
    });
    assert.ok(screen.getByText('100%'));
    // (The success toast is not checked here: the toast library times itself on the fake clock.)
    assert.equal(
        onCancel.mock.callCount(),
        0,
        'the screen waits for the search index',
    );

    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });
    assert.deepEqual(
        refetchSearch.mock.calls.map((c) => c.arguments),
        [['on']],
    );
    assert.deepEqual(
        recordHandler.mock.calls.map((c) => c.arguments),
        [['cancel']],
    );
    assert.equal(onCancel.mock.callCount(), 1);
    assert.equal(recordedCount(), 0, 'the recorded steps are cleared');
    assert.equal(
        StorageUtil.getFromStore(CONFIG.RECORDING_SWITCH_KEY, true),
        'false',
        'recording is switched off',
    );
});

test('save: unticking and ticking permissions changes what is saved', async () => {
    const user = setup();
    seedRecording();
    renderScreen();
    await goToNaming(user, 'Buy');
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));

    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    await saveOnFakeClock();

    assert.deepEqual(savePayload().additionalParams, {
        enableForAllDomains: true,
        hidden: false,
    });
    await finishSave();
});

test('save: every permission that is turned off is sent as false, not removed', async () => {
    const user = setup();
    seedRecording();
    renderScreen();
    await goToNaming(user, 'Buy');
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));

    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    await user.click(
        screen.getByRole('checkbox', { name: 'enableForAllDomains' }),
    );
    await saveOnFakeClock();

    assert.deepEqual(savePayload().additionalParams, {
        enableForAllDomains: false,
        hidden: false,
    });
    await finishSave();
});

test('save: slow replay adds slowPlaybackTime to the saved parameters', async () => {
    const user = setup();
    seedRecording();
    renderScreen();
    await goToNaming(user, 'Buy');

    await user.click(
        screen.getByRole('button', { name: translate('enableDelayTimeText') }),
    );
    const delay = screen.getByPlaceholderText(
        translate('delayTimePlaceHolder'),
    );
    await user.clear(delay);
    await user.type(delay, '7');
    await saveOnFakeClock();

    assert.equal(savePayload().additionalParams.slowPlaybackTime, 7);
    await finishSave();
});

test('save: with status selection the chosen status is saved, without a choice the status flag is set', async () => {
    const user = setup();
    seedRecording();
    renderScreen({
        config: makeConfig({
            enableStatusSelection: true,
            permissions: undefined,
        }),
    });
    await goToNaming(user, 'Buy');
    await saveOnFakeClock();
    assert.deepEqual(savePayload().additionalParams, { enableStatus: 1 });
    await finishSave();
    cleanup();

    seedRecording();
    renderScreen({
        config: makeConfig({
            enableStatusSelection: true,
            permissions: undefined,
        }),
    });
    await goToNaming(user, 'Buy');
    await user.selectOptions(await screen.findByRole('combobox'), '2');
    await saveOnFakeClock();
    assert.deepEqual(savePayload().additionalParams, { status: 2 });
    await finishSave();
});

test('save: a profanity-cleaned name is the name that is saved', async () => {
    const user = setup();
    seedRecording();
    impl.validateStepNameWithProfanity = async (name: string) => ({
        success: true,
        data: {
            hasProfanity: true,
            cleanedValue: name.replace('darn', '****'),
        },
    });
    renderScreen({ config: makeConfig({ enableProfanity: true }) });
    await goToNaming(user, 'darn route');
    // Leaving the field runs the profanity check; wait for its result before saving.
    await user.tab();
    assert.ok(await screen.findByText(translate('profanityDetected')));
    assert.equal(
        (screen.getAllByPlaceholderText('Enter Label')[0] as HTMLInputElement)
            .value,
        '**** route',
    );

    await saveOnFakeClock();

    assert.deepEqual(JSON.parse(savePayload().name), ['**** route']);
    // The toast library mounts a toast on a timer: let a little of the fake time pass.
    await act(async () => {
        mock.timers.tick(100);
    });
    assert.ok(
        screen.getByText('Profanity has been removed from sequence name.'),
    );
    await finishSave();
});

test('failed save: the SDK rejects, the naming screen comes back with an error and the steps are kept', async () => {
    const user = setup();
    seedRecording();
    impl.finalSaveSequence = async () => {
        throw new Error('backend down');
    };
    const { onCancel, recordHandler, refetchSearch } = renderScreen();
    await goToNaming(user, 'Buy a ticket');

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.ok(await screen.findByText(translate('savedSequenceError')));
    assert.ok(
        screen.getByText('Some steps failed to save previously. Please retry.'),
    );
    assert.ok(screen.getByText('Save Recording'), 'back on the naming screen');
    assert.equal(
        (screen.getByRole('button', { name: 'save' }) as HTMLButtonElement)
            .disabled,
        false,
    );
    assert.equal(
        (screen.getByPlaceholderText('Enter Label') as HTMLInputElement).value,
        'Buy a ticket',
        'the name is kept',
    );
    assert.equal(recordedCount(), 2, 'the recorded steps are kept');
    assert.equal(onCancel.mock.callCount(), 0);
    assert.equal(recordHandler.mock.callCount(), 0);
    assert.equal(refetchSearch.mock.callCount(), 0);
    assert.match(
        String(calls.errorLog.at(-1)![0]),
        /Save Sequence Error: backend down/,
    );
});

test('failed save: an answer without a saved sequence counts as a failure; a retry can succeed', async () => {
    const user = setup();
    seedRecording();
    impl.finalSaveSequence = async () => ({ response: undefined });
    const { onCancel } = renderScreen();
    await goToNaming(user, 'Buy a ticket');

    await user.click(screen.getByRole('button', { name: 'save' }));
    assert.ok(await screen.findByText(translate('savedSequenceError')));
    assert.ok(
        screen.getByText('Some steps failed to save previously. Please retry.'),
    );
    assert.equal(calls.finalSaveSequence.length, 1);

    impl.finalSaveSequence = async () => ({ response: { id: 5 } });
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
    });
    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });

    assert.equal(calls.finalSaveSequence.length, 2);
    assert.equal(onCancel.mock.callCount(), 1);
});

test('naming: Cancel throws the recording away and tells the parent', async () => {
    const user = setup();
    seedRecording();
    const { onCancel, recordHandler } = renderScreen();
    await goToNaming(user, 'Buy');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assert.equal(recordedCount(), 0);
    assert.deepEqual(
        recordHandler.mock.calls.map((c) => c.arguments),
        [['cancel']],
    );
    assert.equal(onCancel.mock.callCount(), 1);
    assert.equal(calls.finalSaveSequence, undefined);
});
