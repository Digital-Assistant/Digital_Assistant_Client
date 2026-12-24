// UI behaviour tests of the labels and permissions of a recording: the label editor of an opened
// recording (name, aliases, permissions, slow replay, status, save, failed save), and the two
// stand-alone components LabelEditor and PermissionsPanel.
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
import { assertAbsent } from '../helpers/domAssert.ts';
import React from 'react';
import { makeRecording, makeConfig } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, within } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { Toaster } = await import('sonner');
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingDetail } =
    await import('../../src/features/playback/RecordingDetail.tsx');
const { LabelEditor } =
    await import('../../src/features/sequence/LabelEditor.tsx');
const { PermissionsPanel } =
    await import('../../src/features/sequence/PermissionsPanel.tsx');
const { translate } = await import('../../src/util/translation.ts');

const { CONFIG, StorageUtil } = sdk;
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

const recordingWithAliases = () =>
    makeRecording({
        names: ['Checkout flow', 'Buy', 'Purchase'],
        additionalParams: { hidden: true },
    });

function renderDetail(props: Record<string, any> = {}) {
    const handlers = {
        onBack: mock.fn(),
        refetchSearch: mock.fn(),
        showLoader: mock.fn(),
    };
    const data = props.data ?? recordingWithAliases();
    // As the list opens a recording: it is stored as the selected one.
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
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

/** Opens the label editor: Edit, then the pencil next to the name. */
async function openLabelEditor(user: ReturnType<typeof setup>) {
    await user.click(
        await screen.findByRole('button', { name: 'Edit recording' }),
    );
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    assert.ok(screen.getByText('Save Recording'));
}
const labelInputs = () =>
    screen.getAllByPlaceholderText('Enter Label') as HTMLInputElement[];
const lastPayload = () => calls.updateRecording.at(-1)![0];

// ── the label editor of an opened recording ────────────────────────────────

test('labels: the editor starts with the name, the aliases and the permissions of the recording', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    assert.deepEqual(
        labelInputs().map((i) => i.value),
        ['Checkout flow', 'Buy', 'Purchase'],
    );
    assert.ok(screen.getByText('Recorded Steps'));
    assert.ok(screen.getByText('1. Open the cart'));
    assert.equal(
        (screen.getByRole('checkbox', { name: 'hidden' }) as HTMLInputElement)
            .checked,
        true,
    );
    assert.equal(
        (
            screen.getByRole('checkbox', {
                name: 'enableForAllDomains',
            }) as HTMLInputElement
        ).checked,
        false,
    );
});

test('labels: add an alias, remove an alias and save sends the name list and the permissions', async () => {
    const user = setup();
    const { refetchSearch, showLoader } = renderDetail();
    await openLabelEditor(user);

    await user.click(screen.getByRole('button', { name: 'Add Alias' }));
    assert.equal(labelInputs().length, 4);
    await user.type(labelInputs()[3], 'Gift');

    // The remove button sits next to its alias input.
    const buyRow = labelInputs()[1].parentElement as HTMLElement;
    await user.click(within(buyRow).getByRole('button'));
    assert.deepEqual(
        labelInputs().map((i) => i.value),
        ['Checkout flow', 'Purchase', 'Gift'],
    );

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.deepEqual(lastPayload(), {
        id: 42,
        name: JSON.stringify(['Checkout flow', 'Purchase', 'Gift']),
        additionalParams: { hidden: true },
    });
    assert.ok(
        await screen.findByText(translate('labelsUpdated')),
        'the success message is shown',
    );
    assertAbsent(screen.queryByText('Save Recording'), 'the editor closes');
    assert.ok(screen.getByRole('heading', { name: 'Checkout flow' }));
    assert.deepEqual(
        refetchSearch.mock.calls.map((c) => c.arguments),
        [['on']],
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
    assert.equal(
        JSON.parse(
            StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false).name,
        ).length,
        3,
        'the stored recording has the new names',
    );
});

test('labels: renaming the main label sends it first in the list', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    await user.clear(labelInputs()[0]);
    await user.type(labelInputs()[0], 'Pay for the cart');
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.deepEqual(JSON.parse(lastPayload().name), [
        'Pay for the cart',
        'Buy',
        'Purchase',
    ]);
    assert.ok(await screen.findByRole('heading', { name: 'Pay for the cart' }));
});

test('labels: an empty main label shows the input error', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);
    assertAbsent(screen.queryByText(translate('inputError')));

    await user.clear(labelInputs()[0]);

    assert.ok(screen.getByText(translate('inputError')));
});

test('labels: Cancel leaves the editor and sends nothing', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);
    await user.type(labelInputs()[0], ' changed');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    assertAbsent(screen.queryByText('Save Recording'));
    assert.equal(calls.updateRecording, undefined);
});

test('labels: a failed save shows the error, keeps the editor open and a retry can succeed', async () => {
    const user = setup();
    const { showLoader, refetchSearch } = renderDetail();
    impl.updateRecording = async () => {
        throw new Error('backend down');
    };
    await openLabelEditor(user);

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.ok(
        await screen.findByText(translate('labelsUpdateError')),
        'the error message is shown',
    );
    assert.ok(
        screen.getByText('Some steps failed to save previously. Please retry.'),
    );
    assert.ok(screen.getByText('Save Recording'), 'the editor stays open');
    assert.equal(
        (screen.getByRole('button', { name: 'save' }) as HTMLButtonElement)
            .disabled,
        false,
        'the form is usable again',
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
    assert.equal(refetchSearch.mock.callCount(), 0);

    impl.updateRecording = async (recording: any) => recording;
    await user.click(screen.getByRole('button', { name: 'save' }));
    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assertAbsent(screen.queryByText('Save Recording'));
});

// ── permissions ────────────────────────────────────────────────────────────

test('permissions: unticking a permission that is set saves it as false', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    assert.equal(
        (screen.getByRole('checkbox', { name: 'hidden' }) as HTMLInputElement)
            .checked,
        false,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));

    // The Server merges the parameters and never removes a key, so the key must be sent.
    assert.deepEqual(lastPayload().additionalParams, { hidden: false });
    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assert.deepEqual(
        StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false)
            .additionalParams,
        { hidden: false },
    );
    await openLabelEditor(user);
    assert.equal(
        (screen.getByRole('checkbox', { name: 'hidden' }) as HTMLInputElement)
            .checked,
        false,
        'the permission opens turned off',
    );
});

test('permissions: ticking a permission that is not set turns it on and the save sends it', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    await user.click(
        screen.getByRole('checkbox', { name: 'enableForAllDomains' }),
    );
    assert.equal(
        (
            screen.getByRole('checkbox', {
                name: 'enableForAllDomains',
            }) as HTMLInputElement
        ).checked,
        true,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal(
        Boolean(lastPayload().additionalParams.enableForAllDomains),
        true,
    );
    assert.equal(
        lastPayload().additionalParams.hidden,
        true,
        'the permission that was set stays',
    );
});

test('permissions: a permission switched off and on again is sent on save', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    assert.equal(
        (screen.getByRole('checkbox', { name: 'hidden' }) as HTMLInputElement)
            .checked,
        false,
    );
    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    assert.equal(
        (screen.getByRole('checkbox', { name: 'hidden' }) as HTMLInputElement)
            .checked,
        true,
    );
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal(Boolean(lastPayload().additionalParams.hidden), true);
});

test('permissions: the section can be hidden and shown; it is absent when permissions are off', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);
    assert.ok(screen.getByRole('checkbox', { name: 'hidden' }));

    await user.click(screen.getByRole('button', { name: 'Hide Permissions' }));
    assertAbsent(screen.queryByRole('checkbox', { name: 'hidden' }));
    await user.click(screen.getByRole('button', { name: 'Show Permissions' }));
    assert.ok(screen.getByRole('checkbox', { name: 'hidden' }));
});

test('permissions: no permission section when enablePermissions is off', async () => {
    const user = setup();
    renderDetail({ config: makeConfig({ enablePermissions: false }) });
    await openLabelEditor(user);

    assertAbsent(screen.queryByRole('button', { name: /Permissions$/ }));
    assertAbsent(screen.queryByRole('checkbox', { name: 'hidden' }));
});

test('slow replay: the switch and the delay are saved as slowPlaybackTime', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    await user.click(
        screen.getByRole('button', { name: translate('enableDelayTimeText') }),
    );
    const delay = screen.getByPlaceholderText(
        translate('delayTimePlaceHolder'),
    ) as HTMLInputElement;
    await user.clear(delay);
    await user.type(delay, '5');
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal(lastPayload().additionalParams.slowPlaybackTime, 5);
    assert.equal(lastPayload().additionalParams.hidden, true);
});

const delayedRecording = (slowPlaybackTime: number) =>
    makeRecording({
        names: ['Flow'],
        additionalParams: { slowPlaybackTime },
    });
const slowReplaySwitch = () =>
    screen.getByRole('button', { name: translate('enableDelayTimeText') });
/** The delay input is shown only while the slow replay switch is on. */
const delayInput = () =>
    screen.queryByPlaceholderText(translate('delayTimePlaceHolder'));
const storedParams = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false).additionalParams;

test('slow replay: switching it off on a recording that has a delay saves 0', async () => {
    const user = setup();
    renderDetail({ data: delayedRecording(3) });
    await openLabelEditor(user);

    // The recording has a delay, so the switch starts on; turn it off.
    await user.click(slowReplaySwitch());
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.deepEqual(lastPayload().additionalParams, { slowPlaybackTime: 0 });
    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assert.deepEqual(storedParams(), { slowPlaybackTime: 0 });
    await openLabelEditor(user);
    assertAbsent(delayInput(), 'the switch opens off');
});

test('slow replay: a recording that never had a delay sends no slowPlaybackTime', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);

    // On and off again: the recording still has no delay to switch off.
    await user.click(slowReplaySwitch());
    await user.click(slowReplaySwitch());
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal('slowPlaybackTime' in lastPayload().additionalParams, false);
});

test('slow replay: without the control the stored delay stays', async () => {
    const user = setup();
    renderDetail({
        data: delayedRecording(3),
        config: makeConfig({ enableSlowReplay: false }),
    });
    await openLabelEditor(user);
    assertAbsent(
        screen.queryByRole('button', {
            name: translate('enableDelayTimeText'),
        }),
    );

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.deepEqual(lastPayload().additionalParams, { slowPlaybackTime: 3 });
    assert.ok(await screen.findByText(translate('labelsUpdated')));
    assert.deepEqual(storedParams(), { slowPlaybackTime: 3 });
});

test('slow replay: a stored 0 opens with the switch off, also after a cancelled change', async () => {
    const user = setup();
    renderDetail({ data: delayedRecording(0) });
    await openLabelEditor(user);
    assertAbsent(delayInput());

    await user.click(slowReplaySwitch());
    assert.ok(delayInput());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));

    assertAbsent(delayInput(), 'the switch opens off again');
    await user.click(screen.getByRole('button', { name: 'save' }));
    assert.deepEqual(lastPayload().additionalParams, { slowPlaybackTime: 0 });
});

// ── additionalParams that is not an object ─────────────────────────────────

for (const [kind, additionalParams] of [
    ['a string', '{"hidden":true,"slowPlaybackTime":3}'],
    ['null', null],
] as const) {
    test(`labels: with additionalParams as ${kind}, nothing is ticked and a save sends no index keys`, async () => {
        const user = setup();
        renderDetail({ data: { ...makeRecording(), additionalParams } });
        await openLabelEditor(user);

        assert.equal(
            (
                screen.getByRole('checkbox', {
                    name: 'hidden',
                }) as HTMLInputElement
            ).checked,
            false,
        );
        assertAbsent(delayInput(), 'the slow replay switch is off');
        await user.click(screen.getByRole('button', { name: 'save' }));

        assert.deepEqual(lastPayload().additionalParams, {});
        assert.ok(await screen.findByText(translate('labelsUpdated')));
    });
}

// ── the name check of the label editor ─────────────────────────────────────

/** Puts `value` into the name field in one step; typing a long name key by key is slow. */
async function replaceName(user: ReturnType<typeof setup>, value: string) {
    await user.clear(labelInputs()[0]);
    await user.paste(value);
}

/** The save was stopped: the message, the input error, nothing sent and a usable editor. */
async function assertSaveStopped(
    message: string,
    showLoader: ReturnType<typeof mock.fn>,
) {
    assert.ok(await screen.findByText(message));
    assert.ok(screen.getByText('Validation Error'));
    assert.ok(screen.getByText(translate('inputError')));
    assert.equal(calls.updateRecording, undefined, 'nothing was sent');
    assert.ok(screen.getByText('Save Recording'), 'the editor stays open');
    assert.equal(
        (screen.getByRole('button', { name: 'save' }) as HTMLButtonElement)
            .disabled,
        false,
        'the form is usable',
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
}

for (const [title, value] of [
    ['an empty name', ''],
    ['a name of only spaces', '   '],
]) {
    test(`labels: ${title} stops the save`, async () => {
        const user = setup();
        const { showLoader, refetchSearch } = renderDetail();
        await openLabelEditor(user);
        await user.clear(labelInputs()[0]);
        if (value) await user.type(labelInputs()[0], value);

        await user.click(screen.getByRole('button', { name: 'save' }));

        await assertSaveStopped('Step name is required', showLoader);
        assert.equal(refetchSearch.mock.callCount(), 0);
    });
}

test('labels: a name changed to more than 100 characters stops the save', async () => {
    const user = setup();
    const { showLoader } = renderDetail();
    await openLabelEditor(user);
    // The test double has no length rule, so the message is the fallback.
    await replaceName(user, 'a'.repeat(101));

    await user.click(screen.getByRole('button', { name: 'save' }));

    await assertSaveStopped('Sequence name is invalid.', showLoader);
});

test('labels: a changed name of 100 characters saves', async () => {
    const user = setup();
    renderDetail();
    await openLabelEditor(user);
    await replaceName(user, 'a'.repeat(100));

    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal(JSON.parse(lastPayload().name)[0], 'a'.repeat(100));
});

/** The answer of the SDK's name check for a name above 100 characters. */
const rejectLongNames = async (name: string) =>
    name.length > 100
        ? { success: false, error: 'Step name cannot exceed 100 characters' }
        : {
              success: true,
              data: { hasProfanity: false, cleanedValue: name },
          };

test('labels: a changed long name shows the message of the name check', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = rejectLongNames;
    const { showLoader } = renderDetail();
    await openLabelEditor(user);
    await replaceName(user, 'a'.repeat(101));

    await user.click(screen.getByRole('button', { name: 'save' }));

    await assertSaveStopped(
        'Step name cannot exceed 100 characters',
        showLoader,
    );
});

test('labels: an unchanged name above 100 characters saves, so the permissions stay editable', async () => {
    const user = setup();
    impl.validateStepNameWithProfanity = rejectLongNames;
    // The trailing space is trimmed when the field loses the focus; that is no change by the user.
    const longName = `${'a'.repeat(101)} `;
    renderDetail({ data: makeRecording({ names: [longName] }) });
    await openLabelEditor(user);

    await user.click(labelInputs()[0]);
    await user.tab();
    await user.click(screen.getByRole('checkbox', { name: 'hidden' }));
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.deepEqual(JSON.parse(lastPayload().name), [longName.trim()]);
    assert.equal(lastPayload().additionalParams.hidden, true);
});

test('status: the owner picks a status in the editor and the save sends it', async () => {
    const user = setup();
    renderDetail({ config: makeConfig({ enableStatusSelection: true }) });
    await openLabelEditor(user);

    const select = await screen.findByRole('combobox');
    assert.deepEqual(
        within(select)
            .getAllByRole('option')
            .map((o) => o.textContent),
        ['Draft', 'Published'],
    );
    await user.selectOptions(select, '2');
    await user.click(screen.getByRole('button', { name: 'save' }));

    assert.equal(lastPayload().additionalParams.status, 2);
    assert.equal(
        calls.updateRecording.length,
        1,
        'the status change alone sent nothing before the save',
    );
});

// ── LabelEditor ────────────────────────────────────────────────────────────

test('LabelEditor: add, edit and remove labels, then Save passes the label texts', async () => {
    const user = setup();
    const onSave = mock.fn();
    const onCancel = mock.fn();
    render(
        h(LabelEditor, {
            initialLabels: [
                { label: 'Main', profanity: false },
                { label: 'Second', profanity: false },
            ],
            onSave,
            onCancel,
        }),
    );

    await user.click(
        screen.getByRole('button', { name: new RegExp(translate('addLabel')) }),
    );
    const inputs = () =>
        screen.getAllByPlaceholderText('Enter Label') as HTMLInputElement[];
    assert.equal(inputs().length, 3);
    await user.type(inputs()[2], 'Third');
    await user.clear(inputs()[1]);
    await user.type(inputs()[1], 'Changed');

    // The first label has no remove button; the others do.
    assertAbsent(
        within(inputs()[0].parentElement as HTMLElement).queryByRole('button'),
    );
    await user.click(
        within(inputs()[1].parentElement as HTMLElement).getByRole('button'),
    );
    assert.deepEqual(
        inputs().map((i) => i.value),
        ['Main', 'Third'],
    );

    await user.click(screen.getByRole('button', { name: /Save/ }));
    assert.deepEqual(
        onSave.mock.calls.map((c) => c.arguments),
        [[['Main', 'Third']]],
    );

    await user.click(screen.getByRole('button', { name: /Cancel/ }));
    assert.equal(onCancel.mock.callCount(), 1);
});

test('LabelEditor: a label with profanity shows the warning', () => {
    render(
        h(LabelEditor, {
            initialLabels: [{ label: 'bad', profanity: true }],
            onSave: () => {},
            onCancel: () => {},
        }),
    );
    assert.ok(screen.getByText(translate('profanityDetected')));
});

// ── PermissionsPanel ───────────────────────────────────────────────────────

test('PermissionsPanel: renders nothing unless permissions are enabled', () => {
    const { container } = render(
        h(PermissionsPanel, {
            config: { enablePermissions: false },
            permissionsObj: {},
            onPermissionChange: () => {},
            onTimeChange: () => {},
            isOpen: true,
            onToggle: () => {},
        }),
    );
    assert.equal(container.innerHTML, '');
});

test('PermissionsPanel: toggle, tick a permission and set the slow playback time', async () => {
    const user = setup();
    const onToggle = mock.fn();
    const onPermissionChange = mock.fn();
    const onTimeChange = mock.fn();
    const props = {
        config: {
            enablePermissions: true,
            permissions: { enableForAllDomains: true, hidden: true },
        },
        permissionsObj: { hidden: true, slowPlaybackTime: 2 },
        onPermissionChange,
        onTimeChange,
        onToggle,
    };
    const { rerender } = render(
        h(PermissionsPanel, { ...props, isOpen: false }),
    );

    assertAbsent(
        screen.queryByRole('checkbox'),
        'closed: no permissions shown',
    );
    await user.click(screen.getByRole('button', { name: 'Edit Permissions' }));
    assert.equal(onToggle.mock.callCount(), 1);

    rerender(h(PermissionsPanel, { ...props, isOpen: true }));
    assert.ok(screen.getByRole('button', { name: 'Update Permissions' }));
    assert.equal(
        (
            screen.getByRole('checkbox', {
                name: 'hidden true',
            }) as HTMLInputElement
        ).checked,
        true,
    );
    assert.equal(
        (
            screen.getByRole('checkbox', {
                name: 'enableForAllDomains true',
            }) as HTMLInputElement
        ).checked,
        false,
    );

    await user.click(
        screen.getByRole('checkbox', { name: 'enableForAllDomains true' }),
    );
    assert.deepEqual(
        onPermissionChange.mock.calls.map((c) => c.arguments),
        [['enableForAllDomains', true]],
    );

    const time = screen.getByPlaceholderText('ms') as HTMLInputElement;
    assert.equal(time.value, '2');
    await user.type(time, '5');
    assert.deepEqual(onTimeChange.mock.calls.at(-1)!.arguments, ['25']);
});
