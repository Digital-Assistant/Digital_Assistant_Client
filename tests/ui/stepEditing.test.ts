// UI behaviour tests of the step form: edit a step (rename, validate, save, cancel), the checks that
// block a save, and the recording-mode form. `StepForm` is driven alone and through `RecordingDetail`
// (the edit mode of an opened recording). jsdom + user-event; the SDK mocked at its boundary.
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
import { makeRecording, makeConfig, makeNode } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, act, waitFor } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { Toaster } = await import('sonner');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingDetail } =
    await import('../../src/features/playback/RecordingDetail.tsx');
const { StepForm } = await import('../../src/features/sequence/StepForm.tsx');

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

let panel: ReturnType<typeof captureDocumentEvents>;
beforeEach(() => {
    window.localStorage.clear();
    boundary.resetBoundary();
    core.resetCoreSdk();
    panel = captureDocumentEvents([
        'closePanel',
        'openPanel',
        'ContinuePlay',
        'PausePlay',
    ]);
});
afterEach(() => {
    panel.stop();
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

const storedRecording = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);
/** The name of the first step as the SDK's step-name update stores it (`meta.displayText`). */
const storedStepName = () =>
    JSON.parse(storedRecording().userclicknodesSet[0].objectdata).meta
        .displayText;
const dispatchedTypes = () => core.dispatchedTypes();
const typeOf = (action: { type: string }) => action.type;

/** What the SDK's store holds while step 0 is being edited. */
const editingState = (
    original: any,
    flags: { validationRequired?: boolean; validationCompleted?: boolean } = {},
) => ({
    editableStepForm: {
        currentEditingIndex: 0,
        editingWorkflow: {
            isEditing: true,
            validationRequired: false,
            validationCompleted: false,
            originalStepData: original,
            ...flags,
        },
    },
});

function renderDetail(props: Record<string, any> = {}) {
    const handlers = {
        onBack: mock.fn(),
        refetchSearch: mock.fn(),
        showLoader: mock.fn(),
    };
    const data = props.data ?? makeRecording();
    render(
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(RecordingDetail, {
                title: 'Fallback title',
                config: makeConfig(),
                ...handlers,
                ...props,
                data,
            }),
        ),
    );
    return { ...handlers, data };
}

/** Opens the recording in edit mode and the first step in the step form. */
async function openFirstStepForEdit(user: ReturnType<typeof setup>) {
    await user.click(
        await screen.findByRole('button', { name: 'Edit recording' }),
    );
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );
    assert.ok(screen.getByText('Step 1'));
}

// ── editing a step of an opened recording ──────────────────────────────────

test('edit step: Edit shows the edit icons and the icon of a step starts the step edit in the SDK', async () => {
    const user = setup();
    const { data } = renderDetail();

    await screen.findByRole('button', { name: 'Edit recording' });
    assertAbsent(
        screen.queryByRole('button', { name: /^Edit Open/ }),
        'no edit icons before Edit',
    );
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    assert.ok(screen.getByRole('button', { name: 'Done editing' }));
    assert.ok(screen.getByRole('button', { name: 'Edit Enter the address' }));

    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );

    const action = core.dispatched.find(
        (a) => a.type === typeOf(sdk.startStepEditing({} as any)),
    );
    assert.ok(action, 'startStepEditing was dispatched');
    assert.equal(action.payload.recordingId, 42);
    assert.equal(action.payload.index, 0);
    assert.deepEqual(
        action.payload.stepData,
        data.userclicknodesSet[0],
        'the SDK gets a copy of the step to restore on cancel',
    );
    assert.ok(screen.getByText('Step 1'));
    assert.ok(screen.getByRole('button', { name: 'Validate' }));
});

test('edit step: Validate is off until the SDK asks for a validation, Save step until it is completed', async () => {
    const user = setup();
    const { data } = renderDetail();
    await openFirstStepForEdit(user);

    assert.equal(
        (screen.getByRole('button', { name: 'Validate' }) as HTMLButtonElement)
            .disabled,
        true,
    );
    assert.equal(
        (screen.getByRole('button', { name: 'Save step' }) as HTMLButtonElement)
            .disabled,
        true,
    );

    await act(async () => {
        core.setCoreState(
            editingState(data.userclicknodesSet[0], {
                validationRequired: true,
            }),
        );
    });
    assert.equal(
        (screen.getByRole('button', { name: 'Validate' }) as HTMLButtonElement)
            .disabled,
        false,
    );
    assert.equal(
        (screen.getByRole('button', { name: 'Save step' }) as HTMLButtonElement)
            .disabled,
        true,
    );

    await act(async () => {
        core.setCoreState(
            editingState(data.userclicknodesSet[0], {
                validationRequired: true,
                validationCompleted: true,
            }),
        );
    });
    assert.equal(
        (screen.getByRole('button', { name: 'Save step' }) as HTMLButtonElement)
            .disabled,
        false,
    );
});

test('edit step: rename, validate by playing the recording, then save writes the step to the backend', async () => {
    const user = setup();
    const { data, refetchSearch, showLoader } = renderDetail();
    await openFirstStepForEdit(user);
    const original = data.userclicknodesSet[0];

    // Rename: the pencil, the new name, the tick.
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByDisplayValue('Open the cart');
    await user.clear(input);
    await user.type(input, 'Open the basket');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    assert.deepEqual(calls.validateStepNameWithProfanity.at(-1), [
        'Open the basket',
        false,
    ]);
    // The name field closes after the validation of the name (a promise): wait for the new name.
    assert.ok(await screen.findByText('Open the basket'));
    assert.equal(storedStepName(), 'Open the basket');
    assert.ok(
        dispatchedTypes().includes(typeOf(sdk.startValidation())),
        'the SDK is asked to validate the change',
    );

    // The SDK wants the change validated: Validate plays the recording with the panel closed.
    await act(async () => {
        core.setCoreState(editingState(original, { validationRequired: true }));
    });
    await user.click(screen.getByRole('button', { name: 'Validate' }));
    assert.deepEqual(panel.types(), ['closePanel', 'ContinuePlay']);
    assert.equal(
        StorageUtil.getFromStore(CONFIG.RECORDING_IS_PLAYING, true),
        'on',
    );
    assert.ok(
        core.dispatched.some(
            (a) => a.type === typeOf(sdk.startValidation()) && a.payload === 42,
        ),
    );

    // The playback validated the step: Save step is on.
    await act(async () => {
        core.setCoreState(
            editingState(original, {
                validationRequired: true,
                validationCompleted: true,
            }),
        );
    });
    await user.click(screen.getByRole('button', { name: 'Save step' }));

    // The step is saved through a chain of promises and the form closes at its end: wait for that.
    await waitFor(() => assertAbsent(screen.queryByText('Step 1')));
    const lastSave = calls.saveStepChanges.at(-1);
    assert.ok(lastSave, 'the step save reached the SDK');
    const [saveArgs] = lastSave;
    assert.equal(saveArgs.index, 0);
    assert.equal(saveArgs.stepEditValue, 'Open the basket');
    assert.equal(saveArgs.isUpdateMode, true);
    assert.equal(
        calls.updateRecordClicks.length,
        1,
        'the step goes to the backend',
    );
    assert.equal(calls.updateRecordClicks[0][0].id, 1);
    assert.deepEqual(calls.updateSequnceIndex, [[42]]);
    assert.equal(calls.updateRecording.length, 1, 'then the whole recording');
    assert.equal(
        calls.updateRecording[0][0].userclicknodesSet[0].clickednodename,
        'Open the basket',
    );
    assert.deepEqual(calls.recordUserClickData.at(-1), ['editStep', '', 42]);
    assert.deepEqual(
        refetchSearch.mock.calls.map((c) => c.arguments),
        [['on']],
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
    assert.ok(
        dispatchedTypes().includes(typeOf(sdk.cancelStepEditing())),
        'the edit ends in the SDK',
    );
    assertAbsent(screen.queryByText('Step 1'), 'the form closes');
    assert.equal(
        screen.getAllByRole('button', { name: /^Edit (Open|Enter|Pay)/ })
            .length,
        3,
        'the steps list is back',
    );
});

test('edit step: a failed save shows an error, writes nothing to the backend and closes the form', async () => {
    const user = setup();
    impl.saveStepChanges = async () => {
        throw new Error('save failed');
    };
    const { data, showLoader, refetchSearch } = renderDetail();
    await openFirstStepForEdit(user);
    await act(async () => {
        core.setCoreState(
            editingState(data.userclicknodesSet[0], {
                validationRequired: true,
                validationCompleted: true,
            }),
        );
    });

    await user.click(screen.getByRole('button', { name: 'Save step' }));

    assert.ok(await screen.findByText('Failed to save step changes.'));
    // The form closes after the loader is switched off: wait for it before the rest.
    await waitFor(() => assertAbsent(screen.queryByText('Step 1')));
    assert.equal(calls.updateRecordClicks, undefined);
    assert.equal(calls.updateRecording, undefined);
    assert.equal(refetchSearch.mock.callCount(), 0);
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
});

test('edit step: Cancel closes the form, restores the original step and ends the edit in the SDK', async () => {
    const user = setup();
    const { data } = renderDetail();
    await openFirstStepForEdit(user);
    const original = data.userclicknodesSet[0];
    await act(async () => {
        core.setCoreState(editingState(original));
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByDisplayValue('Open the cart');
    await user.clear(input);
    await user.type(input, 'Something else');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    assert.equal(storedStepName(), 'Something else');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assertAbsent(screen.queryByText('Step 1'), 'the form closes');
    assert.equal(
        storedStepName(),
        'Open the cart',
        'the original step is back',
    );
    assert.ok(dispatchedTypes().includes(typeOf(sdk.cancelStepEditing())));
    assert.equal(calls.updateRecording, undefined, 'nothing was written');
});

test('edit step: the close button of the form cancels like Cancel', async () => {
    const user = setup();
    renderDetail();
    await openFirstStepForEdit(user);

    await user.click(screen.getByRole('button', { name: 'Close' }));

    assertAbsent(screen.queryByText('Step 1'));
    assert.ok(dispatchedTypes().includes(typeOf(sdk.cancelStepEditing())));
});

test('edit step: Done leaves the edit mode and cancels a step edit in progress', async () => {
    const user = setup();
    renderDetail();
    await openFirstStepForEdit(user);

    await user.click(screen.getByRole('button', { name: 'Done editing' }));

    assertAbsent(screen.queryByText('Step 1'));
    assertAbsent(screen.queryByRole('button', { name: /^Edit Open/ }));
    assert.ok(screen.getByRole('button', { name: 'Edit recording' }));
    assert.ok(dispatchedTypes().includes(typeOf(sdk.cancelStepEditing())));
});

test('edit step: an empty name shows the error and blocks the change', async () => {
    const user = setup();
    renderDetail();
    await openFirstStepForEdit(user);
    const startValidations = () =>
        dispatchedTypes().filter((t) => t === typeOf(sdk.startValidation()));

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByDisplayValue('Open the cart'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    assert.ok(
        await screen.findByText('Step name is required'),
        'the error is shown',
    );
    assert.ok(screen.getByText('Validation Error'));
    assert.equal(storedStepName(), 'Open the cart', 'the step is unchanged');
    assert.equal(startValidations().length, 0, 'no validation is asked for');
    assert.ok(
        screen.getByRole('button', { name: 'Save' }),
        'the name field stays open',
    );
});

test('edit step: profanity in the name is replaced by the cleaned name and reported', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = async (name: string) => ({
        success: true,
        data: {
            hasProfanity: name.includes('darn'),
            cleanedValue: name.replace('darn', '****'),
        },
    });
    renderDetail({ config: makeConfig({ enableProfanity: true }) });
    await openFirstStepForEdit(user);

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByDisplayValue('Open the cart');
    await user.clear(input);
    await user.type(input, 'darn cart');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    assert.deepEqual(calls.validateStepNameWithProfanity.at(-1), [
        'darn cart',
        true,
    ]);
    assert.ok(
        await screen.findByText(
            'Profanity has been removed from your step name.',
        ),
    );
    assert.equal(storedStepName(), '**** cart');
});

test('edit step: the skip-during-play and personal-information boxes update the stored step', async () => {
    const user = setup();
    renderDetail();
    await openFirstStepForEdit(user);
    const meta = () =>
        JSON.parse(storedRecording().userclicknodesSet[0].objectdata).meta;

    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    assert.equal(meta().skipDuringPlay, true);
    await user.click(
        screen.getByRole('button', { name: 'Personal information' }),
    );
    assert.equal(meta().isPersonal, true);
    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    assert.equal(meta().skipDuringPlay, false);
});

// ── the step form alone ────────────────────────────────────────────────────

function renderForm(props: Record<string, any> = {}) {
    const recordData = props.recordData ?? [
        makeNode({ id: 1, label: 'Open the cart' }),
    ];
    const handlers = {
        onCancel: mock.fn(),
        onSave: mock.fn(),
        onValidate: mock.fn(),
        storeRecording: mock.fn(),
    };
    render(
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(StepForm, {
                mode: 'editing',
                stepNumber: 1,
                title: 'Open the cart',
                recordData,
                stepIndex: 0,
                config: makeConfig(),
                // `sequenceLabels` is left out on purpose: the component has a stable default for it.
                ...handlers,
                ...props,
            }),
        ),
    );
    return handlers;
}

test('StepForm without sequenceLabels settles: no render loop (stable default for the prop)', async () => {
    // The default `sequenceLabels = []` was a new array on each render, and an effect that depends on
    // it ran on each render without end (React: "Maximum update depth exceeded").
    // The counter throws above a limit, so a loop fails this test at once. Without it the loop never
    // ends and `npm test` hangs (a synchronous loop blocks timers, so a test timeout cannot stop it).
    const MAX_COMMITS = 50;
    let commits = 0;
    const recordData = [makeNode({ id: 1, label: 'Open the cart' })];
    render(
        h(
            React.Profiler,
            {
                id: 'step-form',
                onRender: () => {
                    commits++;
                    if (commits > MAX_COMMITS) {
                        throw new Error(
                            `StepForm render loop: more than ${MAX_COMMITS} commits while idle`,
                        );
                    }
                },
            },
            h(StepForm, {
                mode: 'editing',
                stepNumber: 1,
                title: 'Open the cart',
                recordData,
                stepIndex: 0,
                config: makeConfig(),
                onCancel: () => {},
            }),
        ),
    );
    await act(async () => {});
    const settled = commits;
    // A short real window, longer than the 100 ms reset timer of the form.
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 250));
    });

    assert.ok(
        settled < 20,
        `the form settles after a few renders (got ${settled})`,
    );
    assert.equal(commits, settled, 'no further render while idle');
});

test('StepForm (editing): Validate and Save step follow the validation flags and pass the step to the handlers', async () => {
    const user = setup();
    const { onValidate, onSave } = renderForm({
        validationRequired: true,
        validationCompleted: true,
    });

    await user.click(screen.getByRole('button', { name: 'Validate' }));
    assert.equal(onValidate.mock.callCount(), 1);
    const [validated] = onValidate.mock.calls[0].arguments;
    assert.equal(validated.title, 'Open the cart');
    // With no element type recorded the select holds the "Please Select" placeholder option.
    assert.equal(
        validated.type,
        JSON.stringify({
            inputElement: '',
            inputType: '',
            displayName: 'Please Select',
            systemTag: '',
        }),
    );

    await user.click(screen.getByRole('button', { name: 'Save step' }));
    assert.equal(onSave.mock.callCount(), 1);
    const [saved] = onSave.mock.calls[0].arguments;
    assert.equal(saved.number, 1);
    assert.equal(saved.title, 'Open the cart');
    assert.equal(saved.skipDuringPlay, false);
    assert.equal(saved.personalInformation, false);
});

test('StepForm (editing): Save step stays off while the step is not validated, Cancel works', async () => {
    const user = setup();
    const { onSave, onCancel } = renderForm({
        validationRequired: false,
        validationCompleted: false,
    });

    await user.click(screen.getByRole('button', { name: 'Save step' }));
    assert.equal(onSave.mock.callCount(), 0);
    assert.equal(
        (screen.getByRole('button', { name: 'Validate' }) as HTMLButtonElement)
            .disabled,
        true,
    );

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    assert.equal(onCancel.mock.callCount(), 1);
});

for (const [state, props, weight] of [
    ['recording', { mode: 'recording' }, 'font-normal'],
    ['not validated', { validationCompleted: false }, 'font-normal'],
    ['validated', { validationCompleted: true }, 'font-bold'],
] as const) {
    test(`StepForm: Save step keeps the Raleway family next to its font weight (${state})`, () => {
        renderForm(props);

        // tailwind-merge drops a font class that it takes for a weight when a later weight class follows.
        const { classList } = screen.getByRole('button', { name: 'Save step' });
        assert.ok(
            classList.contains("font-[family-name:'Raleway',sans-serif]"),
            `the family class is there: ${classList.value}`,
        );
        assert.ok(classList.contains(weight), `the weight is ${weight}`);
    });
}

test("StepForm (editing): a name that is not accepted shows the SDK's message and nothing is stored", async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = async () => ({
        success: false,
        error: 'Use at least 3 characters',
    });
    const { storeRecording } = renderForm();

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const input = screen.getByDisplayValue('Open the cart');
    await user.clear(input);
    await user.type(input, 'ab');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    assert.ok(await screen.findByText('Use at least 3 characters'));
    assert.equal(storeRecording.mock.callCount(), 0);
    assert.equal(
        core.dispatched.length > 0 &&
            dispatchedTypes().includes(typeOf(sdk.startValidation())),
        false,
    );
});

test('StepForm (editing): the delay field turns slow replay on and is passed on', async () => {
    const user = setup();
    const { onValidate } = renderForm({ validationRequired: true });

    const delay = screen.getByPlaceholderText('Delay in seconds (optional)');
    await user.type(delay, '4');
    await user.click(screen.getByRole('button', { name: 'Validate' }));

    // The field starts at "3", so typing "4" gives 34.
    assert.equal((delay as HTMLInputElement).value, '34');
    assert.equal(onValidate.mock.calls.at(-1)!.arguments[0].delay, 34);
    assert.ok(
        dispatchedTypes().includes(typeOf(sdk.startValidation())),
        'typing a delay asks the SDK to validate',
    );
});

test('StepForm (recording): shows the steps so far and Finish Recording passes name, aliases and permissions on', async () => {
    const user = setup();
    const onFinalSave = mock.fn();
    const onSaveStep = mock.fn();
    renderForm({
        mode: 'recording',
        stepNumber: 3,
        completedSteps: [
            { number: 1, title: 'Home' },
            { number: 2, title: 'Search' },
        ],
        sequenceName: 'Buy a ticket',
        sequenceLabels: [
            { label: 'Purchase' },
            { label: '  ' },
            { label: 'Order' },
        ],
        tmpPermissions: { enableForAllDomains: true },
        onFinalSave,
        onSaveStep,
        onValidate: undefined,
        recordData: [],
    });

    assert.ok(screen.getByText('Home'));
    assert.ok(screen.getByText('Search'));
    assert.ok(screen.getByText('Step 3'));

    await user.click(screen.getByRole('button', { name: 'Finish Recording' }));
    assert.deepEqual(
        onFinalSave.mock.calls.map((c) => c.arguments[0]),
        [
            {
                name: 'Buy a ticket',
                labels: ['Purchase', 'Order'],
                additionalParams: { enableForAllDomains: true },
            },
        ],
    );

    await user.click(screen.getByRole('button', { name: 'Save step' }));
    assert.equal(onSaveStep.mock.callCount(), 1);
    assert.equal(onSaveStep.mock.calls[0].arguments[0].number, 3);
});

test('StepForm (recording): the edit pencil is there only with enableEditClickedName', async () => {
    renderForm({
        mode: 'recording',
        onValidate: undefined,
        config: makeConfig({ enableEditClickedName: false }),
    });
    assertAbsent(screen.queryByRole('button', { name: 'Edit' }));
    cleanup();
    renderForm({
        mode: 'recording',
        onValidate: undefined,
        config: makeConfig({ enableEditClickedName: true }),
    });
    assert.ok(screen.getByRole('button', { name: 'Edit' }));
});

/** The metadata of the first step in the last `storeRecording` call. */
const lastStoredMeta = (
    storeRecording: ReturnType<typeof renderForm>['storeRecording'],
) => {
    const steps: unknown = storeRecording.mock.calls.at(-1)?.arguments.at(0);
    assert.ok(Array.isArray(steps), 'the steps were stored');
    return JSON.parse(steps[0].objectdata).meta;
};

test('StepForm (recording): Save step stores the cleaned name with the properties of the step', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = async (name: string) => ({
        success: true,
        data: {
            hasProfanity: true,
            cleanedValue: name.replace('cart', '****'),
        },
    });
    const { storeRecording } = renderForm({
        mode: 'recording',
        onValidate: undefined,
        config: makeConfig({ enableSkipDuringPlay: true }),
    });
    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    await user.type(
        screen.getByPlaceholderText('Delay in seconds (optional)'),
        '4',
    );
    storeRecording.mock.resetCalls();

    await user.click(screen.getByRole('button', { name: 'Save step' }));

    assert.ok(await screen.findByText('Open the ****'));
    const { recordData, ...saved } = calls.saveStepChanges[0][0];
    assert.equal(recordData.length, 1);
    assert.deepEqual(saved, {
        index: 0,
        stepEditValue: 'Open the ****',
        isUpdateMode: false,
        tooltipInfo: '',
        slowPlaybackTime: 34,
        skipDuringPlay: true,
        isPersonal: false,
    });
    assert.equal(storeRecording.mock.callCount(), 1);
});

for (const [mode, asksForValidation] of [
    ['recording', false],
    ['editing', true],
] as const) {
    const wasValidationAsked = () =>
        dispatchedTypes().includes(typeOf(sdk.startValidation()));

    test(`StepForm (${mode}): the highlight type opens the tooltip field and both are stored`, async () => {
        const user = setup();
        const { storeRecording } = renderForm({
            mode,
            config: makeConfig({
                enableNodeTypeSelection: true,
                enableTooltipAddition: true,
            }),
        });
        const tooltip = () =>
            screen.queryByPlaceholderText('Custom Tool Tip (optional)');
        assertAbsent(tooltip());

        await user.selectOptions(screen.getByLabelText('Type'), 'Highlight');
        assert.equal(
            lastStoredMeta(storeRecording).selectedElement.systemTag,
            'highlight',
        );
        const field = tooltip();
        assert.ok(field, 'the tooltip field is shown');
        await user.type(field, 'Press here');
        await user.click(screen.getByRole('button', { name: 'Save tool tip' }));

        assert.equal(lastStoredMeta(storeRecording).tooltipInfo, 'Press here');
        assert.equal(wasValidationAsked(), asksForValidation);
    });

    test(`StepForm (${mode}): the AI input label and description are stored`, async () => {
        const user = setup();
        const { storeRecording } = renderForm({
            mode,
            config: makeConfig({ enableAISearch: true }),
        });

        await user.type(screen.getByLabelText('AI Input'), 'First Name');
        await user.click(
            screen.getByRole('button', { name: 'Save input label' }),
        );
        assert.equal(lastStoredMeta(storeRecording).inputType, 'First Name');

        await user.type(
            screen.getByLabelText('AI input description'),
            'The name of the user',
        );
        await user.click(
            screen.getByRole('button', { name: 'Save input description' }),
        );
        assert.equal(
            lastStoredMeta(storeRecording).inputTypeDescription,
            'The name of the user',
        );
        assert.equal(wasValidationAsked(), asksForValidation);
    });
}

test('StepForm: the help icons explain the two boxes while the pointer is on them', async () => {
    const user = setup();
    renderForm();
    for (const [icon, text] of [
        ['Skip step help', 'Skip this step during playback'],
        ['Personal data help', 'This field contains personal information'],
    ]) {
        await user.hover(screen.getByRole('button', { name: icon }));
        assert.ok(screen.getByText(text));
        await user.unhover(screen.getByRole('button', { name: icon }));
        assertAbsent(screen.queryByText(text));
    }
});
