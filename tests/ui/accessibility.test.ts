// Accessibility tests of the main screens of the panel: every button has an accessible name, and axe
// finds no problem with roles and names. jsdom has no layout, so the rules that need one (colour
// contrast, visibility, size) are not run here; `tests/screenshots/accessibility.spec.ts` runs all rules
// on the built panel in Chromium. `axe-core` comes with `@axe-core/playwright`; `knip.json` lists it in
// `ignoreDependencies` because `package.json` does not.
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
import { makeRecording, makeConfig, makeNode } from '../helpers/uiFixtures.ts';
import { makeJwt } from '../helpers/mockBrowser.ts';

const { render, cleanup, screen, act, fireEvent } =
    await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const axe = (await import('axe-core')).default;
const sdk = await import('@udan/digital-assistant-sdk');
const boundary = await import('../helpers/sdkBoundary.ts');
const core = await import('../helpers/coreSdkMock.ts');

const { AuthProvider } =
    await import('../../src/features/auth/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../../src/app/PanelPositionContext.tsx');
const HomePageUser = (await import('../../src/app/HomePageUser.tsx')).default;
const { RecordingDetail } =
    await import('../../src/features/playback/RecordingDetail.tsx');
const { StepForm } = await import('../../src/features/sequence/StepForm.tsx');
const { FinalSaveScreen } =
    await import('../../src/features/sequence/FinalSaveScreen.tsx');
const { StartRecording } =
    await import('../../src/features/recording/StartRecording.tsx');
const { ReportIssueDialog } =
    await import('../../src/ui/ReportIssueDialog.tsx');
const { LabelEditor } =
    await import('../../src/features/sequence/LabelEditor.tsx');
const { PermissionsPanel } =
    await import('../../src/features/sequence/PermissionsPanel.tsx');
const { Header } = await import('../../src/app/Header.tsx');

const { CONFIG } = sdk;
const { impl } = boundary;
const h = React.createElement;
const setup = () => userEvent.setup({ delay: null });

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
});
afterEach(() => {
    cleanup();
    mock.timers.reset();
    document.body.innerHTML = '';
});
after(() => {
    assert.deepEqual(env.blockedRequests, [], 'no request may leave');
    env.teardown();
});

/**
 * The rules about roles, names and labels. The rules of a whole page (landmarks, one h1) are left out, and
 * so are `duplicate-id` and `duplicate-id-active` (axe deprecated them; they only report the repeated
 * `clipPath` ids of the icons, which do not change a name). `duplicate-id-aria` stays.
 */
const ROLE_AND_NAME_RULES = [
    'aria-allowed-attr',
    'aria-allowed-role',
    'aria-dialog-name',
    'aria-hidden-body',
    'aria-hidden-focus',
    'aria-input-field-name',
    'aria-prohibited-attr',
    'aria-required-attr',
    'aria-required-children',
    'aria-required-parent',
    'aria-roles',
    'aria-valid-attr',
    'aria-valid-attr-value',
    'button-name',
    'duplicate-id-aria',
    'form-field-multiple-labels',
    'image-alt',
    'input-button-name',
    'label',
    'link-name',
    'list',
    'listitem',
    'nested-interactive',
    'role-img-alt',
    'select-name',
    'svg-img-alt',
    'tabindex',
];

/** Runs axe on the rendered screen and fails with the rule, the help text and the HTML of each element. */
async function assertNoAxeViolations(screenName: string): Promise<void> {
    const result = await axe.run(document.body, {
        runOnly: { type: 'rule', values: ROLE_AND_NAME_RULES },
    });
    const lines = result.violations.flatMap((violation) =>
        violation.nodes.map(
            (node) =>
                `${violation.id}: ${violation.help} - ${node.html.slice(0, 160)}`,
        ),
    );
    assert.deepEqual(lines, [], `axe findings on ${screenName}`);
}

/** The name of a button the way a screen reader gets it from these components (label, text or title). */
function nameOf(element: Element): string {
    const labelledBy = element.getAttribute('aria-labelledby');
    const fromIds = labelledBy
        ? labelledBy
              .split(/\s+/)
              .map((id) => document.getElementById(id)?.textContent ?? '')
              .join(' ')
        : '';
    return (
        element.getAttribute('aria-label') ||
        fromIds ||
        (element.textContent ?? '').trim() ||
        element.getAttribute('title') ||
        ''
    ).trim();
}

// ── The screens ────────────────────────────────────────────────────────────

const providers = (child: React.ReactElement) =>
    h(AuthProvider, null, h(PanelPositionProvider, null, child));

function signIn() {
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
}

async function openPanel() {
    await act(async () => {
        fireEvent.click(
            await screen.findByRole('button', { name: 'Open UDAN panel' }),
        );
    });
}

const recordData = () => [
    makeNode({ id: 1, label: 'Open the cart' }),
    makeNode({ id: 2, label: 'Pay' }),
];

/** The header with the voice and language buttons on; `scrolled` shows the search bar of a scrolled list. */
async function showHeader({ scrolled }: { scrolled: boolean }): Promise<void> {
    const scroller = document.createElement('div');
    render(
        providers(
            h(Header, {
                config: makeConfig({
                    enableSpeechToText: true,
                    enableMultilingual: true,
                }),
                scrollContainerRef: { current: scroller },
            }),
        ),
    );
    if (scrolled) {
        // jsdom has no layout: the scroll position is set on the element the header listens to.
        Object.defineProperty(scroller, 'scrollTop', { value: 50 });
        await act(async () => {
            fireEvent.scroll(scroller);
        });
    }
}

/** The step form of a highlight step, the only state with the tool tip field. */
async function showToolTipStep(): Promise<void> {
    render(
        h(StepForm, {
            mode: 'editing',
            stepNumber: 1,
            title: 'Open the cart',
            recordData: recordData(),
            stepIndex: 0,
            config: makeConfig({ enableTooltipAddition: true }),
            onCancel: () => {},
            onValidate: () => {},
        }),
    );
    await setup().selectOptions(
        screen.getByRole('combobox', { name: 'Type' }),
        screen.getByRole('option', { name: 'Highlight' }),
    );
}

const screens: Array<{ name: string; show: () => Promise<void> }> = [
    {
        name: 'sign-in',
        show: async () => {
            render(providers(h(HomePageUser)));
            await openPanel();
            await screen.findByRole('button', { name: 'Sign in with Google' });
        },
    },
    {
        name: 'list of recordings',
        show: async () => {
            signIn();
            impl.fetchSearchResults = async () => [
                makeRecording({ id: '1', names: ['Checkout flow'] }),
                makeRecording({ id: '2', names: ['Reset password'] }),
            ];
            render(providers(h(HomePageUser)));
            await openPanel();
            await screen.findByText('Checkout flow');
        },
    },
    {
        name: 'recording detail',
        show: async () => {
            render(
                h(RecordingDetail, {
                    title: 'Fallback title',
                    config: makeConfig(),
                    data: makeRecording(),
                    onBack: () => {},
                    cancelHandler: () => {},
                    refetchSearch: () => {},
                    showLoader: () => {},
                }),
            );
            await screen.findByRole('button', { name: 'Delete' });
        },
    },
    {
        name: 'recording detail with the delete dialog',
        show: async () => {
            await screens[2].show();
            await setup().click(screen.getByRole('button', { name: 'Delete' }));
            await screen.findByRole('dialog', { name: 'Delete recording' });
        },
    },
    {
        name: 'recording detail with the share dialog',
        show: async () => {
            await screens[2].show();
            await setup().click(screen.getByRole('button', { name: 'Share' }));
            await screen.findByRole('dialog', { name: 'Share recording' });
        },
    },
    {
        name: 'step form (editing, every option on)',
        show: async () => {
            render(
                h(StepForm, {
                    mode: 'editing',
                    stepNumber: 1,
                    title: 'Open the cart',
                    recordData: recordData(),
                    stepIndex: 0,
                    config: makeConfig({
                        enableAISearch: true,
                        enableNodeTypeSelection: true,
                        enableTooltipAddition: true,
                        enableSkipDuringPlay: true,
                        enableSlowReplay: true,
                    }),
                    onCancel: () => {},
                    onValidate: () => {},
                }),
            );
            await screen.findByRole('button', { name: 'Save step' });
        },
    },
    {
        name: 'step form (recording)',
        show: async () => {
            render(
                h(StepForm, {
                    mode: 'recording',
                    stepNumber: 2,
                    title: 'Pay',
                    recordData: recordData(),
                    stepIndex: 1,
                    completedSteps: [{ number: 1, title: 'Open the cart' }],
                    config: makeConfig({
                        enableAISearch: true,
                        enableNodeTypeSelection: true,
                        enableSlowReplay: true,
                        enableEditClickedName: true,
                    }),
                    onCancel: () => {},
                    onFinalSave: () => {},
                }),
            );
            await screen.findByRole('button', { name: 'Finish Recording' });
        },
    },
    {
        name: 'start recording',
        show: async () => {
            render(
                h(StartRecording, { onStart: () => {}, onCancel: () => {} }),
            );
        },
    },
    {
        name: 'naming the recording',
        show: async () => {
            render(
                h(FinalSaveScreen, {
                    name: 'Buy a ticket',
                    setName: () => {},
                    labels: [{ label: 'checkout' }, { label: '' }],
                    setLabels: () => {},
                    inputError: {},
                    inputAlert: {},
                    setInputAt: () => {},
                    validateChange: async () => true,
                    checkMainLabelProfanity: async () => false,
                    onExtraLabelChange: async () => true,
                    checkLabelProfanity: async () => false,
                    addLabel: () => {},
                    removeLabel: () => {},
                    config: makeConfig({
                        enableStatusSelection: true,
                        enableSlowReplay: true,
                    }),
                    advBtnShow: true,
                    setAdvBtnShow: () => {},
                    tmpPermissionsObj: { hidden: true },
                    handlePermissions: () => {},
                    slowPlayback: true,
                    setSlowPlayback: () => {},
                    delayPlaybackTime: 3,
                    validateDelayTime: () => {},
                    onCancel: () => {},
                    onSubmit: () => {},
                    disableForm: false,
                    screenInfoNotAvailable: false,
                    recordData: recordData(),
                    getStepLabel: (item: any) => item.clickednodename,
                    savingError: false,
                    statusOptions: [{ id: 1, name: 'Draft' }],
                    onStatusChange: () => {},
                }),
            );
        },
    },
    {
        name: 'report issue dialog (dormant)',
        show: async () => {
            render(
                h(ReportIssueDialog, {
                    onSubmit: () => {},
                    onCancel: () => {},
                }),
            );
        },
    },
    {
        name: 'label editor (dormant)',
        show: async () => {
            render(
                h(LabelEditor, {
                    initialLabels: [
                        { label: 'one', profanity: false },
                        { label: 'two', profanity: false },
                    ],
                    onSave: () => {},
                    onCancel: () => {},
                }),
            );
        },
    },
    {
        name: 'permissions panel (dormant)',
        show: async () => {
            render(
                h(PermissionsPanel, {
                    config: {
                        enablePermissions: true,
                        permissions: { hidden: true },
                    },
                    permissionsObj: { hidden: true, slowPlaybackTime: 3 },
                    onPermissionChange: () => {},
                    onTimeChange: () => {},
                    isOpen: true,
                    onToggle: () => {},
                }),
            );
        },
    },
    {
        name: 'header with the search bar',
        show: () => showHeader({ scrolled: false }),
    },
    {
        name: 'header with the search bar of a scrolled list',
        show: () => showHeader({ scrolled: true }),
    },
    { name: 'step form (highlight step)', show: showToolTipStep },
];

for (const { name, show } of screens) {
    test(`every button has an accessible name: ${name}`, async () => {
        await show();
        const buttons = Array.from(
            document.body.querySelectorAll('button, [role="button"]'),
        );
        assert.ok(buttons.length > 0, 'the screen has buttons');
        const unnamed = buttons
            .filter((button) => nameOf(button) === '')
            .map((button) => button.outerHTML.slice(0, 160));
        assert.deepEqual(unnamed, [], 'buttons without a name');
    });

    test(`every form field has a label: ${name}`, async () => {
        await show();
        const fields = Array.from(
            document.body.querySelectorAll('input, select, textarea'),
        ).filter((field) => field.getAttribute('type') !== 'hidden');
        const unlabelled = fields
            .filter((field) => {
                const id = field.getAttribute('id');
                const forLabel = id
                    ? document.body.querySelector(`label[for="${id}"]`)
                    : null;
                const wrapped = field.closest('label');
                return !(
                    field.getAttribute('aria-label') ||
                    field.getAttribute('aria-labelledby') ||
                    forLabel ||
                    wrapped
                );
            })
            .map((field) => field.outerHTML.slice(0, 160));
        assert.deepEqual(unlabelled, [], 'form fields without a label');
    });

    test(`axe finds no problem with roles and names: ${name}`, async () => {
        await show();
        await assertNoAxeViolations(name);
    });
}

for (const scrolled of [false, true]) {
    const bar = scrolled
        ? 'the search bar of a scrolled list'
        : 'the search bar';
    test(`the voice and language buttons have names: ${bar}`, async () => {
        await showHeader({ scrolled });
        screen.getByRole('button', { name: 'Voice search' });
        screen.getByRole('button', { name: 'Translate' });
    });
}

test('the save button of the tool tip has a name', async () => {
    await showToolTipStep();
    screen.getByRole('button', { name: 'Save tool tip' });
});
