// Load order of the hosted bundle `src/InjectSDK.ts` (webpack entry `UDALoad`).
// `AuthService` must load before `main`, and neither may load when the browser check or the screen
// check fails. `tests/helpers/injectSdkStubs-loader.mjs` replaces both modules with recording stubs;
// the SDK's `checkBrowser` / `checkScreenSize` are stubbed at the SDK boundary.
import { register } from 'node:module';
import {
    registerUiLoaders,
    installJsdomEnv,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
register('../helpers/injectSdkStubs-loader.mjs', import.meta.url);
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

declare global {
    /** Written by the stubs of `injectSdkStubs-loader.mjs`; the test sets it before each run. */
    var __udaInjectSdkLog: string[];
}

const boundary = await import('../helpers/sdkBoundary.ts');
const { impl } = boundary;

let runs = 0;

const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Loads src/InjectSDK.ts once and returns what loaded. Loading a module is asynchronous (the
 * loader hooks run off-thread), so it waits until `expected` entries are logged (at most 2 s), or,
 * when `expected` is 0, a fixed 100 ms in which nothing may load (the positive test shows that a
 * load takes far less).
 */
async function loadInjectSdk(
    options: { enableUDAPlugin?: boolean; screen?: object } = {},
    expected = 0,
): Promise<string[]> {
    impl.checkBrowser = () => ({
        enableUDAPlugin: options.enableUDAPlugin ?? true,
        udaBrowserVar: undefined,
        udaIdentifiedBrowser: { name: 'Test browser' },
    });
    impl.checkScreenSize = () =>
        options.screen ?? { enablePluginForScreen: true };
    globalThis.__udaInjectSdkLog = [];
    await import(`../../src/InjectSDK.ts?run=${++runs}`);
    if (expected === 0) {
        await sleep(100);
    } else {
        for (let i = 0; i < 200; i++) {
            if (globalThis.__udaInjectSdkLog.length >= expected) break;
            await sleep(10);
        }
        // Let a `main` that loaded too early show up in the log before it is read.
        await sleep(20);
    }
    return globalThis.__udaInjectSdkLog;
}

beforeEach(() => {
    boundary.resetBoundary();
    document.body.innerHTML = '';
    window.sessionStorage.clear();
    delete (globalThis as { isUDASdk?: boolean }).isUDASdk;
});
after(() => {
    assert.deepEqual(
        env.blockedRequests,
        [],
        'no fetch or XMLHttpRequest may leave the process',
    );
    env.teardown();
});

test('UDALoad: AuthService loads, and finishes, before main', async () => {
    const log = await loadInjectSdk({}, 3);

    assert.deepEqual(log, ['AuthService:start', 'AuthService:end', 'main']);
    assert.equal(globalThis.isUDASdk, true);
});

test('UDALoad: neither AuthService nor main loads when the browser check fails', async () => {
    const log = await loadInjectSdk({ enableUDAPlugin: false });

    assert.deepEqual(log, []);
    // The flag is set before the checks run, as before.
    assert.equal(globalThis.isUDASdk, true);
});

test('UDALoad: neither AuthService nor main loads when the screen check fails', async () => {
    const log = await loadInjectSdk({
        screen: {
            enablePluginForScreen: false,
            message: 'The screen is too small for UDAN.',
        },
    });

    assert.deepEqual(log, []);
    assert.ok(
        document.getElementById('udan-screen-alert-root'),
        'the disabled banner is shown',
    );
    assert.equal(globalThis.isUDASdk, true);
});
