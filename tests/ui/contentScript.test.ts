// Behaviour tests of the content script `src/ExtensionSDK.ts`, loaded unchanged in the jsdom window.
// The SDK's `checkBrowser` / `checkScreenSize` are stubbed at the SDK boundary and
// `chrome.runtime.sendMessage` is a recording double. Each test dispatches the page events the file
// listens for and asserts the message the worker receives and the event that goes back to the page.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent } from '../helpers/domAssert.ts';

const boundary = await import('../helpers/sdkBoundary.ts');
const { impl } = boundary;

type Message = Record<string, any>;

interface Loaded {
    sent: Message[];
    /** What the worker answers to the next messages: a value, or a function of the message. */
    respond: (answer: (message: Message) => any) => void;
    /** The listener the content script put on `chrome.runtime.onMessage` (messages from the worker). */
    fromWorker: (request: Message) => void;
    pageEvents: ReturnType<typeof captureDocumentEvents>;
    dispose: () => void;
}

let runs = 0;
const disposers: Array<() => void> = [];

/** Loads src/ExtensionSDK.ts once, with a fake chrome.runtime, and returns handles to drive it. */
async function loadContentScript(
    options: { enableUDAPlugin?: boolean; screen?: any } = {},
): Promise<Loaded> {
    const sent: Message[] = [];
    let answer: (message: Message) => any = () => ({ success: true });
    const workerListeners: Array<(request: Message) => void> = [];
    const fakeChrome = {
        runtime: {
            getURL: (path: string) =>
                `chrome-extension://test-extension/${path}`,
            sendMessage: (message: Message) => {
                sent.push(message);
                return answer(message);
            },
            onMessage: {
                addListener: (fn: (request: Message) => void) =>
                    workerListeners.push(fn),
            },
        },
    };
    impl.checkBrowser = () => ({
        enableUDAPlugin: options.enableUDAPlugin ?? true,
        udaBrowserVar: fakeChrome,
        udaIdentifiedBrowser: { name: 'Test browser' },
    });
    impl.checkScreenSize = () =>
        options.screen ?? { enablePluginForScreen: true };

    // Every page listener the file adds is removed again by dispose().
    const added: Array<[string, EventListenerOrEventListenerObject]> = [];
    const realAdd = document.addEventListener.bind(document);
    document.addEventListener = ((type: string, listener: any, opts?: any) => {
        added.push([type, listener]);
        return realAdd(type, listener, opts);
    }) as typeof document.addEventListener;
    try {
        await import(`../../src/ExtensionSDK.ts?run=${++runs}`);
    } finally {
        document.addEventListener = realAdd as typeof document.addEventListener;
    }

    const pageEvents = captureDocumentEvents([
        'UDAEnvironmentData',
        'UDAAccessTokenData',
        'UDAAlertMessageData',
        'UDAUserSessionData',
        'UDAAuthenticatedUserSessionData',
    ]);
    const dispose = () => {
        pageEvents.stop();
        for (const [type, listener] of added)
            document.removeEventListener(type, listener);
    };
    disposers.push(dispose);

    return {
        sent,
        respond: (fn) => {
            answer = fn;
        },
        fromWorker: (request) => workerListeners.forEach((fn) => fn(request)),
        pageEvents,
        dispose,
    };
}

/** What the page does: dispatch one of the events the content script listens for. */
const pageSends = (type: string, detail?: unknown) =>
    document.dispatchEvent(new CustomEvent(type, { detail }));
/** Lets the promise chains of the content script run to the end. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

beforeEach(() => {
    boundary.resetBoundary();
    document.documentElement.removeAttribute('data-udan-extension');
    document.body.innerHTML = '';
    window.sessionStorage.clear();
});
afterEach(() => {
    while (disposers.length) disposers.pop()!();
});
after(() => {
    assert.deepEqual(
        env.blockedRequests,
        [],
        'no fetch or XMLHttpRequest may leave the process',
    );
    env.teardown();
});

// ── start-up ───────────────────────────────────────────────────────────────

test('start-up: marks the page as an extension load and injects the page script from the extension', async () => {
    await loadContentScript();

    assert.equal(
        document.documentElement.getAttribute('data-udan-extension'),
        '1',
    );
    const script = document.body.querySelector('script');
    assert.ok(script, 'a script element was added');
    assert.equal(
        script.getAttribute('src'),
        'chrome-extension://test-extension/assets/UDASdk.js',
    );
});

test('start-up: a browser that is not supported gets nothing: no marker, no script, no listeners', async () => {
    const script = await loadContentScript({ enableUDAPlugin: false });

    assert.equal(
        document.documentElement.hasAttribute('data-udan-extension'),
        false,
    );
    assertAbsent(document.body.querySelector('script'));
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(script.sent, []);
});

test('start-up: a screen that is too small shows the disabled banner and starts nothing else', async () => {
    const script = await loadContentScript({
        screen: {
            enablePluginForScreen: false,
            message: 'The screen is too small for UDAN.',
        },
    });

    const host = document.getElementById('udan-screen-alert-root');
    assert.ok(host, 'the banner host is in the page');
    assert.match(
        host.shadowRoot!.textContent ?? '',
        /The screen is too small for UDAN\./,
    );
    assert.equal(
        document.documentElement.hasAttribute('data-udan-extension'),
        false,
    );
    assertAbsent(document.body.querySelector('script'));
    pageSends('UDAGetEnvironment');
    await settle();
    assert.deepEqual(script.sent, []);
});

// ── RequestUDASessionData ──────────────────────────────────────────────────

test('RequestUDASessionData: forwards the action and its data to the worker', async () => {
    const script = await loadContentScript();

    pageSends('RequestUDASessionData', { data: 'getusersessiondata' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'getusersessiondata', data: 'getusersessiondata' },
    ]);
    assert.deepEqual(script.pageEvents.seen, []);
});

test('RequestUDASessionData: a sign-in that the worker accepts sends no alert', async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.resolve({ success: true }));

    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDASignIn', data: 'UDASignIn' },
        { action: 'UDASignInKeycloak', data: 'UDASignInKeycloak' },
    ]);
    assert.deepEqual(script.pageEvents.seen, []);
});

test("RequestUDASessionData: a sign-in the worker refuses or does not answer tells the page 'signin-failed'", async () => {
    for (const reply of [{ success: false }, undefined, null]) {
        const script = await loadContentScript();
        script.respond(() => Promise.resolve(reply));

        pageSends('RequestUDASessionData', { data: 'UDASignIn' });
        await settle();

        assert.deepEqual(
            script.pageEvents.seen,
            [
                {
                    type: 'UDAAlertMessageData',
                    detail: { data: 'signin-failed' },
                },
            ],
            `reply ${JSON.stringify(reply)}`,
        );
        script.dispose();
    }
});

test("RequestUDASessionData: a worker error tells the page 'signin-failed', a reloaded extension 'signin-reload'", async () => {
    const failed = await loadContentScript();
    failed.respond(() => Promise.reject(new Error('worker crashed')));
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(failed.pageEvents.seen, [
        { type: 'UDAAlertMessageData', detail: { data: 'signin-failed' } },
    ]);
    failed.dispose();

    const reloaded = await loadContentScript();
    reloaded.respond(() =>
        Promise.reject(new Error('Extension context invalidated.')),
    );
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();
    assert.deepEqual(reloaded.pageEvents.seen, [
        { type: 'UDAAlertMessageData', detail: { data: 'signin-reload' } },
    ]);
    reloaded.dispose();

    const thrown = await loadContentScript();
    thrown.respond(() => {
        throw new Error('Extension context invalidated.');
    });
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(thrown.pageEvents.seen, [
        { type: 'UDAAlertMessageData', detail: { data: 'signin-reload' } },
    ]);
});

test('RequestUDASessionData: other requests that fail send no alert', async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.reject(new Error('worker crashed')));

    pageSends('RequestUDASessionData', { data: 'UDASignOut' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDASignOut', data: 'UDASignOut' },
    ]);
    assert.deepEqual(script.pageEvents.seen, []);
});

// ── the other page events ──────────────────────────────────────────────────

test('UDADebugSetEvent: forwards the action and the value', async () => {
    const script = await loadContentScript();

    pageSends('UDADebugSetEvent', {
        data: { action: 'UDASetDebug', value: 2 },
    });
    await settle();

    assert.deepEqual(script.sent, [{ action: 'UDASetDebug', data: 2 }]);
});

test('UDAGetNewToken: forwards the request as action and data', async () => {
    const script = await loadContentScript();

    pageSends('UDAGetNewToken', { data: 'UDAGetNewToken' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDAGetNewToken', data: 'UDAGetNewToken' },
    ]);
});

test('CreateUDASessionData: forwards the session the page created', async () => {
    const script = await loadContentScript();
    const session = { sessionKey: 'SK', authenticated: true };

    pageSends('CreateUDASessionData', {
        action: 'createSession',
        data: session,
    });
    await settle();

    assert.deepEqual(script.sent, [{ action: 'createSession', data: session }]);
});

test('UDAGetEnvironment: asks the worker and answers the page with UDAEnvironmentData', async () => {
    const script = await loadContentScript();
    script.respond(() =>
        Promise.resolve({ environment: 'TEST', source: 'stamp' }),
    );

    pageSends('UDAGetEnvironment');
    await settle();

    assert.deepEqual(script.sent, [{ action: 'UDAGetEnvironment' }]);
    assert.deepEqual(script.pageEvents.seen, [
        {
            type: 'UDAEnvironmentData',
            detail: { data: { environment: 'TEST', source: 'stamp' } },
        },
    ]);
});

test('UDAGetEnvironment: when the worker fails the page gets null', async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.reject(new Error('no worker')));

    pageSends('UDAGetEnvironment');
    await settle();

    assert.deepEqual(script.pageEvents.seen, [
        { type: 'UDAEnvironmentData', detail: { data: null } },
    ]);
});

test('UDARequestAccessToken: asks the worker for a new access token and gives it to the page', async () => {
    const script = await loadContentScript();
    const accessToken = { token: 'tok', expiresAt: 1234 };
    script.respond(() => Promise.resolve({ accessToken }));

    pageSends('UDARequestAccessToken');
    await settle();

    assert.deepEqual(script.sent, [{ action: 'UDARenewAccessToken' }]);
    assert.deepEqual(script.pageEvents.seen, [
        { type: 'UDAAccessTokenData', detail: { data: accessToken } },
    ]);
});

test('UDARequestAccessToken: no token in the answer, or a worker failure, gives the page null', async () => {
    const empty = await loadContentScript();
    empty.respond(() => Promise.resolve({}));
    pageSends('UDARequestAccessToken');
    await settle();
    assert.deepEqual(empty.pageEvents.seen, [
        { type: 'UDAAccessTokenData', detail: { data: null } },
    ]);
    empty.dispose();

    const failing = await loadContentScript();
    failing.respond(() => Promise.reject(new Error('no worker')));
    pageSends('UDARequestAccessToken');
    await settle();
    assert.deepEqual(failing.pageEvents.seen, [
        { type: 'UDAAccessTokenData', detail: { data: null } },
    ]);
});

test("UDAPageEnvironment: the page's environment goes with every later message to the worker", async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.resolve({ accessToken: null }));

    pageSends('UDAPageEnvironment', { data: 'TEST' });
    pageSends('RequestUDASessionData', { data: 'getusersessiondata' });
    pageSends('UDADebugSetEvent', {
        data: { action: 'UDASetDebug', value: 1 },
    });
    pageSends('UDAGetNewToken', { data: 'UDAGetNewToken' });
    pageSends('CreateUDASessionData', {
        action: 'createSession',
        data: { a: 1 },
    });
    pageSends('UDARequestAccessToken');
    await settle();

    assert.deepEqual(script.sent, [
        {
            action: 'getusersessiondata',
            data: 'getusersessiondata',
            pageEnvironment: 'TEST',
        },
        { action: 'UDASetDebug', data: 1, pageEnvironment: 'TEST' },
        {
            action: 'UDAGetNewToken',
            data: 'UDAGetNewToken',
            pageEnvironment: 'TEST',
        },
        { action: 'createSession', data: { a: 1 }, pageEnvironment: 'TEST' },
        { action: 'UDARenewAccessToken', pageEnvironment: 'TEST' },
    ]);
});

test('UDAPageEnvironment: the environment question carries none, and an empty value clears it', async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.resolve({ environment: 'PROD' }));

    pageSends('UDAPageEnvironment', { data: 'TEST' });
    pageSends('UDAGetEnvironment');
    pageSends('UDAPageEnvironment', { data: '' });
    pageSends('RequestUDASessionData', { data: 'getusersessiondata' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDAGetEnvironment' },
        { action: 'getusersessiondata', data: 'getusersessiondata' },
    ]);
});

// ── messages from the worker to the page ───────────────────────────────────

test('worker messages: sessions and alerts are passed to the page as events', async () => {
    const script = await loadContentScript();

    script.fromWorker({
        action: 'UDAUserSessionData',
        data: { sessionKey: 'A' },
    });
    script.fromWorker({
        action: 'UDAAuthenticatedUserSessionData',
        data: { sessionKey: 'B' },
    });
    script.fromWorker({
        action: 'UDAAlertMessageData',
        data: 'session-expired',
    });

    assert.deepEqual(script.pageEvents.seen, [
        { type: 'UDAUserSessionData', detail: { data: { sessionKey: 'A' } } },
        {
            type: 'UDAAuthenticatedUserSessionData',
            detail: { data: { sessionKey: 'B' } },
        },
        { type: 'UDAAlertMessageData', detail: { data: 'session-expired' } },
    ]);
});

test('worker messages: an environment change reaches the page as UDAEnvironmentData; unknown messages are ignored', async () => {
    const script = await loadContentScript();

    script.fromWorker({
        action: 'UDAEnvironmentChanged',
        data: { environment: 'PROD', source: 'options' },
    });
    script.fromWorker({ action: 'SomethingElse', data: 1 });

    assert.deepEqual(script.pageEvents.seen, [
        {
            type: 'UDAEnvironmentData',
            detail: { data: { environment: 'PROD', source: 'options' } },
        },
    ]);
});
