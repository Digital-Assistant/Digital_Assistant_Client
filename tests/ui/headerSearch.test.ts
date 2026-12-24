// UI behaviour tests of the search bar in the header: the Enter key, the clear button, the buttons
// that the config turns on, and a browser without speech recognition (the voice search itself is in
// headerVoice.test.ts). Real Header with the real providers; jsdom; the SDK mocked at its boundary.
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

const { render, cleanup, screen } = await import('@testing-library/react');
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
});
afterEach(() => {
    cleanup();
    mock.restoreAll();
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

type HeaderProps = React.ComponentProps<typeof Header>;

function renderHeader(props: HeaderProps = {}) {
    const onSearchChange = mock.fn();
    const element = (extra: HeaderProps) =>
        h(
            AuthProvider,
            null,
            h(
                PanelPositionProvider,
                null,
                h(Header, { onSearchChange, ...props, ...extra }),
            ),
        );
    const view = render(element({}));
    const update = (extra: HeaderProps) => view.rerender(element(extra));
    const searches = () => onSearchChange.mock.calls.map((c) => c.arguments);
    return { update, searches };
}

const searchInput = () =>
    screen.getByPlaceholderText('Search') as HTMLInputElement;
const clearButton = () =>
    screen.queryByRole('button', { name: 'Clear search' });

test('search bar: Enter searches the typed text, typing alone does not', async () => {
    const user = setup();
    const { searches } = renderHeader();

    await user.type(searchInput(), 'pay');
    assert.deepEqual(searches(), []);

    await user.keyboard('{Enter}');
    assert.deepEqual(searches(), [['pay', 'pay']]);
});

test('search bar: the clear button follows the stored keyword, not the typed text', async () => {
    const user = setup();
    const { update, searches } = renderHeader();

    await user.type(searchInput(), 'pay');
    assertAbsent(clearButton());

    update({ searchKeyword: 'bill' });
    assert.equal(searchInput().value, 'bill');
    const button = screen.getByRole('button', { name: 'Clear search' });

    await user.click(button);
    assert.equal(searchInput().value, '');
    assert.deepEqual(searches(), [['', '']]);

    update({ searchKeyword: '' });
    assertAbsent(clearButton());
});

test('search bar: the mic and language buttons show only when the config turns them on', () => {
    const { update } = renderHeader({ config: makeConfig() });
    const mic = () => screen.queryByRole('button', { name: 'Voice search' });
    const translate = () => screen.queryByRole('button', { name: 'Translate' });

    assertAbsent(mic());
    assertAbsent(translate());

    update({ config: makeConfig({ enableSpeechToText: true }) });
    assert.ok(mic());
    assertAbsent(translate());

    update({ config: makeConfig({ enableMultilingual: true }) });
    assertAbsent(mic());
    assert.ok(translate());
});

test('search bar: a header without it shows no search input', () => {
    renderHeader({ showSearchBar: false });
    assertAbsent(screen.queryByPlaceholderText('Search'));
});

test('voice search: without speech recognition in the browser the mic does nothing', async () => {
    const user = setup();
    const { searches } = renderHeader({
        config: makeConfig({ enableSpeechToText: true }),
    });
    const mic = screen.getByRole('button', { name: 'Voice search' });
    const look = mic.innerHTML;

    await user.click(mic);

    assert.equal(mic.innerHTML, look);
    assert.deepEqual(searches(), []);
});
