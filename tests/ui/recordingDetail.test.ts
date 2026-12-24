// UI behaviour tests of the recording detail: open, play, pause, replay, completed, vote, delete,
// share and back. Real components; jsdom + user-event; the SDK mocked at its boundary
// (tests/helpers/sdkBoundary.ts, tests/helpers/coreSdkMock.ts).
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

const { render, cleanup, screen, act, fireEvent, waitFor } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingDetail } =
    await import('../../src/features/playback/RecordingDetail.tsx');

const { CONFIG, StorageUtil } = sdk;
const { calls, impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

type Props = Record<string, any>;
function renderDetail(props: Props = {}) {
    const handlers = {
        onBack: mock.fn(),
        cancelHandler: mock.fn(),
        refetchSearch: mock.fn(),
        showLoader: mock.fn(),
        playHandler: undefined as any,
    };
    const data = props.data ?? makeRecording();
    const view = render(
        h(RecordingDetail, {
            title: 'Fallback title',
            config: makeConfig(),
            ...handlers,
            ...props,
            data,
        }),
    );
    return { ...view, ...handlers, data };
}

/** As the list opens a recording: it is stored as the selected one. */
function renderStored(props: Props = {}) {
    const data = props.data ?? makeRecording();
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
    return renderDetail({ ...props, data });
}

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

const storedPlayFlag = () =>
    StorageUtil.getFromStore(CONFIG.RECORDING_IS_PLAYING, true);
const storedRecording = () =>
    StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);
const ownerReady = () => screen.findByRole('button', { name: 'Delete' });

test('open: shows the name, the steps and the player; the owner sees edit and delete', async () => {
    renderDetail();
    await ownerReady();

    assert.ok(screen.getByRole('heading', { name: 'Checkout flow' }));
    assert.ok(screen.getByRole('heading', { name: 'Steps' }));
    for (const title of ['Open the cart', 'Enter the address', 'Pay']) {
        assert.ok(screen.getByText(title), `step ${title}`);
    }
    assert.ok(screen.getByRole('button', { name: 'Play' }));
    assert.ok(screen.getByRole('button', { name: 'Edit recording' }));
    assert.ok(screen.getByRole('button', { name: 'Share' }));
    // The user and the vote of the user are read from the SDK on open.
    assert.deepEqual(calls.getVoteRecord?.[0], [{ id: 42 }]);
});

test("open: someone else's recording has no edit and no delete", async () => {
    renderDetail({ data: makeRecording({ owner: 'someone-else' }) });
    await screen.findByRole('button', { name: 'Share' });
    await act(async () => {});

    assertAbsent(screen.queryByRole('button', { name: 'Delete' }));
    assertAbsent(screen.queryByRole('button', { name: 'Edit recording' }));
});

test('open: the name falls back to the title prop when the stored name is not JSON', async () => {
    const data = { ...makeRecording(), name: 'not json' };
    renderDetail({ data });
    assert.ok(await screen.findByRole('heading', { name: 'Fallback title' }));
});

test('play: Play closes the panel, marks the recording as playing and the button becomes Pause', async () => {
    const user = setup();
    renderDetail();
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Play' }));

    assert.deepEqual(panel.types(), ['closePanel', 'ContinuePlay']);
    assert.equal(storedPlayFlag(), 'on');
    assert.ok(screen.getByRole('button', { name: 'Pause' }));
});

test('play: a playHandler prop receives the status instead of the storage', async () => {
    const user = setup();
    const playHandler = mock.fn();
    renderDetail({ playHandler });
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Play' }));

    assert.deepEqual(
        playHandler.mock.calls.map((c) => c.arguments),
        [['on']],
    );
    assert.notEqual(storedPlayFlag(), 'on');
});

test('pause: Pause turns the playing flag off, tells the SDK and the button goes back to Play', async () => {
    const user = setup();
    renderDetail();
    await ownerReady();
    await user.click(screen.getByRole('button', { name: 'Play' }));

    await user.click(screen.getByRole('button', { name: 'Pause' }));

    assert.equal(storedPlayFlag(), 'off');
    const pause = panel.seen.find((e) => e.type === 'PausePlay');
    assert.ok(pause, 'PausePlay was triggered');
    assert.ok(screen.getByRole('button', { name: 'Play' }));
});

test('play state follows the SDK events: PausePlay pauses, ContinuePlay plays', async () => {
    renderDetail();
    await ownerReady();

    await act(async () => {
        document.dispatchEvent(new CustomEvent('ContinuePlay'));
    });
    assert.ok(screen.getByRole('button', { name: 'Pause' }));

    await act(async () => {
        document.dispatchEvent(new CustomEvent('PausePlay'));
    });
    assert.ok(screen.getByRole('button', { name: 'Play' }));
});

test('open while the recording is already playing shows Pause', async () => {
    const data = makeRecording();
    StorageUtil.setToStore('on', CONFIG.RECORDING_IS_PLAYING, true);
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
    renderDetail({ data });
    assert.ok(await screen.findByRole('button', { name: 'Pause' }));
});

test('completed: UDAPlaybackCompleted shows Restart and opens the panel again', async () => {
    renderDetail();
    await ownerReady();

    await act(async () => {
        document.dispatchEvent(new CustomEvent('UDAPlaybackCompleted'));
    });

    assert.ok(screen.getByRole('button', { name: 'Restart' }));
    assert.deepEqual(panel.types(), ['openPanel']);
});

test('completed: with enableHidePanelAfterCompletion the detail goes back without opening the panel', async () => {
    const { onBack, cancelHandler } = renderDetail({
        config: makeConfig({ enableHidePanelAfterCompletion: true }),
    });
    await ownerReady();

    await act(async () => {
        document.dispatchEvent(new CustomEvent('UDAPlaybackCompleted'));
    });

    assert.equal(onBack.mock.callCount(), 1);
    assert.deepEqual(
        cancelHandler.mock.calls.map((c) => c.arguments),
        [[false]],
    );
    assert.equal(panel.types().includes('openPanel'), false);
    assert.equal(storedPlayFlag(), 'off');
});

test('completed: a recording whose steps are all completed opens as completed', async () => {
    const data = makeRecording({
        steps: [
            { id: 1, label: 'One', status: 'completed' },
            { id: 2, label: 'Two', status: 'completed' },
        ],
    });
    renderDetail({ data });
    assert.ok(await screen.findByRole('button', { name: 'Restart' }));
});

test('replay: Restart clears the step statuses, closes the panel and plays again', async () => {
    const user = setup();
    const data = makeRecording({
        steps: [
            { id: 1, label: 'One', status: 'completed' },
            { id: 2, label: 'Two', status: 'completed' },
        ],
    });
    renderDetail({ data });

    await user.click(await screen.findByRole('button', { name: 'Restart' }));

    assert.deepEqual(calls.recordUserClickData.at(-1), ['replay', '', 42]);
    assert.deepEqual(panel.types(), ['closePanel', 'ContinuePlay']);
    assert.equal(storedPlayFlag(), 'on');
    assert.ok(screen.getByRole('button', { name: 'Pause' }));
    const stored = storedRecording();
    assert.deepEqual(
        stored.userclicknodesSet.map((n: any) => n.status),
        [undefined, undefined],
        'no step keeps its completed status',
    );
});

test('play one step: a matched step is marked completed in the stored recording', async () => {
    const user = setup();
    renderStored();
    await ownerReady();

    await user.click(screen.getByText('Enter the address'));

    assert.deepEqual(panel.types(), ['closePanel']);
    const [playItem] = calls.matchNode[0];
    assert.equal(playItem.index, 1);
    assert.equal(playItem.node.id, 2);
    await act(async () => {});
    assert.deepEqual(
        storedRecording().userclicknodesSet.map((n: any) => n.status),
        [undefined, 'completed', undefined],
    );
});

test('play one step: a step that is not found is logged and the panel opens again', async () => {
    const user = setup();
    impl.matchNode = async () => false;
    renderStored();
    await ownerReady();

    await user.click(screen.getByText('Pay'));
    await act(async () => {});

    assert.deepEqual(panel.types(), ['closePanel', 'openPanel']);
    assert.deepEqual(calls.recordUserClickData.at(-1), [
        'playBackError',
        '',
        42,
    ]);
});

test('vote: Like and Dislike go to the SDK with the recording id', async () => {
    const user = setup();
    impl.vote = async (_record: any, type: string) =>
        type === 'up' ? boundary.voteAnswer(5, 1) : boundary.voteAnswer(4, 2);
    renderDetail();
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Like' }));
    assert.deepEqual(calls.vote.at(-1), [{ id: 42 }, 'up']);
    await waitFor(() =>
        assert.deepEqual(calls.recordUserClickData.at(-1), ['upVote', '', 42]),
    );

    await user.click(screen.getByRole('button', { name: 'Dislike' }));
    assert.deepEqual(calls.vote.at(-1), [{ id: 42 }, 'down']);
    await waitFor(() =>
        assert.deepEqual(calls.recordUserClickData.at(-1), [
            'downVote',
            '',
            42,
        ]),
    );
});

test('vote: a failed vote is caught, nothing changes in the UI and the user is told', async () => {
    const user = setup();
    impl.vote = async () => {
        throw new Error('vote failed');
    };
    const { Toaster } = await import('sonner');
    const data = makeRecording();
    render(
        h(
            React.Fragment,
            null,
            h(Toaster),
            h(RecordingDetail, {
                data,
                title: 'Fallback title',
                config: makeConfig(),
                onBack: mock.fn(),
            }),
        ),
    );
    await ownerReady();
    await act(async () => {});
    const fillOf = (name: string) =>
        screen
            .getByRole('button', { name })
            .querySelector('path')
            ?.getAttribute('fill');

    await user.click(screen.getByRole('button', { name: 'Like' }));
    await act(async () => {});

    assert.equal(calls.vote.length, 1);
    assert.equal(fillOf('Like'), 'none', 'the vote is not shown as given');
    assert.equal(fillOf('Dislike'), 'none');
    assert.equal(
        (calls.recordUserClickData ?? []).some((c: any[]) => c[0] === 'upVote'),
        false,
        'no vote is recorded for analytics',
    );
    assert.ok(
        await screen.findByText(
            'Failed to record your vote. Please try again.',
        ),
    );
});

test('hidden: hiding the detail on the same instance removes its listeners and shows it fresh again', async () => {
    // The early returns sit above the hooks of the body. With them in the same component, a hide
    // renders no hooks at all: React does not warn, but it drops the effects without running their
    // cleanups, so the old listeners stay on `document` and a completed playback still reacts.
    const errors: string[] = [];
    const originalError = console.error;
    console.error = (...args: any[]) => {
        errors.push(args.map(String).join(' '));
    };
    try {
        const data = makeRecording();
        const props = {
            title: 'Fallback title',
            config: makeConfig(),
            onBack: mock.fn(),
        };
        const view = render(h(RecordingDetail, { ...props, data }));
        await ownerReady();

        view.rerender(h(RecordingDetail, { ...props, data, visible: false }));
        assert.equal(view.container.innerHTML, '');
        await act(async () => {
            document.dispatchEvent(new CustomEvent('UDAPlaybackCompleted'));
        });
        assert.deepEqual(
            panel.types(),
            [],
            "a hidden detail does not react to the SDK's events",
        );

        view.rerender(h(RecordingDetail, { ...props, data, visible: true }));
        assert.ok(
            await screen.findByRole('heading', { name: 'Checkout flow' }),
        );
        assert.ok(
            screen.getByRole('button', { name: 'Play' }),
            'the shown detail starts fresh',
        );
    } finally {
        console.error = originalError;
    }
    assert.deepEqual(
        errors.filter((e) => /hook|Rendered (more|fewer)/i.test(e)),
        [],
        'no hook-order error',
    );
});

test('another recording in the same place starts fresh: no vote or other state of the previous one stays', async () => {
    const user = setup();
    impl.vote = async () => boundary.voteAnswer(5, 1);
    const first = makeRecording();
    const second = makeRecording({ id: 43, names: ['Other flow'] });
    const props = {
        title: 'Fallback title',
        config: makeConfig(),
        onBack: mock.fn(),
    };
    const view = render(h(RecordingDetail, { ...props, data: first }));
    await ownerReady();
    await act(async () => {});
    const fillOf = (name: string) =>
        screen
            .getByRole('button', { name })
            .querySelector('path')
            ?.getAttribute('fill');
    await user.click(screen.getByRole('button', { name: 'Like' }));
    await waitFor(() =>
        assert.equal(
            fillOf('Like'),
            'hsl(var(--widget-icon-active))',
            'the vote on the first recording is shown',
        ),
    );

    view.rerender(h(RecordingDetail, { ...props, data: second }));
    await act(async () => {});

    assert.ok(
        screen.getByRole('heading', { name: 'Other flow' }),
        'the second recording is shown',
    );
    assert.equal(
        fillOf('Like'),
        'none',
        'the vote of the first recording does not carry over',
    );
    assert.deepEqual(
        calls.getVoteRecord.at(-1),
        [{ id: 43 }],
        'the vote of the second recording is read',
    );
});

test('playback listeners read the latest config: a config change after the first render is used', async () => {
    const data = makeRecording();
    const onBack = mock.fn();
    const cancelHandler = mock.fn();
    const props = { title: 'Fallback title', onBack, cancelHandler, data };
    const view = render(
        h(RecordingDetail, {
            ...props,
            config: makeConfig({ enableHidePanelAfterCompletion: false }),
        }),
    );
    await ownerReady();

    view.rerender(
        h(RecordingDetail, {
            ...props,
            config: makeConfig({ enableHidePanelAfterCompletion: true }),
        }),
    );
    await act(async () => {
        document.dispatchEvent(new CustomEvent('UDAPlaybackCompleted'));
    });

    assert.equal(
        onBack.mock.callCount(),
        1,
        'the detail went back, as the new config says',
    );
    assert.equal(
        panel.types().includes('openPanel'),
        false,
        'the panel is not opened again',
    );
});

test('playback listeners call the latest backNav: the BackToSearchResults event reaches the new onBack, not the first', async () => {
    const data = makeRecording();
    const firstOnBack = mock.fn();
    const latestOnBack = mock.fn();
    const props = { title: 'Fallback title', config: makeConfig(), data };
    const view = render(h(RecordingDetail, { ...props, onBack: firstOnBack }));
    await ownerReady();

    view.rerender(h(RecordingDetail, { ...props, onBack: latestOnBack }));
    await act(async () => {
        document.dispatchEvent(new CustomEvent('BackToSearchResults'));
    });

    assert.equal(latestOnBack.mock.callCount(), 1, 'the new onBack is called');
    assert.equal(
        firstOnBack.mock.callCount(),
        0,
        'the first onBack, held by an old closure, is not called',
    );
});

test('vote: the button of the stored vote is filled and a new vote moves the fill', async () => {
    const user = setup();
    impl.getVoteRecord = async () => ({ upvote: 1, downvote: 0 });
    renderDetail();
    await ownerReady();
    const fillOf = (name: string) =>
        screen
            .getByRole('button', { name })
            .querySelector('path')
            ?.getAttribute('fill');
    const FILLED = 'hsl(var(--widget-icon-active))';
    // The vote is set after the user and the stored vote are read from the SDK, and after each click
    // after the vote call: React renders that outside the click, so wait for the fill.
    const expectFill = (like: string, dislike: string) =>
        waitFor(() => {
            assert.equal(fillOf('Like'), like, 'fill of Like');
            assert.equal(fillOf('Dislike'), dislike, 'fill of Dislike');
        });

    await expectFill(FILLED, 'none');

    await user.click(screen.getByRole('button', { name: 'Dislike' }));
    await expectFill('none', FILLED);

    await user.click(screen.getByRole('button', { name: 'Like' }));
    await expectFill(FILLED, 'none');
});

// The stored vote answers when the test says so.
function deferVoteRecord() {
    const answer: {
        resolve: (record: unknown) => void;
        reject: (error: Error) => void;
    } = { resolve: () => {}, reject: () => {} };
    impl.getVoteRecord = () =>
        new Promise((resolve, reject) => {
            answer.resolve = resolve;
            answer.reject = reject;
        });
    return answer;
}

const voteFill = (name: 'Like' | 'Dislike') =>
    screen
        .getByRole('button', { name })
        .querySelector('path')
        ?.getAttribute('fill');
const VOTE_FILLED = 'hsl(var(--widget-icon-active))';

test('vote: a stored vote that answers after a new vote does not replace it', async () => {
    const user = setup();
    const record = deferVoteRecord();
    renderDetail();
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Like' }));
    await waitFor(() => assert.equal(voteFill('Like'), VOTE_FILLED));
    await act(async () => {
        record.resolve({ upvote: 0, downvote: 1 });
    });

    assert.equal(voteFill('Like'), VOTE_FILLED, 'the new vote stays');
    assert.equal(voteFill('Dislike'), 'none');
});

test('vote: a stored vote that answers after a failed vote is shown', async (t) => {
    t.mock.method(console, 'error', () => {});
    const user = setup();
    const record = deferVoteRecord();
    impl.vote = async () => {
        throw new Error('vote failed');
    };
    renderDetail();
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Dislike' }));
    await act(async () => {
        record.resolve({ upvote: 1, downvote: 0 });
    });

    assert.equal(calls.vote.length, 1);
    assert.equal(voteFill('Like'), VOTE_FILLED, 'the stored vote is shown');
    assert.equal(voteFill('Dislike'), 'none');
});

test('vote: a new vote wins over a stored vote that answers while the vote is sent', async () => {
    const user = setup();
    const record = deferVoteRecord();
    let finishVote: (counts: unknown) => void = () => {};
    impl.vote = () =>
        new Promise((resolve) => {
            finishVote = resolve;
        });
    renderDetail();
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Like' }));
    await act(async () => {
        record.resolve({ upvote: 0, downvote: 1 });
    });
    await act(async () => {
        finishVote(boundary.voteAnswer(5, 1));
    });

    assert.equal(voteFill('Like'), VOTE_FILLED);
    assert.equal(voteFill('Dislike'), 'none');
});

// The counts are not shown; leaving the recording stores it, with the counts it holds.
async function countsAfterAVote(answer: unknown) {
    const user = setup();
    impl.vote = async () => answer;
    renderDetail({
        data: { ...makeRecording(), upVoteCount: 3, downVoteCount: 2 },
    });
    await ownerReady();

    await user.click(screen.getByRole('button', { name: 'Like' }));
    await waitFor(() => assert.equal(voteFill('Like'), VOTE_FILLED));
    await user.click(screen.getByRole('button', { name: 'Go back' }));

    const { upVoteCount, downVoteCount } = storedRecording();
    return { upVoteCount, downVoteCount };
}

test('vote: the new counts are read from the data of the answer', async () => {
    assert.deepEqual(await countsAfterAVote(boundary.voteAnswer(7, 4)), {
        upVoteCount: 7,
        downVoteCount: 4,
    });
});

test('vote: an answer without data keeps the counts and still shows the vote', async () => {
    assert.deepEqual(
        await countsAfterAVote({ status: 200, statusText: 'OK' }),
        { upVoteCount: 3, downVoteCount: 2 },
    );
});

test('vote: a failed read of the stored vote is logged and the completed play status is still shown', async (t) => {
    const logged = t.mock.method(console, 'error', () => {});
    const record = deferVoteRecord();
    const data = makeRecording({
        steps: [
            { id: 1, label: 'One', status: 'completed' },
            { id: 2, label: 'Two', status: 'completed' },
        ],
    });
    renderDetail({ data });
    await ownerReady();
    // Leave the completed status, so that only the check after the read can bring it back.
    await act(async () => {
        document.dispatchEvent(new CustomEvent('PausePlay'));
    });
    assert.ok(screen.getByRole('button', { name: 'Play' }));

    await act(async () => {
        record.reject(new Error('read failed'));
    });

    assert.ok(screen.getByRole('button', { name: 'Restart' }));
    assert.deepEqual(
        logged.mock.calls.map((c) => c.arguments),
        [['Error reading the vote record:', 'read failed']],
    );
});

test('delete: Delete asks first; No keeps the recording, Yes deletes it, refreshes the list and goes back', async () => {
    const user = setup();
    const { onBack, cancelHandler, refetchSearch, showLoader } = renderStored();
    await user.click(await ownerReady());

    assert.ok(screen.getByText('Are you Sure You Want to Delete?'));
    await user.click(screen.getByRole('button', { name: 'No' }));
    assertAbsent(screen.queryByText('Are you Sure You Want to Delete?'));
    assert.equal(calls.deleteRecording, undefined, 'nothing was deleted');

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    // The wait for the search index is a timer: use the fake clock from here on, and fireEvent
    // (user-event waits on a real setTimeout after each action).
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    });

    assert.deepEqual(calls.deleteRecording, [[{ id: 42 }]]);
    assert.deepEqual(calls.recordUserClickData.at(-1), ['delete', '', 42]);
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true]],
    );
    assert.equal(
        onBack.mock.callCount(),
        0,
        'the detail stays until the index interval has passed',
    );

    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });
    assert.equal(onBack.mock.callCount(), 1);
    assert.deepEqual(
        cancelHandler.mock.calls.map((c) => c.arguments),
        [[true]],
    );
    assert.deepEqual(
        refetchSearch.mock.calls.map((c) => c.arguments),
        [['on']],
    );
    assert.deepEqual(
        showLoader.mock.calls.map((c) => c.arguments),
        [[true], [false]],
    );
});

test('share: Share opens the link dialog with the share URL of the recording and copies it', async () => {
    // The clipboard write starts a two-second timer: it runs on the fake clock.
    const written: string[] = [];
    (navigator.clipboard as any).writeText = async (text: string) => {
        written.push(text);
    };
    // The Server's ids are numbers.
    renderDetail({ data: makeRecording({ id: 42 }) });
    await ownerReady();
    mock.timers.enable({ apis: ['setTimeout'] });

    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    });

    const expected = new URL(window.location.href);
    expected.searchParams.set(CONFIG.UDA_URL_Param, '42');
    assert.ok(screen.getByText('Copy the link'));
    assert.ok(screen.getByText(expected.toString()));
    assert.deepEqual(calls.recordUserClickData.at(-1), ['shareLink', '', 42]);

    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    });
    assert.deepEqual(written, [expected.toString()]);
});

test('back: Go back leaves play mode, clears the SDK selection and calls onBack and cancelHandler', async () => {
    const user = setup();
    const { onBack, cancelHandler } = renderDetail();
    await ownerReady();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    panel.seen.length = 0;

    await user.click(screen.getByRole('button', { name: 'Go back' }));

    assert.deepEqual(calls.recordUserClickData.at(-1), [
        'backToSearchResults',
        '',
        42,
    ]);
    assert.deepEqual(panel.types(), ['openPanel']);
    assert.equal(storedPlayFlag(), 'off');
    assert.equal(onBack.mock.callCount(), 1);
    assert.deepEqual(
        cancelHandler.mock.calls.map((c) => c.arguments),
        [[false]],
    );
    const types = core.dispatchedTypes();
    assert.ok(
        types.includes(sdk.setSelectedRecordingDetails(null).type),
        'the SDK selection is cleared',
    );
    assert.ok(
        types.includes(sdk.cancelStepEditing().type),
        'a step edit in progress is cancelled',
    );
});

test('open: the stored playing flag of another recording does not show Pause', async () => {
    StorageUtil.setToStore('on', CONFIG.RECORDING_IS_PLAYING, true);
    StorageUtil.setToStore(
        makeRecording({ id: 7 }),
        CONFIG.SELECTED_RECORDING,
        false,
    );
    renderDetail();
    await ownerReady();
    await act(async () => {});

    assert.ok(screen.getByRole('button', { name: 'Play' }));
});

test('open: all steps completed wins over the stored playing flag, before the stored vote answers', async () => {
    const data = makeRecording({
        steps: [
            { id: 1, label: 'One', status: 'completed' },
            { id: 2, label: 'Two', status: 'completed' },
        ],
    });
    StorageUtil.setToStore('on', CONFIG.RECORDING_IS_PLAYING, true);
    StorageUtil.setToStore(data, CONFIG.SELECTED_RECORDING, false);
    // The status is checked again after this read, so the read never answers here.
    impl.getVoteRecord = () => new Promise(() => {});
    renderDetail({ data });
    await ownerReady();

    assert.ok(screen.getByRole('button', { name: 'Restart' }));
    assertAbsent(screen.queryByRole('button', { name: 'Pause' }));
});

test('pause: a playHandler prop receives off and PausePlay is triggered', async () => {
    const user = setup();
    const playHandler = mock.fn();
    renderDetail({ playHandler });
    await ownerReady();
    await act(async () => {
        document.dispatchEvent(new CustomEvent('ContinuePlay'));
    });

    await user.click(screen.getByRole('button', { name: 'Pause' }));

    assert.deepEqual(
        playHandler.mock.calls.map((c) => c.arguments),
        [['off']],
    );
    assert.deepEqual(panel.types(), ['ContinuePlay', 'PausePlay']);
});

test('replay: the statuses are cleared and the click is recorded before the panel closes, then playback starts', async () => {
    const user = setup();
    const data = makeRecording({
        steps: [{ id: 1, label: 'One', status: 'completed' }],
    });
    const order: string[] = [];
    const playHandler = mock.fn((status: string) => {
        order.push(`play ${status}`);
    });
    renderDetail({ data, playHandler });
    const restart = await screen.findByRole('button', { name: 'Restart' });
    const seenAtClose: unknown[] = [];
    const onClose = () => {
        order.push('closePanel');
        seenAtClose.push(
            storedRecording().userclicknodesSet[0].status,
            calls.recordUserClickData.at(-1)?.[0],
        );
    };
    const onContinue = () => order.push('ContinuePlay');
    document.addEventListener('closePanel', onClose);
    document.addEventListener('ContinuePlay', onContinue);
    try {
        await user.click(restart);
    } finally {
        document.removeEventListener('closePanel', onClose);
        document.removeEventListener('ContinuePlay', onContinue);
    }

    assert.deepEqual(order, ['closePanel', 'play on', 'ContinuePlay']);
    assert.deepEqual(seenAtClose, [undefined, 'replay']);
});

test('play one step: nothing happens while the recording plays', async () => {
    const user = setup();
    renderDetail();
    await ownerReady();
    await user.click(screen.getByRole('button', { name: 'Play' }));
    panel.seen.length = 0;

    await user.click(screen.getByText('Pay'));
    await act(async () => {});

    assert.equal(calls.matchNode, undefined);
    assert.deepEqual(panel.types(), []);
});

// The test's onBack keeps the detail mounted, so the vote buttons show what a status reset left.
test("vote: a status reset clears the user's vote when the recording does not play", async () => {
    const user = setup();
    impl.getVoteRecord = async () => ({ upvote: 1, downvote: 0 });
    renderDetail();
    await ownerReady();
    await waitFor(() => assert.equal(voteFill('Like'), VOTE_FILLED));

    await user.click(screen.getByRole('button', { name: 'Go back' }));

    assert.equal(voteFill('Like'), 'none');
    assert.equal(voteFill('Dislike'), 'none');
});

test("vote: a status reset keeps the user's vote while the recording plays", async () => {
    const user = setup();
    impl.getVoteRecord = async () => ({ upvote: 1, downvote: 0 });
    renderDetail();
    await ownerReady();
    await waitFor(() => assert.equal(voteFill('Like'), VOTE_FILLED));
    await user.click(screen.getByRole('button', { name: 'Play' }));

    await user.click(screen.getByRole('button', { name: 'Go back' }));

    assert.equal(voteFill('Like'), VOTE_FILLED);
});

test("the SDK's selected recording replaces the shown one while it plays: all steps completed shows Restart", async () => {
    const data = makeRecording();
    renderDetail({ data });
    await ownerReady();
    assert.ok(screen.getByRole('button', { name: 'Play' }));

    const played = {
        ...data,
        userclicknodesSet: data.userclicknodesSet.map((n: any) => ({
            ...n,
            status: 'completed',
        })),
    };
    await act(async () => {
        core.setCoreState({ recording: { selectedRecordingDetails: played } });
    });

    assert.ok(screen.getByRole('button', { name: 'Restart' }));
});

// ── answers that come late ─────────────────────────────────────────────────

/** Each look for a step waits for the test: `answers[n](found)` answers the n-th. */
function deferMatches() {
    const answers: Array<(found: boolean) => void> = [];
    impl.matchNode = () =>
        new Promise<boolean>((resolve) => {
            answers.push(resolve);
        });
    return answers;
}
const storedStatuses = () =>
    storedRecording().userclicknodesSet.map(
        (n: { status?: string }) => n.status,
    );

test('play one step: two steps played quickly after each other both stay completed', async () => {
    const user = setup();
    const answers = deferMatches();
    renderStored();
    await ownerReady();

    await user.click(screen.getByText('Open the cart'));
    await user.click(screen.getByText('Pay'));
    await act(async () => {
        answers[0](true);
    });
    await act(async () => {
        answers[1](true);
    });

    assert.deepEqual(storedStatuses(), ['completed', undefined, 'completed']);
});

test('replay: the check after the stored vote does not show Restart while the recording plays again', async () => {
    const user = setup();
    const record = deferVoteRecord();
    renderDetail({
        data: makeRecording({
            steps: [
                { id: 1, label: 'One', status: 'completed' },
                { id: 2, label: 'Two', status: 'completed' },
            ],
        }),
    });
    await ownerReady();
    await user.click(screen.getByRole('button', { name: 'Restart' }));

    await act(async () => {
        record.resolve(null);
    });

    assert.ok(screen.getByRole('button', { name: 'Pause' }));
    assertAbsent(screen.queryByRole('button', { name: 'Restart' }));
});

test('play one step: a step that is not found leaves the panel closed when the player started meanwhile', async () => {
    const user = setup();
    const answers = deferMatches();
    renderStored();
    await ownerReady();
    await user.click(screen.getByText('Pay'));
    await user.click(screen.getByRole('button', { name: 'Play' }));

    await act(async () => {
        answers[0](false);
    });

    assert.deepEqual(panel.types(), [
        'closePanel',
        'closePanel',
        'ContinuePlay',
    ]);
    assert.deepEqual(calls.recordUserClickData.at(-1), [
        'playBackError',
        '',
        42,
    ]);
});

test('play one step: an answer after the recording is closed writes nothing', async () => {
    const user = setup();
    const answers = deferMatches();
    const { unmount } = renderStored();
    await ownerReady();
    await user.click(screen.getByText('Pay'));
    unmount();
    // What the list stores when the recording is closed.
    StorageUtil.setToStore({}, CONFIG.SELECTED_RECORDING, false);

    await act(async () => {
        answers[0](true);
    });

    assert.deepEqual(storedRecording(), {});
});
