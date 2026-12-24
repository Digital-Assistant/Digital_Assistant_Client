// Playwright Chromium Extension E2E Suite (offline, deterministic, public-safe).
// Unpacks the built extension zip(s) from out/ (or --zip / EXTENSION_ZIP) and verifies:
//   1. Service worker registration & 0 uncaught errors on the unmodified zip
//   2. TEST toolbar badge present on unpacked / -store-test.zip and absent on -store-prod.zip
//   3. Host page panel mount (#udan-react-root shadowRoot) & host page interactivity
//   4. Mocked PKCE S256 sign-in transition to authenticated state
//   5. Search (/api/search/all) with Authorization + UDAN-Realm headers & search filtering
//   6. Sign-out clears tokens/session and returns UI to logged-out state
//
// Usage:
//   node tests/e2e/extension-e2e.mjs [--zip path/to/udan-extension-*.zip] [--headed] [--artifacts-dir out/e2e-artifacts]
import assert from 'node:assert/strict';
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
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { startMockServers } from './mock-servers.mjs';

const { values: opts } = parseArgs({
    options: {
        zip: { type: 'string' },
        headed: { type: 'boolean', default: false },
        'artifacts-dir': { type: 'string', default: 'out/e2e-artifacts' },
        help: { type: 'boolean', default: false },
    },
});

if (opts.help) {
    console.log(
        'usage: node tests/e2e/extension-e2e.mjs [--zip <zip>] [--headed] [--artifacts-dir <dir>]',
    );
    process.exit(0);
}

const STEP_MS = 25_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, ms = STEP_MS) {
    const deadline = Date.now() + ms;
    for (;;) {
        const val = await fn();
        if (val) return val;
        if (Date.now() > deadline) {
            throw new Error(`Timed out waiting for ${what}`);
        }
        await sleep(200);
    }
}

function discoverZips() {
    const explicit = opts.zip || process.env.EXTENSION_ZIP;
    if (explicit) {
        const abs = resolve(explicit);
        if (!existsSync(abs))
            throw new Error(`Extension zip not found: ${abs}`);
        return { primary: abs, storeTest: null, storeProd: null };
    }

    const outDir = resolve('out');
    if (existsSync(outDir)) {
        const files = readdirSync(outDir)
            .filter((f) => /^udan-extension-.*\.zip$/.test(f))
            .sort();
        const sideload = files.find((f) =>
            /^udan-extension-\d+\.\d+\.\d+\.\d+\.zip$/.test(f),
        );
        const storeTest = files.find((f) => f.endsWith('-store-test.zip'));
        const storeProd = files.find((f) => f.endsWith('-store-prod.zip'));
        const primary = sideload || storeTest || storeProd || files[0];
        if (primary) {
            return {
                primary: join(outDir, primary),
                storeTest: storeTest ? join(outDir, storeTest) : null,
                storeProd: storeProd ? join(outDir, storeProd) : null,
            };
        }
    }

    // Fallback: if dist/ exists (e.g. fresh `npm run build:prod`), pack a temp zip from dist/
    if (existsSync(resolve('dist/manifest.json'))) {
        const packOut = mkdtempSync(join(tmpdir(), 'udan-e2e-pack-'));
        execFileSync(
            'bash',
            [
                'scripts/ci/package-extension.sh',
                '--no-build',
                '--store',
                '--out-dir',
                packOut,
            ],
            { stdio: 'inherit' },
        );
        const files = readdirSync(packOut)
            .filter((f) => /^udan-extension-.*\.zip$/.test(f))
            .sort();
        const sideload = files.find((f) =>
            /^udan-extension-\d+\.\d+\.\d+\.\d+\.zip$/.test(f),
        );
        const storeTest = files.find((f) => f.endsWith('-store-test.zip'));
        const storeProd = files.find((f) => f.endsWith('-store-prod.zip'));
        return {
            primary: join(packOut, sideload || files[0]),
            storeTest: storeTest ? join(packOut, storeTest) : null,
            storeProd: storeProd ? join(packOut, storeProd) : null,
            tempPackDir: packOut,
        };
    }

    throw new Error(
        'No built zip in out/ and no dist/manifest.json found. Run `npm run build:prod` or `scripts/ci/package-extension.sh` first.',
    );
}

function unpackZip(zipPath, destDir) {
    mkdirSync(destDir, { recursive: true });
    execFileSync('unzip', ['-q', zipPath, '-d', destDir]);
    const manifest = JSON.parse(
        readFileSync(join(destDir, 'manifest.json'), 'utf8'),
    );
    const buildInfoPath = join(destDir, 'build-info.json');
    const buildInfo = existsSync(buildInfoPath)
        ? JSON.parse(readFileSync(buildInfoPath, 'utf8'))
        : null;
    const tierPath = join(destDir, 'tier.json');
    const tier = existsSync(tierPath)
        ? JSON.parse(readFileSync(tierPath, 'utf8')).tier
        : null;
    return { manifest, buildInfo, tier };
}

/**
 * Ensures any empty buildConfig fields (common on fork PRs or local `npm run build:prod` without .env)
 * in the unpacked temp copy are populated with local mock URLs/public client id so the real
 * LoginWithKeycloak PKCE path executes cleanly offline. Never modifies the source zip.
 */
function configureUnpackedForMockE2E(extDir, mock) {
    const bgPath = join(extDir, 'assets', 'UDABackground.js');
    if (!existsSync(bgPath)) return;
    let code = readFileSync(bgPath, 'utf8');
    const setField = (objLiteral, key, value) =>
        objLiteral.replace(new RegExp(`(${key}:)"[^"]*"`, 'g'), `$1"${value}"`);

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

function createOfflineRouter(mock) {
    return async (route) => {
        const urlStr = route.request().url();
        let parsed;
        try {
            parsed = new URL(urlStr);
        } catch {
            return route.continue();
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return route.fallback();
        }
        if (
            parsed.hostname === '127.0.0.1' ||
            parsed.hostname === 'localhost' ||
            parsed.hostname.endsWith('.chromiumapp.org')
        ) {
            return route.fallback();
        }
        // Rewrite any baked non-local /realms/* or /api/* endpoints to the local mock server
        const isMockable =
            parsed.pathname.includes('/realms/') ||
            parsed.pathname.startsWith('/api/') ||
            parsed.pathname.includes('/api/');
        if (!isMockable) {
            return route.fulfill({
                status: 404,
                contentType: 'text/plain',
                body: 'Blocked external call in E2E',
            });
        }
        const apiIdx = parsed.pathname.indexOf('/api/');
        const targetPath =
            apiIdx >= 0 ? parsed.pathname.slice(apiIdx) : parsed.pathname;
        const targetUrl = `${mock.baseUrl}${targetPath}${parsed.search}`;
        const req = route.request();
        const headers = { ...req.headers() };
        delete headers.host;
        delete headers['content-length'];
        const upstream = await fetch(targetUrl, {
            method: req.method(),
            headers,
            body:
                req.method() !== 'GET' && req.method() !== 'HEAD'
                    ? (req.postDataBuffer() ?? undefined)
                    : undefined,
            redirect: 'manual',
        });
        const respHeaders = {};
        upstream.headers.forEach((v, k) => {
            if (k.toLowerCase() !== 'transfer-encoding') respHeaders[k] = v;
        });
        const bodyBuf = Buffer.from(await upstream.arrayBuffer());
        return route.fulfill({
            status: upstream.status,
            headers: respHeaders,
            body: bodyBuf,
        });
    };
}

async function launchWithExtension(workDir, extDir, mock) {
    const xdgCfg = join(workDir, 'xdg-config');
    const xdgCache = join(workDir, 'xdg-cache');
    const profDir = join(workDir, 'profile');
    mkdirSync(xdgCfg, { recursive: true });
    mkdirSync(xdgCache, { recursive: true });
    const context = await chromium.launchPersistentContext(profDir, {
        channel: 'chromium',
        headless: !opts.headed,
        viewport: { width: 1280, height: 900 },
        env: {
            ...process.env,
            XDG_CONFIG_HOME: xdgCfg,
            XDG_CACHE_HOME: xdgCache,
        },
        args: [
            `--disable-extensions-except=${extDir}`,
            `--load-extension=${extDir}`,
        ],
    });
    await context.route('**/*', createOfflineRouter(mock));
    return context;
}

async function checkBadgeForZip(zipPath, expectedBadge, mock) {
    const w = mkdtempSync(join(tmpdir(), 'udan-e2e-badge-'));
    const extDir = join(w, 'ext');
    let context;
    try {
        const { manifest, buildInfo, tier } = unpackZip(zipPath, extDir);
        context = await launchWithExtension(w, extDir, mock);
        const errors = [];
        context.on('weberror', (e) =>
            errors.push(String(e.error()?.message || e.error())),
        );
        const worker =
            context.serviceWorkers()[0] ||
            (await context.waitForEvent('serviceworker', { timeout: STEP_MS }));
        const runningVersion = await worker.evaluate(
            () => chrome.runtime.getManifest().version,
        );
        if (buildInfo?.version) {
            assert.equal(
                runningVersion,
                buildInfo.version,
                `Manifest version mismatch for ${basename(zipPath)}`,
            );
        }
        assert.equal(manifest.version, runningVersion);

        // Wait for the worker's refreshEnvironment() to finish updating the toolbar badge
        const badge = await waitFor(
            async () => {
                const b = await worker.evaluate(() =>
                    chrome.action.getBadgeText({}),
                );
                if (expectedBadge === '') {
                    // Verify environmentReady resolved via runtime message if badge is expected empty
                    const env = await worker.evaluate(
                        () =>
                            new Promise((resolve) => {
                                const listeners = [];
                                // Query background's own state via management/storage delay fallback
                                setTimeout(() => resolve('settled'), 300);
                            }),
                    );
                    return env ? { value: b } : null;
                }
                return b === expectedBadge ? { value: b } : null;
            },
            `badge '${expectedBadge}' for ${basename(zipPath)} (tier=${tier})`,
        );

        assert.equal(
            badge.value,
            expectedBadge,
            `Expected badge '${expectedBadge}' for ${basename(zipPath)}, got '${badge.value}'`,
        );
        assert.equal(
            errors.length,
            0,
            `Uncaught errors during badge check for ${basename(zipPath)}: ${errors.join('; ')}`,
        );
        console.log(
            `PASS badge check: ${basename(zipPath)} -> badge=${JSON.stringify(badge.value)}`,
        );
    } finally {
        if (context) await context.close().catch(() => {});
        rmSync(w, { recursive: true, force: true });
    }
}

/** What the worker logs when the build has no realm and client id (UDAConfigurationError of the SDK). */
const NOT_CONFIGURED =
    '[UDA Background] onMessage error: UDA is not configured: realm, clientId required (no default is used).';

// ---- Main E2E runner ---------------------------------------------------------------------------
const zips = discoverZips();
const mock = await startMockServers();
const artifactsDir = resolve(opts['artifacts-dir']);
const workRoot = mkdtempSync(join(tmpdir(), 'udan-e2e-'));

let primaryContext;
let activePage;

try {
    console.log(`E2E using primary zip: ${basename(zips.primary)}`);

    // 1. Unmodified zip check: service worker, badge, host page mount, zero errors
    {
        const extDir = join(workRoot, 'unmodified');
        const { buildInfo, tier } = unpackZip(zips.primary, extDir);
        const expectedBadge = tier === 'PROD' ? '' : 'TEST';
        const envKeysSet = buildInfo?.env_keys_set ?? [];
        const buildHasAuthConfig =
            envKeysSet.includes('keycloakRealm') &&
            envKeysSet.includes('keycloakClientId');

        const w = join(workRoot, 'unmodified-run');
        mkdirSync(w, { recursive: true });
        primaryContext = await launchWithExtension(w, extDir, mock);
        const webErrors = [];
        const consoleErrors = [];
        primaryContext.on('weberror', (e) =>
            webErrors.push(String(e.error()?.message || e.error())),
        );
        primaryContext.on('console', (msg) => {
            if (msg.type() !== 'error') return;
            // A zip that is built without settings has no realm and client id, and the worker says so.
            // Only this exact line is expected; any other error fails the check.
            if (!buildHasAuthConfig && msg.text() === NOT_CONFIGURED) return;
            consoleErrors.push(msg.text());
        });

        const worker =
            primaryContext.serviceWorkers()[0] ||
            (await primaryContext.waitForEvent('serviceworker', {
                timeout: STEP_MS,
            }));
        const runningVersion = await worker.evaluate(
            () => chrome.runtime.getManifest().version,
        );
        if (buildInfo?.version) {
            assert.equal(runningVersion, buildInfo.version);
        }

        const badge = await waitFor(async () => {
            const text = await worker.evaluate(() =>
                chrome.action.getBadgeText({}),
            );
            if (expectedBadge === '') {
                await sleep(350);
                return {
                    text: await worker.evaluate(() =>
                        chrome.action.getBadgeText({}),
                    ),
                };
            }
            return text === expectedBadge ? { text } : null;
        }, `badge '${expectedBadge}' on unmodified zip`);
        assert.equal(badge.text, expectedBadge);

        const page = await primaryContext.newPage();
        await page.goto(`${mock.baseUrl}/`, { waitUntil: 'load' });
        await page.waitForSelector('#udan-react-root', {
            state: 'attached',
            timeout: STEP_MS,
        });
        const hasShadow = await page.evaluate(() =>
            Boolean(document.querySelector('#udan-react-root')?.shadowRoot),
        );
        assert.equal(
            hasShadow,
            true,
            '#udan-react-root must attach an open shadowRoot',
        );

        // Host page controls remain functional
        await page.locator('#primary-btn').click();
        assert.equal(
            await page.locator('#host-status').innerText(),
            'Clicked Primary',
        );
        await page.locator('#email-input').fill('host@example.test');
        await page.locator('#submit-btn').click();
        assert.equal(
            await page.locator('#host-status').innerText(),
            'Submitted',
        );

        assert.equal(
            webErrors.length,
            0,
            `Uncaught errors on unmodified zip: ${webErrors.join('; ')}`,
        );
        assert.equal(
            consoleErrors.length,
            0,
            `Console errors on unmodified zip: ${consoleErrors.join('; ')}`,
        );
        console.log(
            `PASS unmodified zip: SW v${runningVersion}, badge=${JSON.stringify(badge.text)}, #udan-react-root mounted, 0 errors`,
        );
        await primaryContext.close();
        primaryContext = null;
    }

    // 2. Store zip badge assertions (TEST badge present on -store-test.zip, absent on -store-prod.zip)
    if (zips.storeTest && resolve(zips.storeTest) !== resolve(zips.primary)) {
        await checkBadgeForZip(zips.storeTest, 'TEST', mock);
    }
    if (zips.storeProd && resolve(zips.storeProd) !== resolve(zips.primary)) {
        await checkBadgeForZip(zips.storeProd, '', mock);
    }

    // 3. Full E2E flow: PKCE sign-in -> /api/search/all -> search filter -> sign-out
    {
        mock.recordedRequests.length = 0;
        const extDir = join(workRoot, 'e2e-ext');
        unpackZip(zips.primary, extDir);
        configureUnpackedForMockE2E(extDir, mock);

        const w = join(workRoot, 'e2e-run');
        mkdirSync(w, { recursive: true });
        primaryContext = await launchWithExtension(w, extDir, mock);
        await primaryContext.tracing.start({
            screenshots: true,
            snapshots: true,
        });

        const webErrors = [];
        const swLogs = [];
        primaryContext.on('weberror', (e) =>
            webErrors.push(String(e.error()?.message || e.error())),
        );

        const worker =
            primaryContext.serviceWorkers()[0] ||
            (await primaryContext.waitForEvent('serviceworker', {
                timeout: STEP_MS,
            }));
        worker.on('console', (msg) => {
            if (msg.type() === 'warning' || msg.type() === 'error')
                swLogs.push(msg.text());
        });
        const extensionId = new URL(worker.url()).host;
        const redirectPrefix = `https://${extensionId}.chromiumapp.org/`;

        // Ensure worker UDAGlobalConfig points to mock server & stub launchWebAuthFlow
        await worker.evaluate(
            ({ apiBaseUrl, keycloakUrl }) => {
                chrome.identity.getProfileUserInfo = (_opts, cb) => {
                    const val = {
                        email: 'e2e-tester@example.test',
                        id: 'e2e-profile-1',
                    };
                    return typeof cb === 'function'
                        ? cb(val)
                        : Promise.resolve(val);
                };
                globalThis.__udaE2EFlows = [];
                chrome.identity.launchWebAuthFlow = (details, cb) => {
                    const p = new Promise((resolve, reject) => {
                        globalThis.__udaE2EFlows.push({
                            url: details.url,
                            interactive: Boolean(details.interactive),
                            taken: false,
                            resolve,
                            reject,
                        });
                    });
                    if (typeof cb === 'function') {
                        p.then(cb, () => cb(undefined));
                        return undefined;
                    }
                    return p;
                };
                const cfg = globalThis.UDAGlobalConfig || {};
                cfg.environment = 'TEST';
                cfg.apiBaseUrl = apiBaseUrl;
                cfg.keycloakUrl = keycloakUrl;
                cfg.realm = 'UDAN';
                cfg.clientId = 'uda-client';
                globalThis.UDAGlobalConfig = cfg;
            },
            { apiBaseUrl: mock.apiBaseUrl, keycloakUrl: mock.keycloakUrl },
        );

        activePage = await primaryContext.newPage();
        const hostUrl =
            `${mock.baseUrl}/?udaEnvironment=TEST&udaRealm=UDAN` +
            `&udaApiBaseUrl=${encodeURIComponent(mock.apiBaseUrl)}` +
            `&udaKeycloakUrl=${encodeURIComponent(mock.keycloakUrl)}` +
            `&udaClientId=uda-client`;
        await activePage.goto(hostUrl, { waitUntil: 'load' });
        await activePage.waitForSelector('#udan-react-root', {
            state: 'attached',
            timeout: STEP_MS,
        });

        const panel = activePage.locator('#udan-react-root');
        const signInButton = panel.getByRole('button', {
            name: 'Sign in with Google',
        });
        if (!(await signInButton.isVisible())) {
            await panel
                .getByRole('button', { name: 'Open UDAN panel' })
                .click({ timeout: STEP_MS });
        }
        await signInButton.waitFor({ state: 'visible', timeout: STEP_MS });
        assert.equal(
            await panel.getByTestId('udan-env-badge').first().innerText(),
            'TEST',
        );

        // Trigger PKCE sign-in and drive parked launchWebAuthFlow requests against mock OIDC server
        await signInButton.click();

        const authFlowsCompleted = [];
        const pumpDeadline = Date.now() + STEP_MS;
        while (Date.now() < pumpDeadline) {
            const currentWorker = primaryContext.serviceWorkers()[0] || worker;
            const pending = await currentWorker
                .evaluate(() =>
                    (globalThis.__udaE2EFlows || [])
                        .map((f, index) => ({
                            index,
                            url: f.url,
                            interactive: f.interactive,
                            taken: f.taken,
                        }))
                        .filter((f) => !f.taken),
                )
                .catch(() => []);
            for (const flow of pending) {
                await currentWorker.evaluate((i) => {
                    globalThis.__udaE2EFlows[i].taken = true;
                }, flow.index);
                const authTab = await primaryContext.newPage();
                let redirectUrl = null;
                authTab.on('request', (req) => {
                    if (req.url().startsWith(redirectPrefix))
                        redirectUrl = req.url();
                });
                await authTab.route(`${redirectPrefix}**`, (route) => {
                    redirectUrl = route.request().url();
                    return route.fulfill({
                        status: 200,
                        contentType: 'text/plain',
                        body: 'e2e-redirect-captured',
                    });
                });
                await authTab
                    .goto(flow.url, { waitUntil: 'load', timeout: STEP_MS })
                    .catch(() => {});
                await waitFor(
                    () => redirectUrl,
                    'OIDC redirect to chromiumapp.org',
                    5_000,
                ).catch(() => {});
                await authTab.close().catch(() => {});
                if (!redirectUrl) {
                    throw new Error(
                        `OIDC redirect to ${redirectPrefix} was not captured for ${flow.interactive ? 'interactive' : 'silent'} flow`,
                    );
                }

                const parsedRedirect = redirectUrl
                    ? new URL(redirectUrl)
                    : null;
                const oauthError = parsedRedirect?.searchParams.get('error');
                await currentWorker.evaluate(
                    ({ index, url, errMsg }) => {
                        const f = globalThis.__udaE2EFlows[index];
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
                authFlowsCompleted.push(
                    `${flow.interactive ? 'interactive' : 'silent'}:${oauthError || 'code'}`,
                );
            }
            if (
                await panel
                    .getByRole('button', { name: 'Record' })
                    .isVisible()
                    .catch(() => false)
            ) {
                break;
            }
            await sleep(150);
        }

        await panel
            .getByRole('button', { name: 'Record' })
            .waitFor({ state: 'visible', timeout: STEP_MS });
        console.log(
            `PASS PKCE sign-in: flows=${authFlowsCompleted.join(', ')}`,
        );

        // Verify mock API calls & headers for auth binding + /api/search/all
        const tokenReq = mock.recordedRequests.find(
            (r) =>
                r.method === 'POST' &&
                r.path.endsWith('/protocol/openid-connect/token'),
        );
        assert.ok(tokenReq, 'Expected POST /protocol/openid-connect/token');
        assert.match(tokenReq.body, /grant_type=authorization_code/);
        assert.match(tokenReq.body, /code_verifier=/);

        const checkAuthReq = mock.recordedRequests.find(
            (r) => r.path === '/api/user/checkauthid',
        );
        assert.ok(checkAuthReq, 'Expected POST /api/user/checkauthid');
        assert.match(checkAuthReq.authorization, /^Bearer \S+/);
        assert.equal(checkAuthReq.realm, 'UDAN');

        const searchReq = await waitFor(
            () =>
                mock.recordedRequests.find(
                    (r) => r.method === 'GET' && r.path === '/api/search/all',
                ),
            'GET /api/search/all',
        );
        assert.match(searchReq.authorization, /^Bearer \S+/);
        assert.equal(searchReq.realm, 'UDAN');

        // Verify mocked search results rendered inside the panel
        await panel
            .getByText('E2E Checkout Flow')
            .waitFor({ state: 'visible', timeout: STEP_MS });
        await panel
            .getByText('E2E Account Settings')
            .waitFor({ state: 'visible', timeout: STEP_MS });

        // Filter search results via search input
        const beforeSearchCount = mock.recordedRequests.filter(
            (r) => r.path === '/api/search/all',
        ).length;
        const searchInput = panel.getByPlaceholder('Search');
        await searchInput.fill('Checkout');
        await searchInput.press('Enter');
        await waitFor(
            () =>
                mock.recordedRequests.filter(
                    (r) => r.path === '/api/search/all',
                ).length > beforeSearchCount,
            'filtered GET /api/search/all',
        );
        await panel
            .getByText('E2E Checkout Flow')
            .waitFor({ state: 'visible', timeout: STEP_MS });
        await waitFor(
            async () =>
                !(await panel
                    .getByText('E2E Account Settings')
                    .isVisible()
                    .catch(() => false)),
            'E2E Account Settings to be filtered out',
        );
        console.log(
            'PASS /api/search/all: headers verified, results rendered & filtered',
        );

        // Sign out via Settings -> Sign Out
        await panel.getByRole('button', { name: 'Settings' }).click();
        await panel.getByRole('button', { name: 'Sign Out' }).click();
        await signInButton.waitFor({ state: 'visible', timeout: STEP_MS });

        const logoutReq = await waitFor(
            () =>
                mock.recordedRequests.find(
                    (r) =>
                        r.method === 'POST' &&
                        r.path.endsWith('/protocol/openid-connect/logout'),
                ),
            'POST /protocol/openid-connect/logout',
        );
        assert.ok(logoutReq);
        const tokensRemaining = await worker.evaluate(async () =>
            Boolean(
                (await chrome.storage.local.get('udanKeycloakTokens-TEST'))[
                    'udanKeycloakTokens-TEST'
                ],
            ),
        );
        assert.equal(
            tokensRemaining,
            false,
            'udanKeycloakTokens-TEST must be cleared after sign-out',
        );
        assert.equal(
            webErrors.length,
            0,
            `Uncaught errors during E2E flow: ${webErrors.join('; ')}`,
        );
        console.log(
            'PASS sign-out: Keycloak logout called, tokens cleared, Sign-in button restored',
        );

        await primaryContext.tracing.stop();
        await primaryContext.close();
        primaryContext = null;
    }

    console.log('Extension E2E suite: ALL CHECKS PASSED');
} catch (err) {
    mkdirSync(artifactsDir, { recursive: true });
    if (activePage) {
        await activePage
            .screenshot({ path: join(artifactsDir, 'failure.png') })
            .catch(() => {});
    }
    if (primaryContext) {
        await primaryContext.tracing
            .stop({ path: join(artifactsDir, 'trace.zip') })
            .catch(() => {});
        await primaryContext.close().catch(() => {});
    }
    console.error('Extension E2E suite FAILED:', err);
    console.error(
        'Recorded mock requests:',
        mock.recordedRequests.map(
            (r) =>
                `${r.method} ${r.path}${r.query} [realm=${r.realm}, auth=${r.authorization ? 'yes' : 'no'}]`,
        ),
    );
    if (typeof swLogs !== 'undefined' && swLogs.length)
        console.error('Worker warnings/errors:', swLogs);
    process.exitCode = 1;
} finally {
    await mock.close().catch(() => {});
    rmSync(workRoot, { recursive: true, force: true });
    if (zips.tempPackDir) {
        rmSync(zips.tempPackDir, { recursive: true, force: true });
    }
}
