// UI behaviour tests of the small panel pieces: start recording, saving progress, the player
// controls, steps, feedback (vote and report), the delete and share dialogs.
// jsdom + user-event; the SDK is mocked at its boundary (tests/helpers/sdkBoundary.ts).
import { registerUiLoaders, installJsdomEnv } from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();

import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent } from '../helpers/domAssert.ts';
import React from 'react';

const { render, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { StartRecording } =
    await import('../../src/features/recording/StartRecording.tsx');
const { SavingProgress } =
    await import('../../src/features/recording/SavingProgress.tsx');
const { PlayerControls } =
    await import('../../src/features/playback/PlayerControls.tsx');
const { Step } = await import('../../src/features/playback/Step.tsx');
const { StepsList } = await import('../../src/features/playback/StepsList.tsx');
const { FeedbackButtons } =
    await import('../../src/features/playback/FeedbackButtons.tsx');
const { ReportIssueDialog } =
    await import('../../src/ui/ReportIssueDialog.tsx');
const { DeleteDialog } = await import('../../src/ui/DeleteDialog.tsx');
const { ShareDialog } = await import('../../src/ui/ShareDialog.tsx');

const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

afterEach(() => {
    cleanup();
    mock.timers.reset();
});
after(() => {
    assert.deepEqual(
        env.blockedRequests,
        [],
        'no request may leave the process',
    );
    env.teardown();
});

test('StartRecording: Start and Cancel call their handlers', async () => {
    const user = setup();
    const calls: string[] = [];
    render(
        h(StartRecording, {
            onStart: () => calls.push('start'),
            onCancel: () => calls.push('cancel'),
        }),
    );

    assert.ok(screen.getByText('Click here to start recording'));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    assert.deepEqual(calls, ['start', 'cancel']);
});

test('SavingProgress: the percentage follows the steps and Done appears when the save is complete', async () => {
    mock.timers.enable({ apis: ['setInterval'] });
    const user = setup();
    let completed = 0;
    render(h(SavingProgress, { totalSteps: 4, onComplete: () => completed++ }));

    assert.ok(screen.getByText('0%'));
    assertAbsent(screen.queryByRole('button', { name: 'Done' }));

    await act(async () => {
        mock.timers.tick(1000);
    });
    assert.ok(screen.getByText('25%'));

    await act(async () => {
        mock.timers.tick(2000);
    });
    assert.ok(screen.getByText('75%'));
    assertAbsent(screen.queryByText('Saved Successfully'));

    await act(async () => {
        mock.timers.tick(1000);
    });
    assert.ok(screen.getByText('100%'));
    assert.ok(screen.getByText('Saved Successfully'));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    assert.equal(completed, 1);
});

test('PlayerControls: the main button plays when idle or paused, pauses when playing, restarts when completed', async () => {
    const user = setup();
    const calls: string[] = [];
    const handlers = {
        onPlay: () => calls.push('play'),
        onPause: () => calls.push('pause'),
        onReplay: () => calls.push('replay'),
    };

    const { rerender } = render(
        h(PlayerControls, { status: 'idle', ...handlers }),
    );
    await user.click(screen.getByRole('button', { name: 'Play' }));

    rerender(h(PlayerControls, { status: 'playing', ...handlers }));
    assertAbsent(screen.queryByRole('button', { name: 'Play' }));
    await user.click(screen.getByRole('button', { name: 'Pause' }));

    rerender(h(PlayerControls, { status: 'paused', ...handlers }));
    await user.click(screen.getByRole('button', { name: 'Play' }));

    rerender(h(PlayerControls, { status: 'completed', ...handlers }));
    assertAbsent(screen.queryByRole('button', { name: 'Play' }));
    await user.click(screen.getByRole('button', { name: 'Restart' }));

    assert.deepEqual(calls, ['play', 'pause', 'play', 'replay']);
});

// Changed for the "Coming soon" controls (src/ui/FutureControl.tsx): the skip buttons are not
// built, so a click calls no handler (the old test expected both handlers to be called).
test('PlayerControls: the skip buttons are Coming soon and call no handler', async () => {
    const user = setup();
    const calls: string[] = [];
    render(
        h(PlayerControls, {
            status: 'idle',
            onSkipPrevious: () => calls.push('previous'),
            onSkipNext: () => calls.push('next'),
        }),
    );
    await user.click(screen.getByRole('button', { name: 'Skip previous' }));
    await user.click(screen.getByRole('button', { name: 'Skip next' }));
    assert.deepEqual(calls, []);
});

test('Step: shows title, delay and the failed hint; play on the row, edit only when enabled', async () => {
    const user = setup();
    const calls: string[] = [];
    const { rerender } = render(
        h(Step, {
            title: 'Open the menu',
            delay: 3,
            completed: false,
            onPlay: () => calls.push('play'),
            onEdit: () => calls.push('edit'),
        }),
    );

    assert.ok(screen.getByText('Open the menu'));
    assert.ok(screen.getByText('3 seconds delay'));
    assertAbsent(screen.queryByRole('button', { name: /^Edit / }));
    assertAbsent(screen.queryByText(/Unable to find/));

    await user.click(screen.getByText('Open the menu'));
    assert.deepEqual(calls, ['play']);

    rerender(
        h(Step, {
            title: 'Open the menu',
            completed: false,
            failed: true,
            showEditIcon: true,
            onPlay: () => calls.push('play'),
            onEdit: () => calls.push('edit'),
        }),
    );
    assert.ok(screen.getByText(/Unable to find/));
    // The edit button does not start a play (the click does not reach the row).
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the menu' }),
    );
    assert.deepEqual(calls, ['play', 'edit']);
});

test('StepsList: lists every step under the Steps heading', () => {
    render(
        h(StepsList, {
            steps: [
                { title: 'First', completed: true },
                { title: 'Second', completed: false, delay: 2 },
            ],
        }),
    );
    assert.ok(screen.getByRole('heading', { name: 'Steps' }));
    assert.ok(screen.getByText('First'));
    assert.ok(screen.getByText('Second'));
    assert.ok(screen.getByText('2 seconds delay'));
});

test('FeedbackButtons: like and dislike call their handlers', async () => {
    const user = setup();
    const calls: string[] = [];
    render(
        h(FeedbackButtons, {
            onLike: () => calls.push('like'),
            onDislike: () => calls.push('dislike'),
        }),
    );
    await user.click(screen.getByRole('button', { name: 'Like' }));
    await user.click(screen.getByRole('button', { name: 'Dislike' }));
    assert.deepEqual(calls, ['like', 'dislike']);
});

// Changed for the "Coming soon" controls: no backend receives a report yet, so the Report control opens
// no dialog and reports nothing. The two old tests drove the dialog through the control; the dialog is
// not reachable from the control now, so they are replaced by this test and by the two tests below,
// which render ReportIssueDialog directly (the dialog stays in the tree for later).
test('FeedbackButtons: report is Coming soon, opens no dialog and reports nothing', async () => {
    const user = setup();
    const reports: Array<[string, string]> = [];
    render(
        h(FeedbackButtons, {
            onReport: (type: string, text: string) =>
                reports.push([type, text]),
        }),
    );

    await user.click(screen.getByRole('button', { name: 'Report' }));
    assertAbsent(
        screen.queryByText('Report Recording Issue'),
        'no dialog opens',
    );
    assertAbsent(screen.queryByPlaceholderText('Description'));
    assert.deepEqual(reports, []);
});

test('ReportIssueDialog: submit needs an issue type and a description', async () => {
    const user = setup();
    const reports: Array<[string, string]> = [];
    render(
        h(ReportIssueDialog, {
            onSubmit: (type: string, text: string) =>
                reports.push([type, text]),
            onCancel: () => {},
        }),
    );
    assert.ok(screen.getByText('Report Recording Issue'));

    // Nothing chosen yet: submit does nothing.
    await user.click(screen.getByRole('button', { name: 'submit' }));
    assert.deepEqual(reports, []);

    await user.click(screen.getByRole('button', { name: 'Select Issue Type' }));
    await user.click(screen.getByRole('button', { name: 'Sync Issue' }));
    await user.type(
        screen.getByPlaceholderText('Description'),
        'Steps are out of order',
    );
    await user.click(screen.getByRole('button', { name: 'submit' }));

    assert.deepEqual(reports, [['Sync Issue', 'Steps are out of order']]);
});

test('ReportIssueDialog: Cancel closes without a report', async () => {
    const user = setup();
    let reported = 0;
    let cancelled = 0;
    render(
        h(ReportIssueDialog, {
            onSubmit: () => reported++,
            onCancel: () => cancelled++,
        }),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    assert.equal(cancelled, 1);
    assert.equal(reported, 0);
});

test('DeleteDialog: Yes confirms, No cancels', async () => {
    const user = setup();
    const calls: string[] = [];
    render(
        h(DeleteDialog, {
            onConfirm: () => calls.push('confirm'),
            onCancel: () => calls.push('cancel'),
        }),
    );

    assert.ok(screen.getByText('Delete Recording'));
    assert.ok(screen.getByText('Are you Sure You Want to Delete?'));
    await user.click(screen.getByRole('button', { name: 'No' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    assert.deepEqual(calls, ['cancel', 'confirm']);
});

test('ShareDialog: shows the link, copies it to the clipboard and closes on the backdrop', async () => {
    // The copy starts a two-second timer: it runs on the fake clock, so nothing fires after the test.
    mock.timers.enable({ apis: ['setTimeout'] });
    const written: string[] = [];
    (navigator.clipboard as any).writeText = async (text: string) => {
        written.push(text);
    };
    let closed = 0;
    const url = 'https://app.example.test/?udan=42';
    const { container } = render(
        h(ShareDialog, { url, onClose: () => closed++ }),
    );

    assert.ok(screen.getByText('Copy the link'));
    assert.ok(screen.getByText(url));
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    assert.deepEqual(written, [url]);

    // The backdrop is hidden from assistive technology (the keyboard closes the dialog with Escape).
    await act(async () => {
        fireEvent.click(
            container.querySelector("[aria-hidden='true']") as Element,
        );
    });
    assert.equal(closed, 1);
});

test('ShareDialog: the copied mark goes back after two seconds (fake clock)', async () => {
    // user-event waits on a real setTimeout after each action, so this test clicks with fireEvent.
    mock.timers.enable({ apis: ['setTimeout'] });
    const { container } = render(
        h(ShareDialog, { url: 'https://app.example.test/', onClose: () => {} }),
    );
    const fill = () =>
        container
            .querySelector("button[aria-label='Copy link'] rect")
            ?.getAttribute('fill');

    assert.equal(fill(), '#F3F3F3');
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    assert.equal(fill(), '#22BB33');
    await act(async () => {
        mock.timers.tick(2000);
    });
    assert.equal(fill(), '#F3F3F3');
});
