// The selected recording in the real panel shell: Play on a card, a save that answers after the
// recording was left, another tab of the site, a full storage and late answers. Real HomePageUser,
// Layout and providers; jsdom; the SDK mocked at its boundary.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import {
    test,
    after,
    afterEach,
    beforeEach,
    mock,
    type TestContext,
} from 'node:test';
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

// ── another tab of the same site ───────────────────────────────────────────
// The tabs share the page's storage: a test plays the other tab by writing it directly.

const other = () => makeRecording({ id: 43, names: ['Refund flow'] });
const otherTabStores = (value: unknown) =>
    StorageUtil.setToStore(value, CONFIG.SELECTED_RECORDING, false);
const otherTabWrites = {
    'opens another recording': () => otherTabStores(other()),
    'leaves the recording': () => otherTabStores({}),
    'clears the storage': () => window.localStorage.clear(),
};
/** A change of the SDK's store, which makes the panel look at the storage again. */
const sdkStoreChanges = () =>
    act(async () => {
        core.setCoreState({});
    });
const searchBox = () => screen.getByPlaceholderText(/search/i);
/** The opened recording of this name, not its card in the list. */
function assertShown(name: string) {
    assert.ok(screen.getByRole('heading', { name: 'Steps' }));
    assert.ok(screen.getByRole('heading', { name }));
}

for (const [what, write] of Object.entries(otherTabWrites)) {
    test(`the shown recording stays when another tab ${what}`, async () => {
        const user = setup();
        await openRecording(user);
        write();

        await user.type(searchBox(), 'a');
        assertShown('Checkout flow');
        await sdkStoreChanges();
        assertShown('Checkout flow');
    });
}

test('the list stays when another tab opens a recording', async () => {
    const user = setup();
    await openList();
    await screen.findByRole('button', { name: 'View Checkout flow' });
    otherTabStores(other());

    await user.type(searchBox(), 'a');
    await sdkStoreChanges();

    assertAbsent(screen.queryByRole('heading', { name: 'Steps' }));
});

test('a name in edit is kept and saved while another tab has another recording', async () => {
    const user = setup();
    await openRecording(user);
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(screen.getByRole('button', { name: 'Edit labels' }));
    const name = screen.getByLabelText('Recording name') as HTMLInputElement;
    await user.clear(name);
    await user.type(name, 'New name');
    otherTabStores(other());

    await sdkStoreChanges();
    assert.equal(
        (screen.getByLabelText('Recording name') as HTMLInputElement).value,
        'New name',
    );
    await user.click(screen.getByRole('button', { name: 'save' }));
    await screen.findByRole('heading', { name: 'New name' });

    assert.equal(calls.updateRecording.at(-1)?.[0].id, 42);
    assert.deepEqual(storedRecording(), other());
});

test('a step in edit is saved to its own recording while another tab has another one', async () => {
    const user = setup();
    await openRecording(user);
    await user.click(screen.getByRole('button', { name: 'Edit recording' }));
    await user.click(
        screen.getByRole('button', { name: 'Edit Open the cart' }),
    );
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
    otherTabStores(other());
    await sdkStoreChanges();

    await user.click(screen.getByRole('button', { name: 'Save step' }));

    assert.equal(calls.updateRecording?.at(-1)?.[0].id, 42);
    assertShown('Checkout flow');
    assert.deepEqual(storedRecording(), other());
});

test('a panel that is opened again shows the recording that another tab selected', async () => {
    const user = setup();
    await openRecording(user);
    otherTabStores(other());

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(
        await screen.findByRole('button', { name: 'Open UDAN panel' }),
    );

    assert.ok(await screen.findByRole('heading', { name: 'Refund flow' }));
});

// ── a full storage, a late delete and a late deep link ─────────────────────

test('View opens a recording that does not fit into the storage quota', async (t) => {
    const user = setup();
    await openList();
    const view = await screen.findByRole('button', {
        name: 'View Checkout flow',
    });
    const storage = Object.getPrototypeOf(window.localStorage) as Storage;
    const setItem = storage.setItem;
    t.mock.method(
        storage,
        'setItem',
        function (this: Storage, key: string, value: string) {
            if (key === CONFIG.SELECTED_RECORDING) {
                throw new DOMException('full', 'QuotaExceededError');
            }
            setItem.call(this, key, value);
        },
    );

    await user.click(view);
    await sdkStoreChanges();

    assert.ok(await screen.findByRole('heading', { name: 'Steps' }));
    assert.equal(storedRecording(), undefined);
});

test('the end of a delete leaves a recording that was opened meanwhile', async () => {
    const user = setup();
    impl.fetchSearchResults = async () => [makeRecording(), other()];
    await openRecording(user);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    mock.timers.enable({ apis: ['setTimeout'] });
    const click = (name: string) =>
        act(async () => {
            fireEvent.click(screen.getByRole('button', { name }));
        });
    await click('Yes');
    await click('Go back');
    await click('View Refund flow');

    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });

    assertShown('Refund flow');
    assert.equal(storedRecording().id, 43);
});

test('a deleted recording is left, also when another tab selected another one', async () => {
    const user = setup();
    impl.fetchSearchResults = async () => [makeRecording(), other()];
    await openRecording(user);
    otherTabStores(other());
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    mock.timers.enable({ apis: ['setTimeout'] });
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    });

    await act(async () => {
        mock.timers.tick(CONFIG.indexInterval);
    });

    assert.ok(screen.getByRole('button', { name: 'View Refund flow' }));
});

/** Opens the list on a link to recording 42; the Server answers when the result is called. */
async function followDeepLink(t: TestContext) {
    const before = window.location.href;
    const link = new URL(before);
    link.searchParams.set(CONFIG.UDA_URL_Param, '42');
    window.history.replaceState(null, '', link);
    t.after(() => window.history.replaceState(null, '', before));
    const held = Promise.withResolvers<void>();
    impl.fetchRecord = async () => {
        await held.promise;
        return makeRecording();
    };
    impl.fetchSearchResults = async () => [other()];
    await openList();
    await screen.findByRole('button', { name: 'View Refund flow' });
    return () =>
        act(async () => {
            held.resolve();
        });
}

test('a deep link that answers opens its recording', async (t) => {
    const answer = await followDeepLink(t);

    await answer();

    assertShown('Checkout flow');
});

test('a deep link that answers after another recording was opened changes nothing', async (t) => {
    const user = setup();
    const answer = await followDeepLink(t);
    await user.click(screen.getByRole('button', { name: 'View Refund flow' }));

    await answer();

    assertShown('Refund flow');
    assert.equal(storedRecording().id, 43);
});

test('a deep link that answers after the user left a recording selects nothing', async (t) => {
    const user = setup();
    const answer = await followDeepLink(t);
    await user.click(screen.getByRole('button', { name: 'View Refund flow' }));
    await user.click(await screen.findByRole('button', { name: 'Go back' }));

    await answer();

    assert.ok(screen.getByRole('button', { name: 'View Refund flow' }));
    assert.deepEqual(storedRecording(), {});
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
