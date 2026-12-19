// UI behaviour tests of the "Coming soon" controls (src/features/FutureControl.tsx): skip previous,
// skip next and report issue are visible, aria-disabled="true", say "Coming soon", and a click calls nothing.
// Real components; jsdom + user-event; the SDK mocked at its boundary (tests/helpers/sdkBoundary.ts).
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
import { assertAbsent, assertSameElement } from '../helpers/domAssert.ts';
import React from 'react';
import { makeRecording, makeConfig } from '../helpers/uiFixtures.ts';

const { render, cleanup, screen, within } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');
const { RecordingDetail } =
    await import('../../src/components/RecordingDetail.tsx');
const { FutureControl } = await import('../../src/features/FutureControl.tsx');

const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

beforeEach(() => {
    window.localStorage.clear();
    boundary.resetBoundary();
    core.resetCoreSdk();
});
afterEach(() => {
    cleanup();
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

/** The control and its hint: the hint is the description of the control. */
function expectComingSoon(name: string) {
    const control = screen.getByRole('button', { name });
    assert.equal(
        control.getAttribute('aria-disabled'),
        'true',
        `${name}: aria-disabled`,
    );
    assert.ok(control.querySelector('svg'), `${name}: the icon stays in place`);
    const hintId = control.getAttribute('aria-describedby');
    assert.ok(hintId, `${name}: described by its hint`);
    const hint = document.getElementById(hintId);
    assert.equal(hint?.textContent, 'Coming soon', `${name}: hint text`);
    return control;
}

test('recording detail: skip previous, skip next and report are visible, aria-disabled and Coming soon', async () => {
    const user = setup();
    render(
        h(RecordingDetail, {
            data: makeRecording(),
            title: 'Fallback title',
            config: makeConfig(),
            onBack: mock.fn(),
        }),
    );
    await screen.findByRole('button', { name: 'Delete' });

    const controls = ['Skip previous', 'Skip next', 'Report'].map(
        expectComingSoon,
    );
    assert.equal(screen.getAllByText('Coming soon').length, 3);

    for (const control of controls) await user.click(control);
    // Nothing opens: no report dialog, no form.
    assertAbsent(screen.queryByText('Report Recording Issue'));
    assertAbsent(screen.queryByPlaceholderText('Description'));
    // Play still works next to the disabled skip buttons.
    assert.equal(
        screen
            .getByRole('button', { name: 'Play' })
            .getAttribute('aria-disabled'),
        null,
    );
});

test('FutureControl: keeps the icon, is aria-disabled, shows Coming soon and never calls the wrapped handler', async () => {
    const user = setup();
    let called = 0;
    let reachedParent = 0;
    render(
        h(
            'div',
            { onClick: () => reachedParent++ },
            h(FutureControl, {
                id: 'skipStep',
                label: 'Skip next',
                onClick: () => called++,
                children: h('svg', { 'data-testid': 'icon' }),
            }),
        ),
    );

    const control = expectComingSoon('Skip next');
    assert.ok(within(control).getByTestId('icon'));
    await user.click(control);
    await user.dblClick(control);
    control.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    assert.equal(called, 0, 'the wrapped handler is never called');
    assert.equal(
        reachedParent,
        0,
        'a click does not reach the element behind the control',
    );
    assertSameElement(
        document.activeElement,
        control,
        'the control stays focusable, so the hint is reachable',
    );
});
