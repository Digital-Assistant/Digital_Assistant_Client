// Drives the built extension in Chromium against the offline mock servers, for the screenshot specs.
//
// It follows tests/e2e/extension-e2e.mjs: it unpacks the built zip, points the worker at the mock
// servers, loads the unpacked extension, opens the host fixture page and signs in through the mock
// OIDC server. Each test gets its own browser profile, mock servers and temporary folder, so no state
// leaks between screens.
import { execFileSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
    chromium,
    expect,
    type BrowserContext,
    type Locator,
    type Page,
    type Route,
} from '@playwright/test';
import { startMockServers } from '../../e2e/mock-servers.mjs';
import { FIXED_TIME, STABLE_CSS, VIEWPORT } from './settings';

export type Mock = Awaited<ReturnType<typeof startMockServers>>;

const STEP_MS = 25_000;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** The built sideload zip: EXTENSION_ZIP, or out/udan-extension-<X.Y.Z.N>.zip (CI downloads it there). */
function findZip(): string {
    const explicit = process.env.EXTENSION_ZIP;
    if (explicit) {
        const abs = resolve(explicit);
        if (!existsSync(abs))
            throw new Error(`Extension zip not found: ${abs}`);
        return abs;
    }
    const outDir = resolve('out');
    const files = existsSync(outDir)
        ? readdirSync(outDir)
              .filter((f) => /^udan-extension-.*\.zip$/.test(f))
              .sort()
        : [];
    const zip =
        files.find((f) => /^udan-extension-\d+\.\d+\.\d+\.\d+\.zip$/.test(f)) ||
        files[0];
    if (!zip) {
        throw new Error(
            'No built zip in out/. Run scripts/ci/package-extension.sh first (or set EXTENSION_ZIP).',
        );
    }
    return join(outDir, zip);
}

/**
 * Fills the empty buildConfig fields of the unpacked copy with the mock URLs and a public client id,
 * so the real Keycloak PKCE path runs offline (same patch as tests/e2e/extension-e2e.mjs). The zip is not touched.
 */
function pointWorkerAtMock(extDir: string, mock: Mock): void {
    const bgPath = join(extDir, 'assets', 'UDABackground.js');
    if (!existsSync(bgPath)) return;
    let code = readFileSync(bgPath, 'utf8');
    const setField = (block: string, key: string, value: string) =>
        block.replace(new RegExp(`(${key}:)"[^"]*"`, 'g'), `$1"${value}"`);
    code = code.replace(
        /PROD:Object\.freeze\(\{[^}]*\}\),TEST:Object\.freeze\(\{[^}]*\}\),keycloakRealm:"[^"]*",keycloakClientId:"[^"]*",keycloakPublicClientId:"[^"]*",keycloakIdpHint:"[^"]*"/,
        (block) => {
            let next = block;
            next = setField(next, 'apiBaseUrl', mock.apiBaseUrl);
            next = setField(next, 'keycloakUrl', mock.keycloakUrl);
            next = setField(next, 'keycloakRealm', 'UDAN');
            next = setField(next, 'keycloakClientId', 'uda-client');
            next = setField(next, 'keycloakPublicClientId', 'udan-e2e-public');
            return next;
        },
    );
    writeFileSync(bgPath, code, 'utf8');
}

/** No call leaves the machine: a baked non-local /realms/* or /api/* address goes to the mock, the rest gets a 404. */
function offlineRouter(mock: Mock) {
    return async (route: Route) => {
        const req = route.request();
        let parsed: URL;
        try {
            parsed = new URL(req.url());
        } catch {
            return route.continue();
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
            return route.fallback();
        if (
            parsed.hostname === '127.0.0.1' ||
            parsed.hostname === 'localhost' ||
            parsed.hostname.endsWith('.chromiumapp.org')
        ) {
            return route.fallback();
        }
        if (
            !parsed.pathname.includes('/realms/') &&
            !parsed.pathname.includes('/api/')
        ) {
            return route.fulfill({
                status: 404,
                contentType: 'text/plain',
                body: 'Blocked external call in screenshot run',
            });
        }
        const apiIdx = parsed.pathname.indexOf('/api/');
        const targetPath =
            apiIdx >= 0 ? parsed.pathname.slice(apiIdx) : parsed.pathname;
        const headers = { ...req.headers() };
        delete headers.host;
        delete headers['content-length'];
        const upstream = await fetch(
            `${mock.baseUrl}${targetPath}${parsed.search}`,
            {
                method: req.method(),
                headers,
                body:
                    req.method() !== 'GET' && req.method() !== 'HEAD'
                        ? (req.postDataBuffer() ?? undefined)
                        : undefined,
                redirect: 'manual',
            },
        );
        const respHeaders: Record<string, string> = {};
        upstream.headers.forEach((v, k) => {
            if (k.toLowerCase() !== 'transfer-encoding') respHeaders[k] = v;
        });
        return route.fulfill({
            status: upstream.status,
            headers: respHeaders,
            body: Buffer.from(await upstream.arrayBuffer()),
        });
    };
}

export interface AppOptions {
    /** What the mock search answers when the list loads (see `behaviour` in tests/e2e/mock-servers.mjs). */
    search?: 'default' | 'steps' | 'empty' | 'error';
    /** "success" signs in through the mock OIDC server, "fail" makes the sign-in window fail, "none" stays on the login screen. */
    signIn?: 'success' | 'fail' | 'none';
}

export class App {
    readonly panel: Locator;

    constructor(
        readonly mock: Mock,
        readonly context: BrowserContext,
        readonly page: Page,
        private readonly workDir: string,
    ) {
        this.panel = page.locator('#udan-react-root');
    }

    /** Puts the panel into the fixed look: one font, no animation, no caret, no toast; waits for the fonts. */
    async settle(): Promise<void> {
        await this.page.evaluate(async (css) => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(css);
            const roots: (Document | ShadowRoot)[] = [document];
            const shadow =
                document.querySelector('#udan-react-root')?.shadowRoot;
            if (shadow) roots.push(shadow);
            for (const root of roots) {
                if (!root.adoptedStyleSheets.includes(sheet))
                    root.adoptedStyleSheets = [
                        ...root.adoptedStyleSheets,
                        sheet,
                    ];
            }
            await document.fonts.ready;
        }, STABLE_CSS);
        await this.page.mouse.move(0, 0);
    }

    /** Checks the page against tests/screenshots/baseline/<name>.png. `mask` hides what changes between runs. */
    async expectScreen(name: string, mask: Locator[] = []): Promise<void> {
        await this.settle();
        await expect(this.page).toHaveScreenshot(`${name}.png`, { mask });
    }

    async openPanel(): Promise<void> {
        const signInButton = this.panel.getByRole('button', {
            name: 'Sign in with Google',
        });
        const floatingButton = this.panel.getByRole('button', {
            name: 'Open UDAN panel',
        });
        await signInButton
            .or(floatingButton)
            .first()
            .waitFor({ state: 'visible', timeout: STEP_MS });
        if (!(await signInButton.isVisible()))
            await floatingButton.click({ timeout: STEP_MS });
    }

    /**
     * Presses Sign in and answers the worker's sign-in windows (chrome.identity.launchWebAuthFlow is a
     * stub in the worker) against the mock OIDC server. With `fail` every window ends as the user's "cancel".
     */
    async signIn(mode: 'success' | 'fail'): Promise<void> {
        const redirectPrefix = `https://${new URL(this.worker().url()).host}.chromiumapp.org/`;
        await this.panel
            .getByRole('button', { name: 'Sign in with Google' })
            .click();
        const deadline = Date.now() + STEP_MS;
        while (Date.now() < deadline) {
            const worker = this.worker();
            const pending: { index: number; url: string }[] = await worker
                .evaluate(() =>
                    ((globalThis as any).__udaE2EFlows || [])
                        .map((f: any, index: number) => ({
                            index,
                            url: f.url,
                            taken: f.taken,
                        }))
                        .filter((f: any) => !f.taken),
                )
                .catch(() => []);
            for (const flow of pending) {
                await worker.evaluate((i) => {
                    (globalThis as any).__udaE2EFlows[i].taken = true;
                }, flow.index);
                if (mode === 'fail') {
                    await worker.evaluate((i) => {
                        (globalThis as any).__udaE2EFlows[i].reject(
                            new Error('The user did not approve access.'),
                        );
                    }, flow.index);
                    continue;
                }
                const authTab = await this.context.newPage();
                let redirectUrl: string | null = null;
                await authTab.route(`${redirectPrefix}**`, (route) => {
                    redirectUrl = route.request().url();
                    return route.fulfill({
                        status: 200,
                        contentType: 'text/plain',
                        body: 'redirect captured',
                    });
                });
                await authTab
                    .goto(flow.url, { waitUntil: 'load', timeout: STEP_MS })
                    .catch(() => {});
                const until = Date.now() + 5_000;
                while (!redirectUrl && Date.now() < until) await sleep(100);
                await authTab.close().catch(() => {});
                if (!redirectUrl)
                    throw new Error(
                        `The sign-in redirect to ${redirectPrefix} was not captured`,
                    );
                const oauthError = new URL(redirectUrl).searchParams.get(
                    'error',
                );
                await worker.evaluate(
                    ({ index, url, errMsg }) => {
                        const f = (globalThis as any).__udaE2EFlows[index];
                        if (url && !errMsg) f.resolve(url);
                        else
                            f.reject(
                                new Error(
                                    errMsg || 'User interaction required.',
                                ),
                            );
                    },
                    {
                        index: flow.index,
                        url: redirectUrl,
                        errMsg:
                            oauthError === 'login_required'
                                ? 'User interaction required.'
                                : oauthError || '',
                    },
                );
            }
            const done =
                mode === 'success'
                    ? this.panel.getByRole('button', { name: 'Record' })
                    : this.panel.getByTestId('auth-message');
            if (await done.isVisible().catch(() => false)) return;
            await sleep(150);
        }
        throw new Error(`The sign-in did not finish (${mode})`);
    }

    private worker() {
        const worker = this.context.serviceWorkers()[0];
        if (!worker)
            throw new Error("The extension's service worker is not running");
        return worker;
    }

    async close(): Promise<void> {
        this.mock.releaseSave();
        await this.context.close().catch(() => {});
        await this.mock.close().catch(() => {});
        rmSync(this.workDir, { recursive: true, force: true });
    }
}

/** Starts the mock servers and the browser with the extension, opens the host page and the panel, signs in if asked. */
export async function startApp({
    search = 'default',
    signIn = 'success',
}: AppOptions = {}): Promise<App> {
    const workDir = mkdtempSync(join(tmpdir(), 'udan-shots-'));
    const mock = await startMockServers();
    mock.setBehaviour({ search });
    try {
        const extDir = join(workDir, 'ext');
        mkdirSync(extDir, { recursive: true });
        execFileSync('unzip', ['-q', findZip(), '-d', extDir]);
        pointWorkerAtMock(extDir, mock);

        const xdgConfig = join(workDir, 'xdg-config');
        const xdgCache = join(workDir, 'xdg-cache');
        mkdirSync(xdgConfig, { recursive: true });
        mkdirSync(xdgCache, { recursive: true });
        const context = await chromium.launchPersistentContext(
            join(workDir, 'profile'),
            {
                channel: 'chromium',
                headless: true,
                viewport: { ...VIEWPORT },
                deviceScaleFactor: 1,
                locale: 'en-US',
                timezoneId: 'UTC',
                reducedMotion: 'reduce',
                colorScheme: 'light',
                env: {
                    ...process.env,
                    XDG_CONFIG_HOME: xdgConfig,
                    XDG_CACHE_HOME: xdgCache,
                },
                args: [
                    `--disable-extensions-except=${extDir}`,
                    `--load-extension=${extDir}`,
                    '--font-render-hinting=none',
                ],
            },
        );
        await context.route('**/*', offlineRouter(mock));
        await context.clock.setFixedTime(FIXED_TIME);

        const worker =
            context.serviceWorkers()[0] ||
            (await context.waitForEvent('serviceworker', { timeout: STEP_MS }));
        await worker.evaluate(
            ({ apiBaseUrl, keycloakUrl }) => {
                const g = globalThis as any;
                g.chrome.identity.getProfileUserInfo = (
                    _opts: unknown,
                    cb?: (info: unknown) => void,
                ) => {
                    const info = {
                        email: 'e2e-tester@example.test',
                        id: 'e2e-profile-1',
                    };
                    return typeof cb === 'function'
                        ? cb(info)
                        : Promise.resolve(info);
                };
                g.__udaE2EFlows = [];
                g.chrome.identity.launchWebAuthFlow = (
                    details: any,
                    cb?: (answer?: string) => void,
                ) => {
                    const answer = new Promise<string>((resolve, reject) => {
                        g.__udaE2EFlows.push({
                            url: details.url,
                            interactive: Boolean(details.interactive),
                            taken: false,
                            resolve,
                            reject,
                        });
                    });
                    if (typeof cb === 'function') {
                        answer.then(cb, () => cb(undefined));
                        return undefined;
                    }
                    return answer;
                };
                const cfg = g.UDAGlobalConfig || {};
                cfg.environment = 'TEST';
                cfg.apiBaseUrl = apiBaseUrl;
                cfg.keycloakUrl = keycloakUrl;
                cfg.realm = 'UDAN';
                cfg.clientId = 'uda-client';
                g.UDAGlobalConfig = cfg;
            },
            { apiBaseUrl: mock.apiBaseUrl, keycloakUrl: mock.keycloakUrl },
        );

        const page = await context.newPage();
        const hostUrl =
            `${mock.baseUrl}/?udaEnvironment=TEST&udaRealm=UDAN` +
            `&udaApiBaseUrl=${encodeURIComponent(mock.apiBaseUrl)}` +
            `&udaKeycloakUrl=${encodeURIComponent(mock.keycloakUrl)}` +
            `&udaClientId=uda-client`;
        await page.goto(hostUrl, { waitUntil: 'load' });
        await page.waitForSelector('#udan-react-root', {
            state: 'attached',
            timeout: STEP_MS,
        });

        const app = new App(mock, context, page, workDir);
        await app.openPanel();
        await app.panel
            .getByRole('button', { name: 'Sign in with Google' })
            .waitFor({ state: 'visible', timeout: STEP_MS });
        if (signIn !== 'none') await app.signIn(signIn);
        return app;
    } catch (error) {
        mock.releaseSave();
        await mock.close().catch(() => {});
        rmSync(workDir, { recursive: true, force: true });
        throw error;
    }
}
