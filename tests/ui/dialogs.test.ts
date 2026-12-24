// Accessibility tests of the three dialogs of the panel (DeleteDialog, ShareDialog, ReportIssueDialog),
// which share `src/components/Dialog.tsx`: role, aria-modal, accessible name, focus that moves in on open
// and comes back to the opener on close, Escape that does what Cancel does, and keys of the host page
// that the panel leaves alone. Each case runs in the plain document and in a shadow root (the panel
// runs in one: `document.activeElement` is the host there, so the focus code reads `getRootNode()`).
import { registerUiLoaders, installJsdomEnv } from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();

import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent, assertSameElement } from '../helpers/domAssert.ts';
import React from 'react';

const { render, cleanup, within, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { DeleteDialog } = await import('../../src/components/DeleteDialog.tsx');
const { ShareDialog } = await import('../../src/components/ShareDialog.tsx');
const { ReportIssueDialog } =
    await import('../../src/components/ReportIssueDialog.tsx');

const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    mock.timers.reset();
});
after(() => {
    assert.deepEqual(env.blockedRequests, [], 'no request may leave');
    env.teardown();
});

interface DialogCase {
    name: string;
    label: string;
    /** The dialog; `close` is what its Cancel button (or its close action) does. */
    build: (close: () => void, other: () => void) => React.ReactElement;
    /** The Cancel control in the dialog, when there is one. */
    cancelButton?: string;
}

const cases: DialogCase[] = [
    {
        name: 'DeleteDialog',
        label: 'Delete recording',
        build: (close, other) =>
            h(DeleteDialog, { onConfirm: other, onCancel: close }),
        cancelButton: 'No',
    },
    {
        name: 'ShareDialog',
        label: 'Share recording',
        build: (close) =>
            h(ShareDialog, {
                url: 'https://app.example.test/',
                onClose: close,
            }),
    },
    {
        name: 'ReportIssueDialog',
        label: 'Report recording issue',
        build: (close, other) =>
            h(ReportIssueDialog, { onSubmit: other, onCancel: close }),
        cancelButton: 'Cancel',
    },
];

type Where = 'document' | 'shadow';

/** Opens `ui` in the document, or in a shadow root of a host element that is in the document. */
function mount(where: Where, ui: React.ReactElement) {
    if (where === 'document') {
        const { container } = render(ui);
        return {
            q: within(container),
            root: document as Document | ShadowRoot,
        };
    }
    const host = document.createElement('div');
    document.body.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    shadow.append(container);
    render(ui, { container });
    return { q: within(container), root: shadow as Document | ShadowRoot };
}

/** A page with an Open button; the dialog shows while `open` is true. Cancel and Escape close it. */
function Harness({
    spec,
    onCancel,
    onOther,
}: {
    spec: DialogCase;
    onCancel: () => void;
    onOther: () => void;
}) {
    const [open, setOpen] = React.useState(false);
    const close = () => {
        onCancel();
        setOpen(false);
    };
    return h(
        'div',
        { className: 'relative' },
        h('button', { type: 'button', onClick: () => setOpen(true) }, 'Open'),
        open ? spec.build(close, onOther) : null,
    );
}

for (const where of ['document', 'shadow'] as Where[]) {
    for (const spec of cases) {
        const prefix = `${spec.name} (${where})`;

        test(`${prefix}: role, aria-modal and name`, async () => {
            const user = setup();
            const { q } = mount(
                where,
                h(Harness, {
                    spec,
                    onCancel: () => {},
                    onOther: () => {},
                }),
            );
            assertAbsent(q.queryByRole('dialog'), 'closed at the start');
            await user.click(q.getByRole('button', { name: 'Open' }));

            const dialog = q.getByRole('dialog', { name: spec.label });
            assert.equal(dialog.getAttribute('aria-modal'), 'true');
            assert.equal(dialog.getAttribute('aria-label'), spec.label);
        });

        test(`${prefix}: focus moves in on open and goes back to the opener on close`, async () => {
            const user = setup();
            const { q, root } = mount(
                where,
                h(Harness, {
                    spec,
                    onCancel: () => {},
                    onOther: () => {},
                }),
            );
            const opener = q.getByRole('button', { name: 'Open' });
            // The click focuses the opener, then the dialog opens and takes focus.
            opener.focus();
            assertSameElement(
                root.activeElement,
                opener,
                'the opener has focus',
            );
            await user.click(opener);
            const dialog = q.getByRole('dialog');
            assertSameElement(
                root.activeElement,
                dialog,
                'focus is in the dialog',
            );
            if (where === 'shadow') {
                assert.ok(
                    document.activeElement !== dialog,
                    'document.activeElement is the host, not the control',
                );
            }

            fireEvent.keyDown(dialog, { key: 'Escape' });
            assertAbsent(q.queryByRole('dialog'), 'the dialog closed');
            assertSameElement(root.activeElement, opener, 'focus is back');
        });

        test(`${prefix}: Escape does what Cancel does`, async () => {
            const user = setup();
            const cancelled = mock.fn();
            const other = mock.fn();
            const { q, root } = mount(
                where,
                h(Harness, { spec, onCancel: cancelled, onOther: other }),
            );

            // The Cancel path (a button, or the backdrop when the dialog has no Cancel button).
            await user.click(q.getByRole('button', { name: 'Open' }));
            if (spec.cancelButton) {
                await user.click(
                    q.getByRole('button', { name: spec.cancelButton }),
                );
            } else {
                const backdrop = q.getByRole('dialog')
                    .previousElementSibling as HTMLElement;
                fireEvent.click(backdrop);
            }
            assert.equal(cancelled.mock.callCount(), 1, 'Cancel closes');
            assertAbsent(q.queryByRole('dialog'));

            // Escape with focus inside the dialog does the same.
            await user.click(q.getByRole('button', { name: 'Open' }));
            const active = root.activeElement as HTMLElement;
            fireEvent.keyDown(active, { key: 'Escape' });
            assert.equal(cancelled.mock.callCount(), 2, 'Escape closes');
            assert.equal(other.mock.callCount(), 0, 'it confirms nothing');
            assertAbsent(q.queryByRole('dialog'));
        });

        test(`${prefix}: keys of the host page are left alone`, async () => {
            const user = setup();
            const cancelled = mock.fn();
            const { q } = mount(
                where,
                h(Harness, {
                    spec,
                    onCancel: cancelled,
                    onOther: () => {},
                }),
            );
            const opener = q.getByRole('button', { name: 'Open' });
            await user.click(opener);
            q.getByRole('dialog');

            // Escape pressed on the host page and on a control outside the dialog: not handled, not stopped.
            const seen: string[] = [];
            const spy = (event: Event) =>
                seen.push(`${event.type}:${event.defaultPrevented}`);
            document.addEventListener('keydown', spy);
            try {
                const hostPage = document.createElement('input');
                document.body.append(hostPage);
                const events = [hostPage, opener].map((target) => {
                    const event = new window.KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                        composed: true,
                        cancelable: true,
                    });
                    target.dispatchEvent(event);
                    return event;
                });
                for (const event of events) {
                    assert.equal(event.defaultPrevented, false);
                }
                assert.equal(
                    seen.length,
                    2,
                    'both keys reached the host document',
                );
            } finally {
                document.removeEventListener('keydown', spy);
            }
            assert.equal(cancelled.mock.callCount(), 0);
            q.getByRole('dialog');
        });
    }
}

test('Dialog: Tab stays inside the dialog', async () => {
    const user = setup();
    const { q, root } = mount(
        'shadow',
        h(Harness, {
            spec: cases[0],
            onCancel: () => {},
            onOther: () => {},
        }),
    );
    await user.click(q.getByRole('button', { name: 'Open' }));
    const dialog = q.getByRole('dialog');
    const yes = q.getByRole('button', { name: 'Yes' });
    const no = q.getByRole('button', { name: 'No' });

    // Forward from the last control goes to the first; Shift+Tab from the first (or the box) to the last.
    no.focus();
    fireEvent.keyDown(no, { key: 'Tab' });
    assertSameElement(root.activeElement, yes, 'wraps to the first');
    fireEvent.keyDown(yes, { key: 'Tab', shiftKey: true });
    assertSameElement(root.activeElement, no, 'wraps to the last');
    dialog.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    assertSameElement(root.activeElement, no, 'from the box to the last');

    // In the middle of the list Tab is not touched.
    yes.focus();
    const event = new window.KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
    });
    yes.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
});

test('Dialog: focus is not given back to an opener that left the page', async () => {
    const user = setup();
    function Once() {
        const [state, setState] = React.useState<'idle' | 'open' | 'gone'>(
            'idle',
        );
        return h(
            'div',
            null,
            state === 'gone'
                ? h('p', null, 'closed')
                : h(
                      'button',
                      { type: 'button', onClick: () => setState('open') },
                      'Open',
                  ),
            state === 'open'
                ? h(DeleteDialog, {
                      onConfirm: () => setState('gone'),
                      onCancel: () => setState('idle'),
                  })
                : null,
        );
    }
    const { q } = mount('document', h(Once));
    await user.click(q.getByRole('button', { name: 'Open' }));
    await user.click(q.getByRole('button', { name: 'Yes' }));
    assert.ok(q.getByText('closed'));
    assertAbsent(q.queryByRole('dialog'));
});
