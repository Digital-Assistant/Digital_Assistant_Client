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

function renderHeader(
    props: React.ComponentProps<typeof Header> = {},
    onSearchChange = mock.fn(),
) {
    const element = (handler: typeof onSearchChange) =>
        h(
            AuthProvider,
            null,
            h(
                PanelPositionProvider,
                null,
                h(Header, {
                    onSearchChange: handler,
                    config: makeConfig({
                        enableSpeechToText: true,
                        enableMultilingual: true,
                    }),
                    ...props,
                }),
            ),
        );
    const view = render(element(onSearchChange));
    const searches = () => onSearchChange.mock.calls.map((c) => c.arguments);
    const changeHandler = (handler: typeof onSearchChange) =>
        view.rerender(element(handler));
    return { ...view, searches, changeHandler };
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

test('voice search: a change of language or of the search handler replaces the recogniser', async () => {
    const user = setup();
    const { changeHandler } = renderHeader();
    const first = current();

    await user.click(screen.getByRole('button', { name: 'Translate' }));
    await user.click(screen.getByRole('button', { name: 'Deutsch' }));
    await waitFor(() => assertAbsent(screen.queryByText('Select Language')));

    const second = current();
    assert.equal(recognisers.length, 2);
    assert.deepEqual(first.calls, ['abort']);
    assert.deepEqual(
        [first.onstart, first.onerror, first.onresult],
        [null, null, null],
    );

    const next = mock.fn();
    changeHandler(next);

    assert.equal(recognisers.length, 3);
    assert.deepEqual(second.calls, ['abort']);
    assert.equal(second.onresult, null);
    assert.equal(current().lang, 'de-DE', 'the chosen language stays');
});

test('voice search: English is not translated, and a new start takes a new result', async () => {
    const translate = mock.fn(() => ({ translateText: async () => 'other' }));
    Object.assign(core.coreSDK, { getTranslateService: translate });
    const user = setup();
    const { searches } = renderHeader();

    for (const phrase of ['pay the bill', 'open a ticket']) {
        await user.click(screen.getByRole('button', { name: 'Voice search' }));
        await act(async () => {
            await current().hear(phrase);
        });
    }

    assert.deepEqual(searches(), [
        ['pay the bill', 'pay the bill'],
        ['open a ticket', 'open a ticket'],
    ]);
    assert.equal(translate.mock.callCount(), 0);
});

test('language list: the button and the backdrop close it', async () => {
    const user = setup();
    const { container } = renderHeader();
    const translate = () => screen.getByRole('button', { name: 'Translate' });

    assertAbsent(screen.queryByText('Select Language'));
    await user.click(translate());
    assert.ok(screen.getByText('Select Language'));
    await user.click(translate());
    assertAbsent(screen.queryByText('Select Language'));

    await user.click(translate());
    const backdrop = container.querySelector('div.fixed.inset-0');
    assert.ok(backdrop instanceof window.HTMLElement);
    await user.click(backdrop);
    assertAbsent(screen.queryByText('Select Language'));
});

test('search bar: its state stays when the scroll moves it to the other place', async () => {
    const user = setup();
    const box = document.createElement('div');
    renderHeader({ scrollContainerRef: { current: box } });
    const scrollTo = (scrollTop: number) =>
        act(async () => {
            box.scrollTop = scrollTop;
            box.dispatchEvent(new window.Event('scroll'));
        });
    const input = () => screen.getByPlaceholderText('Search');

    await user.click(screen.getByRole('button', { name: 'Translate' }));
    await user.click(screen.getByRole('button', { name: 'Deutsch' }));
    await waitFor(() => assertAbsent(screen.queryByText('Select Language')));
    await user.type(input(), 'pay');
    await user.click(screen.getByRole('button', { name: 'Voice search' }));
    await user.click(screen.getByRole('button', { name: 'Translate' }));
    const atTop = input();
    const recogniser = current();

    for (const scrollTop of [11, 0]) {
        await scrollTo(scrollTop);
        assert.equal(searchValue(), 'pay');
        assert.equal(micIsActive(), true);
        assert.ok(screen.getByText('Select Language'));
        assert.equal(current() === recogniser, true);
    }
    assert.equal(recogniser.lang, 'de-DE');
    assert.deepEqual(recogniser.calls, ['start']);
    // Each place has its own search bar, so the input is a new element after a swap.
    assert.equal(input() === atTop, false);
});
