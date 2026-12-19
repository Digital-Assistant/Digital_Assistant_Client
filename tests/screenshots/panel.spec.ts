// Screenshot tests of the panel: one test per screen, each compared with
// tests/screenshots/baseline/<name>.png (made on the CI runner, see baseline/README.md).
//
// The built extension runs in Chromium against the offline mock servers (tests/e2e/mock-servers.mjs).
// Viewport, locale, time zone, clock, font, animations, caret and toasts are fixed (helpers/settings.ts),
// so two runs on the same machine give the same pixels.
import { test as base, expect } from '@playwright/test';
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

const button = (app: App, name: string) =>
    app.panel.getByRole('button', { name, exact: true });

/** Record, Start, wait for the countdown, click a button of the host page: the panel shows that step. */
async function recordOneStep(app: App): Promise<void> {
    await button(app, 'Record').click();
    await button(app, 'Start').click();
    // After Start the panel shrinks to the floating button (scripts/e2e/behaviour-check.mjs does the same).
    await app.panel
        .getByRole('button', { name: 'Open UDAN panel' })
        .waitFor({ timeout: 20_000 });
    await app.page.locator('#primary-btn').click();
    await app.panel.getByRole('button', { name: 'Open UDAN panel' }).click();
    await app.panel.getByText('Step 1', { exact: true }).waitFor();
}

/** On the recording screen with one step: Finish Recording, then the name of the recording. */
async function nameTheRecording(app: App, name: string): Promise<void> {
    await button(app, 'Finish Recording').click();
    await app.panel.getByText('Save Recording').waitFor();
    await app.panel.getByPlaceholder('Enter Label').first().fill(name);
}

/** Opens the first recording of the list (the mock lists recordings with steps) and waits for its owner buttons. */
async function openDetail(app: App): Promise<void> {
    // The title is not clickable: the "View <title>" button opens the detail (RecordingCard).
    await button(app, 'View E2E Checkout Flow').click();
    await button(app, 'Delete').waitFor();
    await app.panel.getByText('Enter the address').waitFor();
}

test.describe('sign-in', () => {
    test('login', async ({ launch }) => {
        const app = await launch({ signIn: 'none' });
        await app.panel
            .getByText('Sign in to access your personalized digital assistant')
            .waitFor();
        await app.expectScreen('login');
    });

    test('error: the sign-in fails', async ({ launch }) => {
        const app = await launch({ signIn: 'fail' });
        await expect(app.panel.getByTestId('auth-message')).toBeVisible();
        await app.expectScreen('error-sign-in');
    });
});

test.describe('list of recordings', () => {
    test('list of recordings', async ({ launch }) => {
        const app = await launch();
        await app.panel.getByText('E2E Checkout Flow').waitFor();
        await app.panel.getByText('E2E Account Settings').waitFor();
        await app.expectScreen('recordings-list');
    });

    test('empty list', async ({ launch }) => {
        const app = await launch({ search: 'empty' });
        await app.panel.getByText('No recordings found.').waitFor();
        await app.expectScreen('recordings-empty');
    });

    test('error: the search fails', async ({ launch }) => {
        // The panel shows the same text as for an empty list; the screen records that.
        const app = await launch({ search: 'error' });
        await app.panel.getByText('No recordings found.').waitFor();
        // The mock answered the search with HTTP 500 (behaviour "error"), so this is the error path.
        await expect
            .poll(() =>
                app.mock.recordedRequests.some(
                    (r: { path: string }) => r.path === '/api/search/all',
                ),
            )
            .toBe(true);
        await app.expectScreen('error-search');
    });
});

test.describe('recording detail', () => {
    test('recording detail', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await app.expectScreen('recording-detail');
    });

    test('step edit', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Edit recording').click();
        await button(app, 'Edit Open the cart').click();
        await app.panel.getByText('Step 1', { exact: true }).waitFor();
        await app.expectScreen('step-edit');
    });

    test('dialog: delete', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Delete').click();
        await app.panel.getByText('Are you Sure You Want to Delete?').waitFor();
        await app.expectScreen('dialog-delete');
    });

    test('dialog: share', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        await button(app, 'Share').click();
        await app.panel.getByText('Copy the link').waitFor();
        // The link holds the port of the mock server, which changes on every run.
        await app.expectScreen('dialog-share', [
            app.panel.getByText(/^http:\/\/127\.0\.0\.1:\d+/),
        ]);
    });

    // The three "Coming soon" controls (src/features/FutureControl.tsx). The hint is hidden with CSS, so these
    // tests read the computed style: Playwright's isVisible() treats opacity 0 as visible and would pass anyway.
    for (const name of ['Skip previous', 'Skip next', 'Report']) {
        test(`coming soon: ${name}`, async ({ launch }) => {
            const app = await launch({ search: 'steps' });
            await openDetail(app);
            const control = button(app, name);
            await expect(control).toBeVisible();
            await expect(control).toHaveAttribute('aria-disabled', 'true');
            // The description is there while the hint is hidden.
            const hintId = await control.getAttribute('aria-describedby');
            expect(hintId).toBeTruthy();
            await expect(control).toHaveAccessibleDescription('Coming soon');

            const hints = app.panel.locator('[role="tooltip"]');
            const own = app.panel.locator(`[id="${hintId}"]`);
            const shown = () =>
                hints.evaluateAll(
                    (els) =>
                        els.filter((el) => {
                            const css = getComputedStyle(el);
                            return (
                                css.visibility !== 'hidden' &&
                                Number(css.opacity) > 0
                            );
                        }).length,
                );
            const styleOf = () =>
                own.evaluate((el) => {
                    const css = getComputedStyle(el);
                    return {
                        opacity: Number(css.opacity),
                        visibility: css.visibility,
                        position: css.position,
                        cursor: getComputedStyle(
                            el.previousElementSibling as Element,
                        ).cursor,
                    };
                });

            // At rest: invisible and out of the flow (it moves nothing).
            const rest = await styleOf();
            expect(rest.opacity === 0 || rest.visibility === 'hidden').toBe(
                true,
            );
            expect(rest.position).toBe('absolute');
            expect(rest.cursor).toBe('not-allowed');
            expect(await shown()).toBe(0);
            const dim = await control.evaluate((el) =>
                Number(getComputedStyle(el).opacity),
            );
            expect(dim).toBeGreaterThanOrEqual(0.6);

            // Hover: the hint is shown, readable, inside the panel, and it is the only one.
            const checkShown = async () => {
                await expect
                    .poll(async () => (await styleOf()).visibility)
                    .toBe('visible');
                expect((await styleOf()).opacity).toBe(1);
                expect(await shown()).toBe(1);
                await expect(own).toHaveText('Coming soon');
                const box = (await own.boundingBox())!;
                const view = app.page.viewportSize()!;
                const host = (await app.panel.boundingBox())!;
                expect(box.width).toBeGreaterThan(40);
                expect(box.x).toBeGreaterThanOrEqual(Math.max(0, host.x));
                expect(box.x + box.width).toBeLessThanOrEqual(
                    Math.min(view.width, host.x + host.width),
                );
                expect(box.y + box.height).toBeLessThanOrEqual(
                    Math.min(view.height, host.y + host.height),
                );
                // Nothing in front of the hint: the element at its centre is the hint itself once clicks pass through it.
                const covered = await own.evaluate((el) => {
                    const r = el.getBoundingClientRect();
                    const root = el.getRootNode() as Document | ShadowRoot;
                    const hit = root.elementsFromPoint(
                        r.x + r.width / 2,
                        r.y + r.height / 2,
                    );
                    return (
                        hit.indexOf(el) > 0 &&
                        hit
                            .slice(0, hit.indexOf(el))
                            .some((h) => h.tagName !== 'BODY')
                    );
                });
                expect(covered).toBe(false);
            };
            await control.hover();
            await checkShown();
            await app.page.mouse.move(2, 2);
            await expect.poll(async () => await shown()).toBe(0);

            // Keyboard: Tab reaches the control, and the hint shows on focus.
            for (let i = 0; i < 40; i++) {
                if (
                    await control.evaluate(
                        (el) =>
                            (el.getRootNode() as ShadowRoot).activeElement ===
                            el,
                    )
                )
                    break;
                await app.page.keyboard.press('Tab');
            }
            expect(
                await control.evaluate(
                    (el) =>
                        (el.getRootNode() as ShadowRoot).activeElement === el,
                ),
            ).toBe(true);
            await checkShown();
        });
    }

    // Report opens no dialog. Playwright waits for an enabled control, and aria-disabled="true" is not
    // enabled, so the click is forced. It still focuses the control, so its hint stays shown for the screenshot.
    test('report issue: Coming soon', async ({ launch }) => {
        const app = await launch({ search: 'steps' });
        await openDetail(app);
        const report = button(app, 'Report');
        await expect(report).toBeVisible();
        await report.click({ force: true });
        await expect(app.panel.getByPlaceholder('Description')).toHaveCount(0);
        await expect(app.panel.getByText('Report Recording Issue')).toHaveCount(
            0,
        );
        await app.expectScreen('report-issue-coming-soon');
    });
});

test.describe('recording', () => {
    test('recording in progress', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await app.expectScreen('recording-in-progress');
    });

    test('naming', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await nameTheRecording(app, 'Buy a ticket');
        await app.expectScreen('recording-naming');
    });

    test('saving', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await nameTheRecording(app, 'Buy a ticket');
        // The save calls wait until the spec lets them go: the screen stays on the progress view.
        app.mock.setBehaviour({ save: 'hold' });
        await button(app, 'save').click();
        await app.panel.getByText('Saving Recording…').waitFor();
        await app.expectScreen('recording-saving');
    });

    test('error: the save fails', async ({ launch }) => {
        const app = await launch();
        await recordOneStep(app);
        await nameTheRecording(app, 'Buy a ticket');
        app.mock.setBehaviour({ save: 'fail' });
        await button(app, 'save').click();
        await app.panel
            .getByText('Some steps failed to save previously. Please retry.')
            .waitFor();
        await app.expectScreen('error-save');
    });
});
