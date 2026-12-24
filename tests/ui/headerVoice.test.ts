// UI behaviour tests of the voice search in the header: the mic button, the result, the error and
// the translation of a result in another language. Real Header with the real providers; jsdom; the
// SDK mocked at its boundary; the browser's speech recognition is a fake that the test drives.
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
import { makeConfig } from '../helpers/uiFixtures.ts';

/** The recognisers that the header created, oldest first. */
const recognisers: FakeRecognition[] = [];

class FakeRecognition {
    lang = '';
    continuous = true;
    interimResults = true;
    onstart: (() => void) | null = null;
    onerror: ((event: { error: string }) => void) | null = null;
    onresult: ((event: unknown) => unknown) | null = null;
    calls: string[] = [];

    constructor() {
        recognisers.push(this);
    }
    start() {
        this.calls.push('start');
        this.onstart?.();
    }
    stop() {
        this.calls.push('stop');
    }
    abort() {
        this.calls.push('abort');
    }
    /** What the browser sends for one recognised phrase. */
    hear(transcript: string) {
        return this.onresult?.({
            resultIndex: 0,
            results: [[{ transcript }]],
        });
    }
}

// The header reads the constructor when it loads, so it is set before the import.
window.webkitSpeechRecognition = FakeRecognition;

const { render, cleanup, screen, act, waitFor } =
    await import('@testing-library/react');
const { assertAbsent } = await import('../helpers/domAssert.ts');
const { default: userEvent } = await import('@testing-library/user-event');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

const { AuthProvider } = await import('../../src/contexts/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/contexts/PanelPositionContext.tsx');
const { Header } = await import('../../src/components/Header.tsx');

const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

beforeEach(() => {
    window.localStorage.clear();
    boundary.resetBoundary();
    core.resetCoreSdk();
    recognisers.length = 0;
});
afterEach(() => {
    cleanup();
    mock.restoreAll();
    Reflect.deleteProperty(core.coreSDK, 'getTranslateService');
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

function renderHeader() {
    const onSearchChange = mock.fn();
    const view = render(
        h(
            AuthProvider,
            null,
            h(
                PanelPositionProvider,
                null,
                h(Header, {
                    onSearchChange,
                    config: makeConfig({
                        enableSpeechToText: true,
                        enableMultilingual: true,
                    }),
                }),
            ),
        ),
    );
    const searches = () => onSearchChange.mock.calls.map((c) => c.arguments);
    return { ...view, searches };
}

const current = () => recognisers[recognisers.length - 1];
const micIsActive = () =>
    screen
        .getByRole('button', { name: 'Voice search' })
        .querySelector('div')
        ?.className.includes('bg-[#E57373]') === true;
const searchValue = () =>
    (screen.getByPlaceholderText('Search') as HTMLInputElement).value;

test('voice search: the mic starts and stops the recognition', async () => {
    const user = setup();
    renderHeader();
    assert.deepEqual(
        [current().lang, current().continuous, current().interimResults],
        ['en-US', false, false],
    );

    await user.click(screen.getByRole('button', { name: 'Voice search' }));
    assert.equal(micIsActive(), true);

    await user.click(screen.getByRole('button', { name: 'Voice search' }));
    assert.equal(micIsActive(), false);
    assert.deepEqual(current().calls, ['start', 'stop']);
});

test('voice search: a result is shown and searched once; unmounting aborts', async () => {
    const user = setup();
    const { searches, unmount } = renderHeader();
    await user.click(screen.getByRole('button', { name: 'Voice search' }));

    const recogniser = current();
    await act(async () => {
        await recogniser.hear('pay the bill');
        await recogniser.hear('pay the bill');
    });

    assert.equal(searchValue(), 'pay the bill');
    assert.deepEqual(searches(), [['pay the bill', 'pay the bill']]);
    assert.equal(micIsActive(), false);
    unmount();
    assert.deepEqual(recogniser.calls, ['start', 'stop', 'abort']);
    assert.equal(recogniser.onresult, null);
});

test('voice search: a recognition error turns the mic off', async () => {
    const user = setup();
    const { searches } = renderHeader();
    await user.click(screen.getByRole('button', { name: 'Voice search' }));

    await act(async () => {
        current().onerror?.({ error: 'no-speech' });
    });

    assert.equal(micIsActive(), false);
    assert.deepEqual(current().calls, ['start', 'stop']);
    assert.deepEqual(searches(), []);
});

test('voice search: another language is searched in English, or as heard when translation fails', async () => {
    const logged = mock.method(console, 'error', () => {});
    const user = setup();
    const { searches } = renderHeader();
    // The list closes itself a moment after a choice; wait, so that no timer outlives the test.
    const chooseLanguage = async (name: string) => {
        await user.click(screen.getByRole('button', { name: 'Translate' }));
        await user.click(screen.getByRole('button', { name }));
        await waitFor(() =>
            assertAbsent(screen.queryByText('Select Language')),
        );
    };
    const translateWith = (translateText: () => Promise<string>) => {
        Object.assign(core.coreSDK, {
            getTranslateService: () => ({ translateText }),
        });
    };

    await chooseLanguage('Deutsch');
    assert.equal(current().lang, 'de-DE');
    translateWith(async () => 'pay the bill');
    await act(async () => {
        await current().hear('Rechnung bezahlen');
    });

    // Another choice makes a new recogniser, which takes its own first result.
    await chooseLanguage('Français');
    assert.equal(current().lang, 'fr-FR');
    translateWith(async () => {
        throw new Error('translation down');
    });
    await act(async () => {
        await current().hear('payer la facture');
    });

    assert.deepEqual(searches(), [
        ['Rechnung bezahlen', 'pay the bill'],
        ['payer la facture', 'payer la facture'],
    ]);
    assert.equal(logged.mock.callCount(), 1);
});
