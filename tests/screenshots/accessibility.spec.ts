// Accessibility specs of the built panel: axe-core (through @axe-core/playwright) runs on the main screens
// in Chromium, with every rule that axe enables by default except HOST_PAGE_RULES, colour contrast included
// (the jsdom tests of tests/ui/accessibility.test.ts cannot run it: they have no layout). The panel is in a
// shadow root; axe walks into an open shadow root, so `include('#udan-react-root')` covers the whole panel.
//
// A finding that is known and stays is listed with the reason: a colour pair in KNOWN_CONTRAST with its
// ratio, a name in KNOWN_NAMES. The spec fails for any other finding, and for a known colour pair that gets
// worse than its recorded ratio.
// A colour is never changed to pass this check: the findings are listed for the owner of the design.
//
// The keyboard checks of the dialogs run here too, on the real panel: Escape closes, focus goes back.
//
// Run it like the screenshot specs: `npm run test:screenshots` (the config matches every *.spec.ts).
import { test as base, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { App, startApp, type AppOptions } from './helpers/app';

const test = base.extend<{ launch: (options?: AppOptions) => Promise<App> }>({
    launch: async ({}, use) => {
        const apps: App[] = [];
        // eslint-disable-next-line react-hooks/rules-of-hooks -- `use` is the Playwright fixture callback, not a React hook
        await use(async (options) => {
            const app = await startApp(options);
            apps.push(app);
            return app;
        });
        for (const app of apps) await app.close();
    },
});

/** One colour pair of text that does not reach the ratio of WCAG 2 AA (4.5, or 3 for large text) and stays. */
interface KnownContrast {
    /** The text colour and the background colour, as axe reports them (lower case hex). */
    fg: string;
    bg: string;
    /** The ratio of the pair (computed from the colours of the markup and of src/styles/globals.css). */
    ratio: number;
    reason: string;
}

// The ratios are cut to two decimals, as axe reports them. Every pair stays for the same reason: the colours
// are part of the design, and a colour change is a design decision. `reason` says where the pair is.
const KNOWN_CONTRAST: KnownContrast[] = [
    {
        fg: '#a7a7a7',
        bg: '#f6f6f6',
        ratio: 2.22,
        reason: 'Every screen: the 12px copyright line of the footer (Footer.tsx), light grey by design.',
    },
    {
        fg: '#999999',
        bg: '#f6f6f6',
        ratio: 2.63,
        reason: 'Sign-in: the 12px line about the terms (LoginScreen.tsx), light grey by design.',
    },
    {
        fg: '#fb2c36',
        bg: '#f6f6f6',
        ratio: 3.52,
        reason: 'List, empty list, detail and step edit: the 12px text REC of the Record button (Header.tsx), in the recording red.',
    },
    {
        fg: '#6a7282',
        bg: '#f6f6f6',
        ratio: 4.47,
        reason: 'List and empty list: "No recordings found." and "Loading more..." (SearchResults.tsx, text-gray-500), just below 4.5.',
    },
    {
        fg: '#ffffff',
        bg: '#969696',
        ratio: 2.95,
        reason: 'Step form, naming and delete dialog: the Cancel, No and Show Permissions buttons and the step title bar, on the secondary grey.',
    },
    {
        fg: '#969696',
        bg: '#f6f6f6',
        ratio: 2.73,
        reason: 'Recording detail: the 20px delay text of a step that has a delay (Step.tsx), in the secondary grey.',
    },
    // Add a pair here only with its ratio and a reason, after the owner of the design agreed that it stays.
];

/** One finding of another rule that is known and stays, for one button. */
interface KnownName {
    rule: string;
    /** The accessible name of the button. */
    name: string;
    reason: string;
}

const KNOWN_NAMES: KnownName[] = [
    {
        rule: 'label-content-name-mismatch',
        name: 'Record',
        reason: 'The button shows REC, the short form of its name. The behaviour check and the e2e check find it by the name Record.',
    },
    {
        rule: 'label-content-name-mismatch',
        name: 'Sign in with Google',
        reason: 'axe joins the letter U of the drawn logo to the text ("USign in with Google"). The text itself is the name.',
    },
];

/**
 * Rules that judge the host page and the panel as one document. The result depends on the page that the
 * panel is on, so they are off (the jsdom tests leave the rules of a whole page out too).
 */
const HOST_PAGE_RULES = [
    'heading-order', // The levels of the panel are compared with the headings before it, also those of the host page.
    'landmark-no-duplicate-main', // The host page has its own <main>, and the panel has one in its shadow root.
];

interface AxeNode {
    html: string;
    target: unknown[];
    any: Array<{ id: string; data?: any }>;
}

/** Runs axe on the panel and fails with each finding that is not in KNOWN_CONTRAST or KNOWN_NAMES. */
async function expectNoNewFindings(app: App, screenName: string) {
    // The fixed look of the screenshots: no hover colour, no colour half way through a transition, no toast.
    await app.settle();
    // The panel's host is a child of <html>, next to <body>. axe cannot find the background of an element outside
    // <body> and reports its contrast as "incomplete", so the host moves into <body> for the scan.
    await app.page.evaluate(() =>
        document.body.append(document.querySelector('udan-root')!),
    );
    const results = await new AxeBuilder({ page: app.page })
        .include('#udan-react-root')
        .disableRules(HOST_PAGE_RULES)
        .analyze();

    // Without this, a scan that measured no contrast at all would pass.
    const measured = [...results.passes, ...results.violations]
        .filter(({ id }) => id === 'color-contrast')
        .flatMap(({ nodes }) => nodes);
    expect(
        measured.length,
        `texts with a measured contrast on ${screenName}`,
    ).toBeGreaterThan(0);

    const findings: string[] = [];
    for (const violation of results.violations) {
        for (const node of violation.nodes as AxeNode[]) {
            if (violation.id === 'color-contrast') {
                const data = node.any.find(
                    (c) => c.id === 'color-contrast',
                )?.data;
                const pair = `${String(data?.fgColor).toLowerCase()}/${String(data?.bgColor).toLowerCase()}`;
                const ratio = Number(data?.contrastRatio);
                const entry = KNOWN_CONTRAST.find(
                    ({ fg, bg }) => `${fg}/${bg}` === pair,
                );
                // A known pair stays; a known pair whose ratio drops is a new finding.
                if (entry && !(ratio < entry.ratio - 0.01)) continue;
                findings.push(
                    `color-contrast ${pair} ratio ${ratio}${entry ? ' (below the recorded ratio)' : ' (not in KNOWN_CONTRAST)'}: ${node.html.slice(0, 120)}`,
                );
                continue;
            }
            const known = KNOWN_NAMES.some(
                ({ rule, name }) =>
                    rule === violation.id &&
                    node.html.includes(`aria-label="${name}"`),
            );
            if (known) continue;
            findings.push(
                `${violation.id}: ${violation.help} - ${node.html.slice(0, 120)}`,
            );
        }
    }
    expect(findings, `axe findings on ${screenName}`).toEqual([]);
}

const button = (app: App, name: string) =>
    app.panel.getByRole('button', { name, exact: true });

async function recordOneStep(app: App): Promise<void> {
    await button(app, 'Record').click();
    await button(app, 'Start').click();
    await app.panel
        .getByRole('button', { name: 'Open UDAN panel' })
        .waitFor({ timeout: 20_000 });
    await app.page.locator('#primary-btn').click();
    await app.panel.getByRole('button', { name: 'Open UDAN panel' }).click();
    await app.panel.getByText('Step 1', { exact: true }).waitFor();
}

async function openDetail(app: App): Promise<void> {
    await button(app, 'View E2E Checkout Flow').click();
    await button(app, 'Delete').waitFor();
    await app.panel.getByText('Enter the address').waitFor();
}

test.describe('axe', () => {
    test('sign-in screen', async ({ launch }) => {
        const app = await launch({ signIn: 'none' });
        await app.panel
            .getByText('Sign in to access your personalized digital assistant')
            .waitFor();
        await expectNoNewFindings(app, 'sign-in');
    });

    test('list of recordings', async ({ launch }) => {
        const app = await launch();
        await app.panel.getByText('E2E Checkout Flow').waitFor();
        await expectNoNewFindings(app, 'list of recordings');
    });

    test('empty list', async ({ launch }) => {
        const app = await launch({ search: 'empty' });
        await app.panel.getByText('No recordings found.').waitFor();
        await expectNoNewFindings(app, 'empty list');
    });

    test('recording detail', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await expectNoNewFindings(app, 'recording detail');
    });

    test('step edit', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Edit recording').click();
        await button(app, 'Edit Open the cart').click();
        await app.panel.getByText('Step 1', { exact: true }).waitFor();
        await expectNoNewFindings(app, 'step edit');
    });

    test('delete dialog', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Delete').click();
        await app.panel
            .getByRole('dialog', { name: 'Delete recording' })
            .waitFor();
        await expectNoNewFindings(app, 'delete dialog');
    });

    test('share dialog', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Share').click();
        await app.panel
            .getByRole('dialog', { name: 'Share recording' })
            .waitFor();
        await expectNoNewFindings(app, 'share dialog');
    });

    test('recording in progress', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await expectNoNewFindings(app, 'recording in progress');
    });

    test('naming the recording', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await button(app, 'Finish Recording').click();
        await app.panel.getByText('Save Recording').waitFor();
        await expectNoNewFindings(app, 'naming the recording');
    });
});

test.describe('dialog keyboard', () => {
    // `document.activeElement` is the host of the panel, so the focus is read from the shadow root.
    const focused = (target: ReturnType<App['panel']['locator']>) =>
        target.evaluate(
            (el) => (el.getRootNode() as ShadowRoot).activeElement === el,
        );

    for (const [opener, dialogName] of [
        ['Delete', 'Delete recording'],
        ['Share', 'Share recording'],
    ]) {
        test(`${opener}: focus moves in, Escape closes it, focus goes back`, async ({
            launch,
        }) => {
            const app = await launch({ search: 'steps' });
            await openDetail(app);
            const openerButton = button(app, opener);
            await openerButton.click();

            const dialog = app.panel.getByRole('dialog', { name: dialogName });
            await expect(dialog).toHaveAttribute('aria-modal', 'true');
            expect(await focused(dialog)).toBe(true);

            await app.page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            expect(await focused(openerButton)).toBe(true);
        });
    }

    test('a key pressed on the host page is not taken by the panel', async ({
        launch,
    }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Delete').click();
        const dialog = app.panel.getByRole('dialog', {
            name: 'Delete recording',
        });
        await expect(dialog).toBeVisible();

        // Escape on the host page (focus outside the panel) reaches the page and leaves the dialog open.
        const reached = await app.page.evaluate(
            () =>
                new Promise<boolean>((resolve) => {
                    const input = document.createElement('input');
                    document.body.append(input);
                    const seen = (event: KeyboardEvent) =>
                        resolve(!event.defaultPrevented);
                    document.addEventListener('keydown', seen, { once: true });
                    input.dispatchEvent(
                        new KeyboardEvent('keydown', {
                            key: 'Escape',
                            bubbles: true,
                            composed: true,
                            cancelable: true,
                        }),
                    );
                    input.remove();
                }),
        );
        expect(reached).toBe(true);
        await expect(dialog).toBeVisible();
    });
});
