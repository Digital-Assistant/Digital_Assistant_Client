// UI behaviour tests of the step form's state: what it shows for a step, what a change stores and
// which draft it writes to the SDK, and what happens when the form moves to another step.
// `StepForm` is rendered alone, jsdom + user-event, the SDK mocked at its boundary.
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
import { makeConfig, makeNode } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, act, waitFor } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { Toaster } = await import('sonner');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { StepForm } = await import('../../src/features/sequence/StepForm.tsx');

const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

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

const EMAIL = {
    inputElement: 'input',
    inputType: 'email',
    displayName: 'Email Field',
    systemTag: 'email',
};
const HIGHLIGHT = {
    inputElement: 'highlight',
    inputType: 'highlight',
    displayName: 'Highlight',
    systemTag: 'highlight',
};
const PLEASE_SELECT = {
    inputElement: '',
    inputType: '',
    displayName: 'Please Select',
    systemTag: '',
};

const firstStep = (meta: Record<string, unknown> = {}) =>
    makeNode({ id: 1, label: 'Open the cart', meta });
const secondStep = (meta: Record<string, unknown> = {}) =>
    makeNode({ id: 2, label: 'Pay', meta });

type FormProps = React.ComponentProps<typeof StepForm>;

/** Renders the form; `update` renders it again with other props, as its parent does. */
function renderForm(props: Partial<FormProps> = {}) {
    const handlers = {
        onCancel: mock.fn(),
        onSave: mock.fn(),
        onValidate: mock.fn(),
        storeRecording: mock.fn(),
    };
    let current: FormProps = {
        mode: 'editing',
        stepNumber: 1,
        title: 'Open the cart',
        recordData: [firstStep()],
        stepIndex: 0,
        config: makeConfig(),
        ...handlers,
        ...props,
    };
    const element = () =>
        h(React.Fragment, null, h(Toaster), h(StepForm, current));
    const { rerender } = render(element());
    const update = (next: Partial<FormProps>) => {
        current = { ...current, ...next };
        rerender(element());
    };
    return { ...handlers, update };
}

/** Runs `change` and then the clock past the first 100 ms after a step is shown. */
function settle<T>(change: () => T): T {
    mock.timers.enable({ apis: ['setTimeout'] });
    const result = change();
    act(() => mock.timers.tick(100));
    mock.timers.reset();
    return result;
}

const typeOf = (action: { type: string }) => action.type;
const DRAFT = typeOf(sdk.updateDraftChanges({}));
const VALIDATION = typeOf(sdk.startValidation());
const drafts = () =>
    core.dispatched.filter((a) => a.type === DRAFT).map((a) => a.payload);
const validations = () =>
    core.dispatched.filter((a) => a.type === VALIDATION).length;
const lastDraftMeta = () => JSON.parse(drafts().at(-1).objectdata).meta;
type Handler = ReturnType<typeof renderForm>['storeRecording'];

/** The metadata of a step in the last `storeRecording` call. */
const storedMeta = (storeRecording: Handler, index = 0) => {
    const steps: unknown = storeRecording.mock.calls.at(-1)?.arguments.at(0);
    assert.ok(Array.isArray(steps), 'the steps were stored');
    return JSON.parse(steps[index].objectdata).meta;
};

const typeSelect = () => screen.getByLabelText('Type') as HTMLSelectElement;
const optionTexts = () =>
    [...typeSelect().options].map((option) => option.textContent);
const delayField = () =>
    screen.getByPlaceholderText(
        'Delay in seconds (optional)',
    ) as HTMLInputElement;
const tooltipField = () =>
    screen.queryByPlaceholderText(
        'Custom Tool Tip (optional)',
    ) as HTMLInputElement | null;
const isTicked = (name: string) =>
    !!screen.getByRole('button', { name }).querySelector('svg');
const validatedWith = (onValidate: Handler) =>
    onValidate.mock.calls.at(-1)?.arguments[0];

// ── what the form shows for a step ─────────────────────────────────────────

test('StepForm shows the stored properties of the step', async () => {
    const user = setup();
    const step = firstStep({
        displayText: 'Stored name',
        skipDuringPlay: true,
        isPersonal: true,
        slowPlaybackTime: 7,
        inputType: 'First Name',
        inputTypeDescription: 'The name',
        tooltipInfo: 'Press here',
        selectedElement: HIGHLIGHT,
    });
    const { onValidate } = renderForm({
        recordData: [step],
        validationRequired: true,
        config: makeConfig({ enableAISearch: true }),
    });

    assert.ok(screen.getByText('Stored name'));
    assert.equal(isTicked('Skip during play'), true);
    assert.equal(isTicked('Personal information'), true);
    assert.equal(delayField().value, '7');
    assert.equal(typeSelect().value, JSON.stringify(HIGHLIGHT));
    assert.ok(screen.getByText('Press here'));
    assert.equal(
        (screen.getByLabelText('AI Input') as HTMLInputElement).value,
        'First Name',
    );
    assert.equal(
        (screen.getByLabelText('AI input description') as HTMLInputElement)
            .value,
        'The name',
    );

    await user.click(screen.getByRole('button', { name: 'Validate' }));
    assert.deepEqual(validatedWith(onValidate), {
        title: 'Stored name',
        delay: 7,
        type: JSON.stringify(HIGHLIGHT),
        tooltip: 'Press here',
    });
});

for (const mode of ['editing', 'recording'] as const) {
    test(`StepForm (${mode}): the step type list is "Please Select" and the SDK's element types`, () => {
        renderForm({
            mode,
            config: makeConfig({ enableNodeTypeSelection: true }),
        });

        assert.deepEqual(optionTexts(), [
            'Please Select',
            ...sdk.fetchHtmlFormElements().map((e) => e.displayName),
        ]);
        assert.equal(typeSelect().value, JSON.stringify(PLEASE_SELECT));
    });

    test(`StepForm (${mode}): a step with an element type has it selected, without "Please Select"`, () => {
        renderForm({
            mode,
            recordData: [firstStep({ selectedElement: EMAIL })],
            config: makeConfig({ enableNodeTypeSelection: true }),
        });

        assert.equal(optionTexts().includes('Please Select'), false);
        assert.equal(typeSelect().value, JSON.stringify(EMAIL));
    });

    test(`StepForm (${mode}): with no element types from the SDK, only editing adds Link and High Light`, () => {
        impl.fetchHtmlFormElements = () => [];
        renderForm({
            mode,
            type: 'Highlight',
            recordData: [firstStep({ selectedElement: EMAIL })],
            config: makeConfig({ enableNodeTypeSelection: true }),
        });

        assert.deepEqual(
            optionTexts(),
            mode === 'editing' ? ['Link', 'High Light'] : [],
        );
        if (mode === 'editing')
            assert.equal(typeSelect().value, 'Highlight', 'the type prop');
    });
}

test('StepForm: an unnamed step shows "Home" for the first recorded step, else "Step Title"', () => {
    for (const [mode, stepNumber, text] of [
        ['recording', 1, 'Home'],
        ['recording', 2, 'Step Title'],
        ['editing', 1, 'Step Title'],
    ] as const) {
        renderForm({ mode, stepNumber, title: undefined, recordData: [] });
        assert.ok(screen.getByText(text), `${mode} step ${stepNumber}`);
        cleanup();
    }
});

test('StepForm: the close button calls onClose when it is given, not onCancel', async () => {
    const user = setup();
    const onClose = mock.fn();
    const { onCancel } = renderForm({ onClose });

    await user.click(screen.getByRole('button', { name: 'Close' }));

    assert.equal(onClose.mock.callCount(), 1);
    assert.equal(onCancel.mock.callCount(), 0);
});

// ── opening a step, moving to another step ─────────────────────────────────

test('StepForm: opening a step sends no draft', () => {
    settle(() =>
        renderForm({
            recordData: [
                firstStep({
                    slowPlaybackTime: 7,
                    skipDuringPlay: true,
                    tooltipInfo: 'Press here',
                    selectedElement: HIGHLIGHT,
                }),
            ],
        }),
    );

    assert.deepEqual(drafts(), []);
});

test('StepForm: another step is shown with its own properties and no draft is sent', async () => {
    const user = setup();
    const recordData = [
        firstStep({ slowPlaybackTime: 7, skipDuringPlay: true }),
        secondStep({ isPersonal: true, tooltipInfo: 'Second tip' }),
    ];
    const { update, onValidate } = settle(() =>
        renderForm({ recordData, validationRequired: true }),
    );

    settle(() => update({ stepIndex: 1, stepNumber: 2 }));

    assert.ok(screen.getByText('Pay'));
    assert.equal(isTicked('Skip during play'), false);
    assert.equal(isTicked('Personal information'), true);
    // The field keeps the seconds of the step before, but the delay is off.
    assert.equal(delayField().value, '7');
    assert.deepEqual(drafts(), []);

    await user.click(screen.getByRole('button', { name: 'Validate' }));
    assert.equal(validatedWith(onValidate).delay, undefined);
    assert.equal(validatedWith(onValidate).tooltip, 'Second tip');
});

test('StepForm: after a change, switching steps writes nothing to the other step', async () => {
    const user = setup();
    const recordData = [firstStep(), secondStep()];
    const { update } = settle(() => renderForm({ recordData }));
    await user.type(delayField(), '4');
    const written = drafts().length;
    assert.ok(written > 0);

    settle(() => update({ stepIndex: 1, stepNumber: 2 }));

    assert.equal(drafts().length, written, 'no draft for the switch');
    assert.deepEqual(
        drafts().map((draft) => draft.id),
        drafts().map(() => 1),
    );
});

test('StepForm: new content of the same step does not replace the fields', () => {
    const { update } = settle(() => renderForm());

    settle(() =>
        update({
            recordData: [
                firstStep({ displayText: 'Changed outside', isPersonal: true }),
            ],
        }),
    );

    assert.ok(screen.getByText('Open the cart'));
    assert.equal(isTicked('Personal information'), false);
});

test('StepForm: a new id at the same place shows the new step', () => {
    const { update } = settle(() => renderForm());

    settle(() => update({ recordData: [secondStep()] }));

    assert.ok(screen.getByText('Pay'));
});

test('StepForm (recording): an open name field and tooltip field stay open on the next step', async () => {
    const user = setup();
    const recordData = [
        firstStep({ selectedElement: HIGHLIGHT }),
        secondStep({ selectedElement: HIGHLIGHT, tooltipInfo: 'Second tip' }),
    ];
    const { update } = settle(() =>
        renderForm({
            mode: 'recording',
            onValidate: undefined,
            recordData,
            config: makeConfig({
                enableEditClickedName: true,
                enableTooltipAddition: true,
            }),
        }),
    );
    await user.click(screen.getByRole('button', { name: 'Edit' }));

    settle(() => update({ stepIndex: 1, stepNumber: 2 }));

    assert.ok(screen.getByDisplayValue('Pay'), 'the name field is open');
    assert.equal(tooltipField()?.value, 'Second tip');
});

// ── changes and the draft ──────────────────────────────────────────────────

test('StepForm (editing): a change writes the step with all fields of the form as the draft', async () => {
    const user = setup();
    const step = firstStep({ selectedElement: EMAIL });
    settle(() => renderForm({ recordData: [step] }));

    // The field starts at "3", so typing "4" gives 34.
    await user.type(delayField(), '4');

    assert.equal(drafts().length, 1);
    const { objectdata } = drafts()[0];
    assert.deepEqual(drafts()[0], { ...step, objectdata });
    assert.deepEqual(JSON.parse(objectdata), {
        meta: {
            displayText: 'Open the cart',
            selectedElement: EMAIL,
            tooltipInfo: '',
            slowPlaybackTime: 34,
            skipDuringPlay: false,
            isPersonal: false,
            type: JSON.stringify(EMAIL),
        },
        node: {},
    });
    assert.equal(validations(), 1);
});

test('StepForm (editing): name, boxes, delay and AI inputs each write the draft', async () => {
    const user = setup();
    settle(() => renderForm({ config: makeConfig({ enableAISearch: true }) }));

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByDisplayValue('Open the cart'), '!');
    assert.equal(drafts().at(-1).clickednodename, 'Open the cart!');
    assert.equal(lastDraftMeta().displayText, 'Open the cart!');

    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    assert.equal(lastDraftMeta().skipDuringPlay, true);
    await user.click(
        screen.getByRole('button', { name: 'Personal information' }),
    );
    assert.equal(lastDraftMeta().isPersonal, true);
    await user.clear(delayField());
    assert.equal('slowPlaybackTime' in lastDraftMeta(), false);
    await user.type(screen.getByLabelText('AI Input'), 'A');
    assert.equal(lastDraftMeta().inputType, 'A');
    await user.type(screen.getByLabelText('AI input description'), 'B');
    assert.equal(lastDraftMeta().inputTypeDescription, 'B');
    assert.equal(drafts().length, 6, 'one draft for each change');
});

test('StepForm (editing): a change made as soon as a step is shown writes the draft of that step', async () => {
    const user = setup();
    // No time passes on this clock between showing a step and changing it.
    mock.timers.enable({ apis: ['Date'] });
    const { update } = renderForm({ recordData: [firstStep(), secondStep()] });

    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    assert.equal(drafts().length, 1);
    assert.equal(drafts()[0].id, 1);

    update({ stepIndex: 1, stepNumber: 2 });
    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    assert.equal(drafts().length, 2);
    assert.equal(drafts()[1].id, 2);
    assert.equal(drafts()[1].clickednodename, 'Pay');
    assert.equal(lastDraftMeta().skipDuringPlay, true);
});

test('StepForm (recording): a name check that answers after the form moved on leaves the next step alone', async () => {
    const user = setup();
    let answer = () => {};
    impl.validateStepNameWithProfanity = () =>
        new Promise((resolve) => {
            answer = () =>
                resolve({
                    success: true,
                    data: { hasProfanity: true, cleanedValue: '**** cart' },
                });
        });
    const { update, storeRecording } = renderForm({
        mode: 'recording',
        onValidate: undefined,
        recordData: [firstStep(), secondStep()],
        config: makeConfig({ enableEditClickedName: true }),
    });
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    update({ stepIndex: 1, stepNumber: 2 });
    await act(async () => answer());

    assert.ok(
        screen.getByDisplayValue('Pay'),
        'the next step keeps its name and its open name field',
    );
    assert.equal(
        storedMeta(storeRecording, 0).displayText,
        '**** cart',
        'the cleaned name goes to the step it was checked for',
    );
    assert.equal(storedMeta(storeRecording, 1).displayText, 'Pay');
});

test('StepForm (recording): a change writes no draft', async () => {
    const user = setup();
    settle(() =>
        renderForm({
            mode: 'recording',
            onValidate: undefined,
            config: makeConfig({ enableSkipDuringPlay: true }),
        }),
    );

    await user.click(screen.getByRole('button', { name: 'Skip during play' }));
    await user.type(delayField(), '4');

    assert.deepEqual(drafts(), []);
});

for (const mode of ['editing', 'recording'] as const) {
    test(`StepForm (${mode}): a step type change stores the element type`, async () => {
        const user = setup();
        const { storeRecording } = settle(() =>
            renderForm({
                mode,
                config: makeConfig({ enableNodeTypeSelection: true }),
            }),
        );

        await user.selectOptions(typeSelect(), 'Email Field');

        assert.equal(storeRecording.mock.callCount(), 1);
        assert.deepEqual(storedMeta(storeRecording).selectedElement, EMAIL);
        assert.equal(typeSelect().value, JSON.stringify(EMAIL));
        assert.deepEqual(
            core.dispatched.map((a) => a.type),
            mode === 'editing' ? [VALIDATION, DRAFT] : [],
        );
        if (mode === 'editing') {
            assert.deepEqual(lastDraftMeta().selectedElement, EMAIL);
            assert.equal(lastDraftMeta().type, JSON.stringify(EMAIL));
        }
    });
}

// ── the tooltip ────────────────────────────────────────────────────────────

test('StepForm (editing): a stored tooltip opens for editing on a click and is saved', async () => {
    const user = setup();
    const { storeRecording } = settle(() =>
        renderForm({
            recordData: [
                firstStep({
                    tooltipInfo: 'Old tip',
                    selectedElement: HIGHLIGHT,
                }),
            ],
        }),
    );
    assertAbsent(tooltipField());

    await user.click(screen.getByText('Old tip'));
    const field = tooltipField();
    assert.ok(field);
    assert.equal(field.value, 'Old tip');
    await user.clear(field);
    await user.type(field, 'New tip');
    assert.equal(lastDraftMeta().tooltipInfo, 'New tip');
    await user.click(screen.getByRole('button', { name: 'Save tool tip' }));

    assert.equal(storedMeta(storeRecording).tooltipInfo, 'New tip');
    assert.equal(validations(), 1);
    assertAbsent(tooltipField(), 'the preview is back');
    assert.ok(screen.getByText('New tip'));
});

test('StepForm (editing): an empty tooltip is not stored', async () => {
    const user = setup();
    const { storeRecording } = settle(() =>
        renderForm({
            recordData: [firstStep({ selectedElement: HIGHLIGHT })],
        }),
    );

    await user.click(screen.getByRole('button', { name: 'Save tool tip' }));

    assert.equal(storeRecording.mock.callCount(), 0);
    assert.equal(validations(), 0);
});

test('StepForm (recording): a stored tooltip is shown in its field', () => {
    renderForm({
        mode: 'recording',
        onValidate: undefined,
        recordData: [
            firstStep({ tooltipInfo: 'Old tip', selectedElement: HIGHLIGHT }),
        ],
        config: makeConfig({ enableTooltipAddition: true }),
    });

    assert.equal(tooltipField()?.value, 'Old tip');
});

// ── the three name checks ──────────────────────────────────────────────────

const failNameCheck = () => {
    impl.validateStepNameWithProfanity = async () => ({
        success: false,
        error: 'Use at least 3 characters',
    });
};

test('StepForm (editing): Validate goes on after a failed name check', async () => {
    const user = setup();
    failNameCheck();
    const { onValidate } = renderForm({ validationRequired: true });

    await user.click(screen.getByRole('button', { name: 'Validate' }));

    await waitFor(() => assert.equal(onValidate.mock.callCount(), 1));
    assert.equal(validatedWith(onValidate).title, 'Open the cart');
    assert.equal(calls.validateStepNameWithProfanity.length, 1);
});

test('StepForm (editing): Validate passes and shows the cleaned name', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = async () => ({
        success: true,
        data: { hasProfanity: true, cleanedValue: 'Open the ****' },
    });
    const { onValidate, storeRecording } = renderForm({
        validationRequired: true,
    });

    await user.click(screen.getByRole('button', { name: 'Validate' }));

    assert.ok(await screen.findByText('Open the ****'));
    assert.equal(validatedWith(onValidate).title, 'Open the ****');
    assert.equal(storeRecording.mock.callCount(), 0);
});

test('StepForm (recording): Save step goes on after a failed name check and writes the draft steps', async () => {
    const user = setup();
    failNameCheck();
    const onSaveStep = mock.fn();
    const { storeRecording } = renderForm({
        mode: 'recording',
        onValidate: undefined,
        onSaveStep,
    });

    await user.click(screen.getByRole('button', { name: 'Save step' }));

    await waitFor(() => assert.equal(storeRecording.mock.callCount(), 1));
    assert.equal(onSaveStep.mock.callCount(), 1);
    assert.equal(calls.saveStepChanges[0][0].stepEditValue, 'Open the cart');
    assert.equal(calls.saveStepChanges[0][0].isUpdateMode, false);
    assert.equal(
        storeRecording.mock.calls[0].arguments[0][0].clickednodename,
        'Open the cart',
    );
});

test('StepForm (recording): saving the name asks for no validation', async () => {
    const user = setup();
    const { storeRecording } = renderForm({
        mode: 'recording',
        onValidate: undefined,
        config: makeConfig({ enableEditClickedName: true }),
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => assert.equal(storeRecording.mock.callCount(), 1));
    assert.equal(validations(), 0);
});

// ── skip and personal data: the label asks for a validation, the box not ───

for (const [name, key] of [
    ['Skip during play', 'skipDuringPlay'],
    ['Personal information', 'isPersonal'],
] as const) {
    for (const mode of ['editing', 'recording'] as const) {
        test(`StepForm (${mode}): the "${name}" box and label store the value`, async () => {
            const user = setup();
            const { storeRecording } = renderForm({
                mode,
                config: makeConfig({ enableSkipDuringPlay: true }),
            });

            await user.click(screen.getByRole('button', { name }));
            assert.equal(storedMeta(storeRecording)[key], true);
            assert.equal(isTicked(name), true);
            assert.equal(validations(), 0, 'the box asks for no validation');

            await user.click(screen.getByText(name));
            assert.equal(isTicked(name), false);
            assert.equal(storeRecording.mock.callCount(), 2);
            assert.equal(validations(), mode === 'editing' ? 1 : 0);
        });
    }
}

// ── the AI inputs ──────────────────────────────────────────────────────────

for (const button of ['Save input label', 'Save input description']) {
    test(`StepForm (editing): "${button}" asks for a validation`, async () => {
        const user = setup();
        const { storeRecording } = renderForm({
            config: makeConfig({ enableAISearch: true }),
        });

        await user.click(screen.getByRole('button', { name: button }));

        assert.equal(storeRecording.mock.callCount(), 1);
        assert.equal(validations(), 1);
    });
}

// ── name checks that answer late ───────────────────────────────────────────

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

/** A recorded step as the SDK holds it before the Server gave it an id. */
const unsavedStep = (label: string) => {
    const step = makeNode({ id: 0, label });
    delete step.id;
    step.objectdata = JSON.stringify({
        meta: { displayText: label },
        node: { outerHTML: `<button>${label}</button>` },
    });
    return step;
};

/**
 * The names of the last stored steps. The name save writes `displayText`; the step save goes through
 * `saveStepChanges`, whose double writes `clickednodename`.
 */
const storedNames = (storeRecording: Handler, button = 'Save') => {
    const steps: unknown = storeRecording.mock.calls.at(-1)?.arguments.at(0);
    assert.ok(Array.isArray(steps), 'the steps were stored');
    return steps.map((step) =>
        button === 'Save'
            ? JSON.parse(step.objectdata).meta.displayText
            : step.clickednodename,
    );
};

/** A form with an open name field that holds "Basket". */
async function typeNewName(user: ReturnType<typeof setup>) {
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.clear(screen.getByLabelText('Step name'));
    await user.type(screen.getByLabelText('Step name'), 'Basket');
}

const recordingProps = (recordData: unknown[]) => ({
    mode: 'recording' as const,
    onValidate: undefined,
    recordData: recordData as FormProps['recordData'],
    config: makeConfig({ enableEditClickedName: true }),
});

for (const [kind, first, second] of [
    ['with ids', firstStep(), secondStep()],
    ['without ids', unsavedStep('Open the cart'), unsavedStep('Pay')],
] as const) {
    for (const button of ['Save', 'Save step']) {
        test(`StepForm (recording, steps ${kind}): "${button}" keeps a step recorded during the name check`, async () => {
            const user = setup();
            const { update, storeRecording } = renderForm(
                recordingProps([first]),
            );
            await typeNewName(user);
            const answer = holdNameCheck();
            await user.click(screen.getByRole('button', { name: button }));

            update({
                recordData: [first, second],
                stepIndex: 1,
                stepNumber: 2,
            });
            await answer('Basket');

            await waitFor(() =>
                assert.equal(storeRecording.mock.callCount(), 1),
            );
            assert.deepEqual(storedNames(storeRecording, button), [
                'Basket',
                'Pay',
            ]);
        });
    }
}

for (const [what, steps, expected] of [
    ['finds the step at its new place', [secondStep(), firstStep()], 1],
    ['writes nothing when the step is gone', [secondStep()], 0],
] as const) {
    test(`StepForm (recording): a late name check ${what}`, async () => {
        const user = setup();
        const { update, storeRecording } = renderForm(
            recordingProps([firstStep()]),
        );
        await typeNewName(user);
        const answer = holdNameCheck();
        await user.click(screen.getByRole('button', { name: 'Save' }));

        update({ recordData: [...steps] });
        await answer('Basket');

        assert.equal(storeRecording.mock.callCount(), expected);
        if (expected)
            assert.deepEqual(storedNames(storeRecording), ['Pay', 'Basket']);
    });
}

test('StepForm (editing): a late name check of another step leaves the shown one alone', async () => {
    const user = setup();
    const recordData = [firstStep(), secondStep()];
    const { update, storeRecording } = renderForm({ recordData });
    await typeNewName(user);
    const answer = holdNameCheck();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    update({ stepIndex: 1, stepNumber: 2 });
    await answer('Basket');

    assert.deepEqual(storedNames(storeRecording), ['Basket', 'Pay']);
    assert.ok(screen.getByDisplayValue('Pay'), 'the name field stays open');
    assert.equal(validations(), 0);
});

test('StepForm (editing): Validate reports nothing for a step that is no longer shown', async () => {
    const user = setup();
    const { update, onValidate } = renderForm({
        recordData: [firstStep(), secondStep()],
        validationRequired: true,
    });
    const answer = holdNameCheck();
    await user.click(screen.getByRole('button', { name: 'Validate' }));

    update({ stepIndex: 1, stepNumber: 2 });
    await answer('Open the cart');

    assert.equal(onValidate.mock.callCount(), 0);
});

test('StepForm (editing): in React StrictMode Validate reports after the name check', async () => {
    const user = setup();
    const onValidate = mock.fn();
    render(
        h(
            React.StrictMode,
            null,
            h(StepForm, {
                mode: 'editing',
                stepNumber: 1,
                recordData: [firstStep()],
                validationRequired: true,
                onCancel: () => {},
                onValidate,
            }),
        ),
    );

    await user.click(screen.getByRole('button', { name: 'Validate' }));

    await waitFor(() => assert.equal(onValidate.mock.callCount(), 1));
});

for (const [label, key] of [
    ['AI Input', 'inputType'],
    ['AI input description', 'inputTypeDescription'],
] as const) {
    test(`StepForm (editing): a cleared "${label}" is empty in the draft`, async () => {
        const user = setup();
        renderForm({
            recordData: [firstStep({ [key]: 'First Name' })],
            config: makeConfig({ enableAISearch: true }),
        });

        await user.clear(screen.getByLabelText(label));

        assert.equal(lastDraftMeta()[key], '');
    });
}
