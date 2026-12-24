// UI behaviour tests of the name, alias, permission, status and delay form that the recording screen
// and the label editor of an opened recording share, with the points where the two differ.
// jsdom + user-event; the SDK mocked at its boundary.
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
import React from 'react';
import { makeConfig, makeNode, makeRecording } from '../helpers/uiFixtures.ts';

const { render, renderHook, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { Toaster } = await import('sonner');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingScreen } =
    await import('../../src/features/recording/RecordingScreen.tsx');
const { RecordingDetail } =
    await import('../../src/features/playback/RecordingDetail.tsx');
const { useSequenceForm } =
    await import('../../src/features/sequence/useSequenceForm.ts');
const { translate } = await import('../../src/util/translation.ts');

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });
type User = ReturnType<typeof setup>;

beforeEach(() => {
    window.localStorage.clear();
    boundary.resetBoundary();
    core.resetCoreSdk();
});
afterEach(() => {
    cleanup();
    mock.timers.reset();
    Reflect.deleteProperty(window, 'UDAGlobalConfig');
    Reflect.deleteProperty(globalThis, 'UDAGlobalConfig');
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

// ── helpers ────────────────────────────────────────────────────────────────

/** Sets the host's live config. In a browser `window` is the global object; here they are two. */
function setGlobalConfig(enableForAllDomains: boolean) {
    const config = { ...sdk.CustomConfig, enableForAllDomains };
    window.UDAGlobalConfig = config;
    globalThis.UDAGlobalConfig = config;
}

const labelInputs = () =>
    screen.getAllByPlaceholderText('Enter Label') as HTMLInputElement[];
const labelValues = () => labelInputs().map((input) => input.value);
const isTicked = (name: string) =>
    (screen.getByRole('checkbox', { name }) as HTMLInputElement).checked;
const clickSave = (user: User) =>
    user.click(screen.getByRole('button', { name: 'save' }));
const inputErrorCount = () =>
    screen.queryAllByText(translate('inputError')).length;

/** Lets the promise chain of the component run to its end (microtasks only). */
const settle = () =>
    act(async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
    });

/** The answer of the SDK's name check for a name that may hold the word "darn". */
const cleanDarn = async (name: string) => ({
    success: true,
    data: {
        hasProfanity: name.includes('darn'),
        cleanedValue: name.replace('darn', '****'),
    },
});
/** The answer of the SDK's name check when the profanity service cannot be reached. */
const checkIsDown = async () => ({
    success: false,
    error: 'The name check is down',
});
const withProfanityCheck = () => makeConfig({ enableProfanity: true });

type ScreenProps = Partial<React.ComponentProps<typeof RecordingScreen>>;

/** The recording screen with two recorded steps, in its naming phase. */
async function openNaming(user: User, props: ScreenProps = {}) {
    StorageUtil.setToStore(
        [
            makeNode({ id: 1, label: 'Open the shop' }),
            makeNode({ id: 2, label: 'Add to cart' }),
        ],
        CONFIG.RECORDING_SEQUENCE,
        false,
    );
    const handlers = {
        onCancel: mock.fn(),
        recordHandler: mock.fn(),
        refetchSearch: mock.fn(),
    };
    const tree = (extra: ScreenProps = {}) =>
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(RecordingScreen, {
                config: makeConfig(),
                ...handlers,
                ...props,
                ...extra,
            }),
        );
    const { rerender, unmount } = render(tree());
    await user.click(screen.getByRole('button', { name: 'Finish Recording' }));
    return {
        ...handlers,
        update: (extra: ScreenProps) => rerender(tree(extra)),
        unmount,
    };
}

/**
 * Saves the recording screen with the wait for the search index on the fake clock (fireEvent,
 * because user-event waits on a real timer).
 */
async function saveOnFakeClock() {
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'save' }));
    });
    await settle();
    assert.ok(calls.finalSaveSequence, 'the save reached the SDK');
}
/** Runs out the wait for the search index. */
async function finishSave() {
    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });
    await settle();
    mock.timers.reset();
}
const recordedPayload = () => calls.finalSaveSequence.at(-1)?.[0];

type DetailProps = Partial<React.ComponentProps<typeof RecordingDetail>>;

/** An opened recording, in its label editor. */
async function openEditor(user: User, props: DetailProps = {}) {
    const showLoader = mock.fn();
    const data = props.data ?? makeRecording();
    // As the list opens a recording: it is stored as the selected one.
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
    render(
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(RecordingDetail, {
                config: makeConfig(),
                showLoader,
                ...props,
                data,
            }),
        ),
    );
    await user.click(
        await screen.findByRole('button', { name: 'Edit recording' }),
    );
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    return { showLoader };
}
const editedPayload = () => calls.updateRecording.at(-1)?.[0];

const forms = [
    ['recording screen', openNaming],
    ['label editor', openEditor],
] as const;

// ── both screens ───────────────────────────────────────────────────────────

for (const [title, open] of forms) {
    test(`${title}: a profane name and alias are replaced when the field loses the focus`, async () => {
        const user = setup();
        impl.validateStepNameWithProfanity = cleanDarn;
        await open(user, { config: withProfanityCheck() });
        await user.click(screen.getByRole('button', { name: 'Add Alias' }));

        await user.clear(labelInputs()[0]);
        await user.type(labelInputs()[0], 'darn route');
        await user.type(labelInputs()[1], 'darn way');
        await user.tab();
        await settle();

        assert.deepEqual(labelValues(), ['**** route', '**** way']);
        // The name and the alias show the warning.
        assert.equal(
            screen.getAllByText(translate('profanityDetected')).length,
            2,
        );
    });

    test(`${title}: an alias that is emptied shows the input error`, async () => {
        const user = setup();
        await open(user);
        await user.click(screen.getByRole('button', { name: 'Add Alias' }));
        await user.type(labelInputs()[1], 'B');
        assert.equal(inputErrorCount(), 0);

        await user.clear(labelInputs()[1]);

        assert.equal(inputErrorCount(), 1);
    });
}

test('typing: a name or alias above 100 characters is an error on the recording screen only', async () => {
    const user = setup();
    const typeLongNames = async () => {
        await user.click(screen.getByRole('button', { name: 'Add Alias' }));
        for (const input of labelInputs()) {
            await user.clear(input);
            await user.paste('a'.repeat(101));
        }
    };

    await openNaming(user);
    await typeLongNames();
    assert.equal(inputErrorCount(), 2);
    cleanup();

    await openEditor(user);
    await typeLongNames();
    assert.equal(inputErrorCount(), 0);
});

// ── the recording screen ───────────────────────────────────────────────────

test('recording screen: enableForAllDomains of the host config adds the flag and the domain', async () => {
    const user = setup();
    setGlobalConfig(true);
    await openNaming(user, { config: makeConfig({ permissions: undefined }) });
    await user.type(labelInputs()[0], 'Buy');

    await saveOnFakeClock();

    assert.deepEqual(recordedPayload().additionalParams, {
        enableForAllDomains: true,
        recordedDomain: 'app.example.test',
    });
    await finishSave();
});

test('recording screen: a permission that is turned off wins over enableForAllDomains of the host config', async () => {
    const user = setup();
    setGlobalConfig(true);
    await openNaming(user);
    await user.type(labelInputs()[0], 'Buy');
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));
    await user.click(
        screen.getByRole('checkbox', { name: 'enableForAllDomains' }),
    );

    await saveOnFakeClock();

    assert.deepEqual(recordedPayload().additionalParams, {
        enableForAllDomains: false,
        recordedDomain: 'app.example.test',
        hidden: true,
    });
    await finishSave();
});

test('recording screen: nothing to send leaves additionalParams out', async () => {
    const user = setup();
    setGlobalConfig(false);
    await openNaming(user, { config: makeConfig({ permissions: undefined }) });
    await user.type(labelInputs()[0], 'Buy');

    await saveOnFakeClock();

    assert.equal('additionalParams' in recordedPayload(), false);
    await finishSave();
});

test('recording screen: the save is refused while the check of a left field runs', async () => {
    const user = setup();
    const check =
        Promise.withResolvers<Awaited<ReturnType<typeof cleanDarn>>>();
    impl.validateStepNameWithProfanity = () => check.promise;
    await openNaming(user, { config: withProfanityCheck() });
    await user.type(labelInputs()[0], 'Buy');
    await user.tab();

    await clickSave(user);

    assert.ok(
        await screen.findByText('Please wait for profanity check to complete'),
    );
    assert.equal(calls.finalSaveSequence, undefined, 'nothing was sent');
    assert.ok(screen.getByText('Save Recording'), 'the form stays');

    check.resolve(await cleanDarn('Buy'));
    await settle();
    await saveOnFakeClock();
    assert.deepEqual(JSON.parse(recordedPayload().name), ['Buy']);
    await finishSave();
});

test('recording screen: a failed name check stops the save and shows its message', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = checkIsDown;
    await openNaming(user, { config: withProfanityCheck() });
    await user.type(labelInputs()[0], 'Buy');
    await user.tab();
    await settle();

    await clickSave(user);

    assert.ok(await screen.findByText('The name check is down'));
    assert.equal(inputErrorCount(), 1);
    assert.equal(calls.finalSaveSequence, undefined, 'nothing was sent');
});

test('recording screen: the permissions start from the config and follow new permissions of it', async () => {
    const user = setup();
    const config = makeConfig();
    const { update } = await openNaming(user, { config });
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));
    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));

    update({ config: { ...config } });
    assert.equal(isTicked('hidden'), false, 'the same permissions: kept');

    update({ config: { ...config, permissions: { hidden: true } } });
    assert.equal(isTicked('hidden'), true, 'new permissions: read again');
});

test('recording screen: Cancel empties the name and the aliases', async () => {
    const user = setup();
    await openNaming(user);
    await user.type(labelInputs()[0], 'Buy');
    await user.click(screen.getByRole('button', { name: 'Add Alias' }));

    // The parent of this test keeps the screen open after a cancel.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assert.deepEqual(labelValues(), ['']);
});

/** The calls at the end of a save, oldest first, with what the storage held at the event. */
function traceEnd(
    handlers: Pick<
        Awaited<ReturnType<typeof openNaming>>,
        'onCancel' | 'recordHandler' | 'refetchSearch'
    >,
) {
    const trace: string[] = [];
    const storage = () =>
        [
            StorageUtil.getFromStore(CONFIG.RECORDING_SWITCH_KEY, true),
            (StorageUtil.getFromStore(CONFIG.RECORDING_SEQUENCE, false) ?? [])
                .length,
        ].join(' ');
    handlers.refetchSearch.mock.mockImplementation(() => {
        trace.push(`refetchSearch, steps ${storage().split(' ')[1]}`);
    });
    handlers.recordHandler.mock.mockImplementation(() => {
        trace.push('recordHandler');
    });
    handlers.onCancel.mock.mockImplementation(() => {
        trace.push('onCancel');
    });
    const listener = () => {
        trace.push(`updateRecordedData, storage ${storage()}`);
    };
    document.addEventListener('updateRecordedData', listener);
    return {
        trace,
        stop: () =>
            document.removeEventListener('updateRecordedData', listener),
    };
}
const endOfSave = [
    'refetchSearch, steps 2',
    'updateRecordedData, storage false 0',
    'recordHandler',
    'onCancel',
];

for (const [title, closePanel] of [
    ['the list, the storage, the event and the parent in this order', false],
    ['the same calls also when the panel closes during the wait', true],
] as const) {
    test(`recording screen: after the wait, a save updates ${title}`, async () => {
        const user = setup();
        const handlers = await openNaming(user);
        const end = traceEnd(handlers);
        await user.type(labelInputs()[0], 'Buy');

        await saveOnFakeClock();
        if (closePanel) handlers.unmount();
        await act(async () => {
            mock.timers.tick(CONFIG.indexInterval - 1);
        });
        await settle();
        assert.deepEqual(end.trace, [], 'nothing before the wait is over');

        await act(async () => {
            mock.timers.tick(1);
        });
        await settle();
        end.stop();
        assert.deepEqual(end.trace, endOfSave);
    });
}

// ── the label editor of an opened recording ────────────────────────────────

test('label editor: a failed profanity check does not stop the save', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = checkIsDown;
    await openEditor(user, { config: withProfanityCheck() });

    await clickSave(user);

    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assert.deepEqual(JSON.parse(editedPayload().name), ['Checkout flow']);
});

test('label editor: a name check that throws shows the save error and sends nothing', async (t) => {
    const user = setup();
    t.mock.method(console, 'error', () => {});
    impl.validateStepNameWithProfanity = async () => {
        throw new Error('no answer');
    };
    await openEditor(user);

    await clickSave(user);

    assert.ok(await screen.findByText(translate('labelsUpdateError')));
    assert.equal(calls.updateRecording, undefined);
});

test('label editor: a profane name is replaced on save and the user is told', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = cleanDarn;
    await openEditor(user, {
        config: withProfanityCheck(),
        data: makeRecording({ names: ['darn flow', 'Buy'] }),
    });

    await clickSave(user);

    assert.ok(
        await screen.findByText(
            'Profanity has been removed from sequence name.',
        ),
    );
    assert.deepEqual(JSON.parse(editedPayload().name), ['**** flow', 'Buy']);
});

test('label editor: the save goes on while the check of a left field runs', async () => {
    const user = setup();
    const check =
        Promise.withResolvers<Awaited<ReturnType<typeof cleanDarn>>>();
    // The first check is the one of the left field; the save runs a check of its own.
    impl.validateStepNameWithProfanity = (name: string) =>
        calls.validateStepNameWithProfanity.length === 1
            ? check.promise
            : cleanDarn(name);
    await openEditor(user, { config: withProfanityCheck() });
    await user.click(labelInputs()[0]);
    await user.tab();

    await clickSave(user);

    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assert.deepEqual(JSON.parse(editedPayload().name), ['Checkout flow']);
    check.resolve(await cleanDarn('Checkout flow'));
    await settle();
});

test('label editor: the stored delay opens the switch with its value and is sent again', async () => {
    const user = setup();
    await openEditor(user, {
        data: makeRecording({ additionalParams: { slowPlaybackTime: 3 } }),
    });
    const delay = screen.getByPlaceholderText(
        translate('delayTimePlaceHolder'),
    ) as HTMLInputElement;
    assert.equal(delay.value, '3');

    await clickSave(user);

    assert.deepEqual(editedPayload().additionalParams, { slowPlaybackTime: 3 });
});

test('label editor: a picked status is kept in the opened recording before the save and after Cancel', async () => {
    const user = setup();
    const { showLoader } = await openEditor(user, {
        config: makeConfig({ enableStatusSelection: true }),
        data: makeRecording({ additionalParams: { hidden: true } }),
    });
    const select = async () =>
        (await screen.findByRole('combobox')) as HTMLSelectElement;

    await user.selectOptions(await select(), '2');

    assert.deepEqual(
        StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false)
            .additionalParams,
        { hidden: true, status: 2 },
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    assert.equal((await select()).value, '2');
    assert.equal(calls.updateRecording, undefined, 'nothing was sent');
});

// No screen shows a status control outside the label editor, so this drives the hook itself.
test('useSequenceForm: with saveAtOnce a picked status is sent first and kept only when that succeeds', async (t) => {
    t.mock.method(console, 'error', () => {});
    const trace: unknown[] = [];
    let isServerDown = false;
    const { result } = renderHook(() =>
        useSequenceForm({
            startParams: undefined,
            typingCheck: 'notEmpty',
            saveCheck: 'emptyOrChangedLong',
            waitForProfanityCheck: false,
            showCleanedName: false,
            addNewRecordingParams: false,
            overwriteStoredDelay: true,
            canSetStatus: true,
            statusTarget: {
                saveAtOnce: true,
                save: async (params) => {
                    trace.push(['save', params]);
                    if (isServerDown) throw new Error('backend down');
                },
                keep: (params) => trace.push(['keep', params]),
                showLoader: (show) => trace.push(['loader', show]),
            },
        }),
    );

    await act(() => result.current.fields.onStatusChange(2));
    assert.deepEqual(trace, [
        ['loader', true],
        ['save', { status: 2 }],
        ['keep', { status: 2 }],
        ['loader', false],
    ]);

    trace.length = 0;
    isServerDown = true;
    await act(() => result.current.fields.onStatusChange(1));
    assert.deepEqual(trace, [
        ['loader', true],
        ['save', { status: 1 }],
        ['loader', false],
    ]);
});

test("label editor: the status list is not asked for on someone else's recording", async () => {
    render(
        h(RecordingDetail, {
            config: makeConfig({ enableStatusSelection: true }),
            data: makeRecording({ owner: 'user-2' }),
        }),
    );
    await settle();

    assert.ok(calls.getUserId, 'the user is known');
    assert.equal(calls.fetchStatuses, undefined);
});

// ── checks that answer late, and a clean start ─────────────────────────────

type CheckAnswer = Awaited<ReturnType<typeof cleanDarn>>;

/** The next name check waits for `resolve`; the ones after it answer at once. */
function holdNextCheck() {
    const held = Promise.withResolvers<CheckAnswer>();
    let isHeld = false;
    impl.validateStepNameWithProfanity = (name: string) => {
        if (isHeld) return cleanDarn(name);
        isHeld = true;
        return held.promise;
    };
    return {
        answer: async (text: string) => {
            held.resolve(await cleanDarn(text));
            await settle();
        },
    };
}

/** Adds aliases with these texts, without leaving the last one. */
async function addAliases(user: User, texts: string[]) {
    for (const text of texts) {
        await user.click(screen.getByRole('button', { name: 'Add Alias' }));
        if (text) await user.type(labelInputs().at(-1) as Element, text);
    }
}

test('recording screen: a second click on Save during the name check does not save twice', async () => {
    const user = setup();
    await openNaming(user);
    await user.type(labelInputs()[0], 'Buy');
    await user.tab();
    await settle();
    const check = holdNextCheck();

    mock.timers.enable({ apis: ['setTimeout'] });
    const save = screen.getByRole('button', { name: 'save' });
    fireEvent.click(save);
    fireEvent.click(save);
    await check.answer('Buy');

    assert.equal(calls.finalSaveSequence.length, 1);
    await finishSave();
});

test('recording screen: Save works again after a save that was stopped', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = checkIsDown;
    await openNaming(user);
    await user.type(labelInputs()[0], 'Buy');
    await clickSave(user);
    await settle();
    assert.equal('finalSaveSequence' in calls, false);
    boundary.resetBoundary();

    await saveOnFakeClock();

    assert.equal(calls.finalSaveSequence.length, 1);
    await finishSave();
});

for (const [title, open] of forms) {
    test(`${title}: a name that the profanity check leaves empty is not saved`, async () => {
        const user = setup();
        impl.validateStepNameWithProfanity = async (name: string) => ({
            success: true,
            data: {
                hasProfanity: name === 'darn',
                cleanedValue: name === 'darn' ? '' : name,
            },
        });
        await open(user, { config: withProfanityCheck() });
        await user.clear(labelInputs()[0]);
        await user.type(labelInputs()[0], 'darn');
        await user.tab();
        await settle();

        await clickSave(user);

        assert.ok(await screen.findByText('Step name cannot be empty'));
        assert.equal(inputErrorCount(), 1);
        assert.equal(calls.finalSaveSequence, undefined);
        assert.equal(calls.updateRecording, undefined);
    });

    test(`${title}: a late check leaves a name that the user changed since`, async () => {
        const user = setup();
        await open(user, { config: withProfanityCheck() });
        const check = holdNextCheck();
        await user.clear(labelInputs()[0]);
        await user.type(labelInputs()[0], 'darn');
        await user.tab();
        await user.type(labelInputs()[0], ' route');

        await check.answer('darn');

        assert.deepEqual(labelValues(), ['darn route']);
    });

    for (const [what, act_, expected] of [
        [
            'changed',
            (user: User) => user.type(labelInputs()[1], ' two'),
            ['darn two', 'Buy'],
        ],
        [
            'removed',
            (user: User) =>
                user.click(
                    screen.getByRole('button', { name: 'Remove alias 1' }),
                ),
            ['Buy'],
        ],
    ] as const) {
        test(`${title}: a late check leaves an alias that was ${what} since`, async () => {
            const user = setup();
            await open(user, { config: withProfanityCheck() });
            await addAliases(user, ['Buy', 'darn']);
            // Put the alias to check first, then the other one.
            await user.click(
                screen.getByRole('button', { name: 'Remove alias 1' }),
            );
            await addAliases(user, ['Buy']);
            await user.click(labelInputs()[1]);
            const check = holdNextCheck();
            await user.tab();
            await act_(user);

            await check.answer('darn');

            assert.deepEqual(labelValues().slice(1), expected);
        });
    }

    test(`${title}: a late check finds its alias after an alias before it is removed, and keeps an added one`, async () => {
        const user = setup();
        await open(user, { config: withProfanityCheck() });
        await addAliases(user, ['Buy', 'darn']);
        const check = holdNextCheck();
        await user.tab();
        await user.click(
            screen.getByRole('button', { name: 'Remove alias 1' }),
        );
        await addAliases(user, ['Pay']);

        await check.answer('darn');

        assert.deepEqual(labelValues().slice(1), ['****', 'Pay']);
    });

    test(`${title}: the error of an alias moves with it when an alias before it is removed`, async () => {
        const user = setup();
        await open(user);
        await addAliases(user, ['Buy', 'Pay', 'Go']);
        await user.clear(labelInputs()[2]);
        const redAliases = () =>
            labelInputs()
                .slice(1)
                .map((input) => input.className.includes('border-red-500'));
        assert.deepEqual(redAliases(), [false, true, false]);

        await user.click(
            screen.getByRole('button', { name: 'Remove alias 1' }),
        );

        assert.deepEqual(redAliases(), [true, false]);
        assert.equal(inputErrorCount(), 1);
    });
}

test('label editor: a late check does not clear the error of a stopped save', async () => {
    const user = setup();
    await openEditor(user, { config: withProfanityCheck() });
    const check = holdNextCheck();
    const longName = 'a'.repeat(101);
    await user.clear(labelInputs()[0]);
    await user.paste(longName);
    await user.tab();
    await clickSave(user);
    await settle();
    assert.equal(inputErrorCount(), 1);

    await check.answer(longName);

    assert.equal(inputErrorCount(), 1);
    assert.equal(calls.updateRecording, undefined);
});

const reopen = async (user: User) => {
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
};

test('label editor: opening again drops the permissions and the delay of a cancelled edit', async () => {
    const user = setup();
    await openEditor(user);
    const toggle = () =>
        user.click(
            screen.getByRole('button', {
                name: translate('enableDelayTimeText'),
            }),
        );
    const delay = () =>
        screen.getByPlaceholderText(
            translate('delayTimePlaceHolder'),
        ) as HTMLInputElement;
    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    await toggle();
    fireEvent.change(delay(), { target: { value: '5' } });

    await reopen(user);

    assert.equal(isTicked('hidden'), false);
    await toggle();
    assert.equal(delay().value, '1');
});

test('label editor: opening again drops the old errors, warnings and save message', async (t) => {
    const user = setup();
    t.mock.method(console, 'error', () => {});
    impl.validateStepNameWithProfanity = cleanDarn;
    impl.updateRecording = async () => {
        throw new Error('backend down');
    };
    await openEditor(user, { config: withProfanityCheck() });
    await addAliases(user, ['Buy']);
    await user.clear(labelInputs()[1]);
    await user.clear(labelInputs()[0]);
    await user.type(labelInputs()[0], 'darn route');
    await user.tab();
    await settle();
    await clickSave(user);
    const failed = 'Some steps failed to save previously. Please retry.';
    assert.ok(await screen.findByText(failed));
    assert.equal(inputErrorCount(), 1);

    await reopen(user);

    assert.equal(screen.queryAllByText(failed).length, 0);
    assert.equal(
        screen.queryAllByText(translate('profanityDetected')).length,
        0,
    );
    await addAliases(user, ['']);
    assert.equal(inputErrorCount(), 0);
});

test('recording screen: a save that succeeds clears the message of the failed one', async (t) => {
    const user = setup();
    t.mock.method(console, 'error', () => {});
    impl.finalSaveSequence = async () => {
        throw new Error('backend down');
    };
    await openNaming(user);
    await user.type(labelInputs()[0], 'Buy');
    await clickSave(user);
    assert.ok(
        await screen.findByText(
            'Some steps failed to save previously. Please retry.',
        ),
    );
    boundary.resetBoundary();

    await saveOnFakeClock();

    assert.equal(
        screen.queryAllByText('Some steps failed to save. Please try again.')
            .length,
        0,
    );
    await finishSave();
});
