// Behaviour tests of the content script `src/ExtensionSDK.ts`, loaded unchanged in the jsdom window.
// The SDK's `checkBrowser` / `checkScreenSize` are stubbed at the SDK boundary and
// `chrome.runtime.sendMessage` is a recording double. Each test dispatches the page events the file
// listens for and asserts the message the worker receives and the event that goes back to the page.
// Page events are untrusted: a sign-in needs a trusted click on the panel. jsdom cannot make a
// trusted event (`isTrusted` is false for each dispatched event), so a test calls the click
// listener that the content script put on `window` with a plain object (`panelClick`). The clock
// of `Date` is a fake one (`mock.timers`): the 2-second window never waits.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after, afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { assertAbsent } from '../helpers/domAssert.ts';

const boundary = await import('../helpers/sdkBoundary.ts');
const { impl } = boundary;

type Message = Record<string, any>;

/** What the click listener of the content script reads from a click. */
interface PlainClick {
    isTrusted: boolean;
    composedPath: () => unknown[];
}

interface Loaded {
    sent: Message[];
    /** The page event types that the content script listens to on `document`. */
    listensTo: string[];
    /** A click as the browser gives it to the listener on `window`, with this path. */
    click: (click: PlainClick) => void;
    /** A trusted click on the panel (`#udan-react-root` is on the path). */
    panelClick: () => void;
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
    document.addEventListener = ((
        type: string,
        listener: EventListenerOrEventListenerObject,
        opts?: boolean | AddEventListenerOptions,
    ) => {
        added.push([type, listener]);
        return realAdd(type, listener, opts);
    }) as typeof document.addEventListener;
    // The click listeners that the file adds to `window`, in the capture phase.
    const clickListeners: Array<(click: PlainClick) => void> = [];
    const windowAdded: Array<
        [string, EventListenerOrEventListenerObject, boolean]
    > = [];
    const realWindowAdd = window.addEventListener.bind(window);
    window.addEventListener = ((
        type: string,
        listener: EventListenerOrEventListenerObject,
        opts?: boolean | AddEventListenerOptions,
    ) => {
        const capture = typeof opts === 'object' ? !!opts.capture : !!opts;
        windowAdded.push([type, listener, capture]);
        if (type === 'click' && typeof listener === 'function')
            // The listener reads only `isTrusted` and `composedPath()`; a plain object has both.
            clickListeners.push(listener as unknown as (c: PlainClick) => void);
        return realWindowAdd(type, listener, opts);
    }) as typeof window.addEventListener;
    try {
        await import(`../../src/ExtensionSDK.ts?run=${++runs}`);
    } finally {
        document.addEventListener = realAdd as typeof document.addEventListener;
        window.addEventListener =
            realWindowAdd as typeof window.addEventListener;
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
        for (const [type, listener, capture] of windowAdded)
            window.removeEventListener(type, listener, capture);
    };
    disposers.push(dispose);

    const click = (plain: PlainClick) =>
        clickListeners.forEach((listener) => listener(plain));
    return {
        sent,
        listensTo: added.map(([type]) => type),
        click,
        panelClick: () =>
            click({
                isTrusted: true,
                composedPath: () => [
                    { id: 'udan-sign-in-button' },
                    { id: 'udan-react-root' },
                    { id: 'udan-root' },
                ],
            }),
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

/** The fake clock of `Date`: a test moves it with `mock.timers.tick(ms)`. */
const CLOCK_START = 1_000_000;

beforeEach(() => {
    boundary.resetBoundary();
    document.documentElement.removeAttribute('data-udan-extension');
    document.body.innerHTML = '';
    window.sessionStorage.clear();
    mock.timers.enable({ apis: ['Date'], now: CLOCK_START });
});
afterEach(() => {
    while (disposers.length) disposers.pop()!();
    mock.timers.reset();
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

    script.panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    script.panelClick();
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

        script.panelClick();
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
    failed.panelClick();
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
    reloaded.panelClick();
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
    thrown.panelClick();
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

test('UDADebugSetEvent: nothing listens to it and nothing is forwarded', async () => {
    const script = await loadContentScript();

    assert.ok(
        !script.listensTo.includes('UDADebugSetEvent'),
        'no listener for the removed event',
    );
    pageSends('UDADebugSetEvent', {
        data: { action: 'UDASetDebug', value: 2 },
    });
    pageSends('UDADebugSetEvent', {
        data: { action: 'UDASignIn', value: 'UDASignIn' },
    });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, []);
});

test('UDAGetNewToken: forwards the request as action and data', async () => {
    const script = await loadContentScript();

    pageSends('UDAGetNewToken', { data: 'UDAGetNewToken' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDAGetNewToken', data: 'UDAGetNewToken' },
    ]);
});

test('UDAGetNewToken: the action is fixed, whatever the page sends', async () => {
    const script = await loadContentScript();

    pageSends('UDAGetNewToken', { data: 'UDASignIn' });
    pageSends('UDAGetNewToken', { data: 'createSession' });
    pageSends('UDAGetNewToken', { data: { action: 'UDASignInKeycloak' } });
    pageSends('UDAGetNewToken');
    await settle();

    const fixed = { action: 'UDAGetNewToken', data: 'UDAGetNewToken' };
    assert.deepEqual(script.sent, [fixed, fixed, fixed, fixed]);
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

test('CreateUDASessionData: the action is always createSession, whatever the page sends', async () => {
    const script = await loadContentScript();
    const session = { sessionKey: 'SK', authenticated: true };

    for (const action of ['UDASignIn', 'UDASignInKeycloak', 'UDASetDebug', 5])
        pageSends('CreateUDASessionData', { action, data: session });
    pageSends('CreateUDASessionData', { data: session });
    await settle();

    assert.deepEqual(
        script.sent,
        Array.from({ length: 5 }, () => ({
            action: 'createSession',
            data: session,
        })),
    );
    assert.deepEqual(script.pageEvents.seen, []);
});

test('CreateUDASessionData: a session without authData.token passes the check', async () => {
    const script = await loadContentScript();
    const chromeIdentity = {
        sessionKey: 'SK',
        authenticated: true,
        authenticationSource: 'google',
        authData: { id: 'u1', email: 'user@example.test' },
    };
    const signedOut = {
        sessionKey: null,
        authenticated: false,
        authenticationSource: null,
        authData: { id: null, email: null, token: null },
        csp: {},
    };

    pageSends('CreateUDASessionData', { data: chromeIdentity });
    pageSends('CreateUDASessionData', { data: signedOut });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'createSession', data: chromeIdentity },
        { action: 'createSession', data: signedOut },
    ]);
});

test('CreateUDASessionData: a session of a wrong shape is dropped', async () => {
    const script = await loadContentScript();
    const cycle: Record<string, unknown> = { sessionKey: 'SK' };
    cycle.self = cycle;

    for (const data of [
        'text',
        5,
        null,
        [],
        { sessionKey: 5 },
        { authenticated: 'yes' },
        { authData: 'token' },
        { authData: { token: 5 } },
        cycle,
    ])
        pageSends('CreateUDASessionData', { action: 'createSession', data });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, []);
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
    pageSends('UDAGetNewToken', { data: 'UDAGetNewToken' });
    pageSends('CreateUDASessionData', {
        action: 'createSession',
        data: { sessionKey: 'SK' },
    });
    pageSends('UDARequestAccessToken');
    script.panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();

    assert.deepEqual(script.sent, [
        {
            action: 'getusersessiondata',
            data: 'getusersessiondata',
            pageEnvironment: 'TEST',
        },
        {
            action: 'UDAGetNewToken',
            data: 'UDAGetNewToken',
            pageEnvironment: 'TEST',
        },
        {
            action: 'createSession',
            data: { sessionKey: 'SK' },
            pageEnvironment: 'TEST',
        },
        { action: 'UDARenewAccessToken', pageEnvironment: 'TEST' },
        { action: 'UDASignIn', data: 'UDASignIn', pageEnvironment: 'TEST' },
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

test('UDAPageEnvironment: TEST and PROD are kept, an empty value clears, another value is dropped', async () => {
    const script = await loadContentScript();
    const ask = async () => {
        script.sent.length = 0;
        pageSends('RequestUDASessionData', { data: 'getusersessiondata' });
        await settle();
        return script.sent[0]?.pageEnvironment;
    };

    assert.equal(await ask(), undefined);
    pageSends('UDAPageEnvironment', { data: 'TEST' });
    assert.equal(await ask(), 'TEST');
    pageSends('UDAPageEnvironment', { data: 'PROD' });
    assert.equal(await ask(), 'PROD');
    for (const other of ['DEV', 'test', ' PROD', 5, {}, ['TEST']]) {
        pageSends('UDAPageEnvironment', { data: other });
        assert.equal(await ask(), 'PROD', `another value ${String(other)}`);
    }
    pageSends('UDAPageEnvironment', { data: '' });
    assert.equal(await ask(), undefined);
    pageSends('UDAPageEnvironment', { data: 'TEST' });
    pageSends('UDAPageEnvironment', { data: null });
    assert.equal(await ask(), undefined);
});

// ── page events are untrusted ──────────────────────────────────────────────

const SIGN_IN_ACTIONS = ['UDASignIn', 'UDASignInKeycloak'];
const SIGNIN_FAILED = {
    type: 'UDAAlertMessageData',
    detail: { data: 'signin-failed' },
};

test('sign-in: a request without any click sends nothing and gives the page signin-failed', async () => {
    const script = await loadContentScript();

    for (const data of SIGN_IN_ACTIONS)
        pageSends('RequestUDASessionData', { data });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED, SIGNIN_FAILED]);
});

test('sign-in: a click that a page script dispatched is not trusted', async () => {
    const script = await loadContentScript();
    document.body.innerHTML =
        '<div id="udan-react-root"><button id="fake">Sign in</button></div>';
    const button = document.getElementById('fake');
    assert.ok(button);

    // jsdom (like a browser) makes `isTrusted` false for each dispatched event.
    button.dispatchEvent(
        new MouseEvent('click', { bubbles: true, composed: true }),
    );
    button.click();
    window.dispatchEvent(new MouseEvent('click', { composed: true }));
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED]);
});

test('sign-in: a trusted click on the page, outside the panel, sends nothing', async () => {
    const script = await loadContentScript();

    script.click({
        isTrusted: true,
        composedPath: () => [{ id: 'host-page-button' }, { id: 'body' }],
    });
    script.click({ isTrusted: true, composedPath: () => [] });
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED]);
});

test('sign-in: an untrusted click on the panel path sends nothing', async () => {
    const script = await loadContentScript();

    script.click({
        isTrusted: false,
        composedPath: () => [{ id: 'udan-react-root' }],
    });
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED]);
});

test('sign-in: an old click (more than 2 seconds) sends nothing; one at the limit still works', async () => {
    const script = await loadContentScript();

    script.panelClick();
    mock.timers.tick(2001);
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED]);

    script.panelClick();
    mock.timers.tick(2000);
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(script.sent, [{ action: 'UDASignIn', data: 'UDASignIn' }]);
});

test('sign-in: a click that came after an old one is the one that counts', async () => {
    const script = await loadContentScript();

    script.panelClick();
    mock.timers.tick(5000);
    script.panelClick();
    mock.timers.tick(500);
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDASignInKeycloak', data: 'UDASignInKeycloak' },
    ]);
    assert.deepEqual(script.pageEvents.seen, []);
});

test('sign-in: one trusted click on the panel allows exactly one request', async () => {
    const script = await loadContentScript();

    script.panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();

    assert.deepEqual(script.sent, [{ action: 'UDASignIn', data: 'UDASignIn' }]);
    assert.deepEqual(script.pageEvents.seen, [SIGNIN_FAILED, SIGNIN_FAILED]);

    // A new click allows a new request.
    script.panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();
    assert.deepEqual(script.sent, [
        { action: 'UDASignIn', data: 'UDASignIn' },
        { action: 'UDASignInKeycloak', data: 'UDASignInKeycloak' },
    ]);
});

test('sign-in: a click does not open the other requests, and they need no click', async () => {
    const script = await loadContentScript();

    pageSends('RequestUDASessionData', { data: 'getusersessiondata' });
    pageSends('RequestUDASessionData', { data: 'UDAGetNewToken' });
    pageSends('RequestUDASessionData', { data: 'UDASignOut' });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'getusersessiondata', data: 'getusersessiondata' },
        { action: 'UDAGetNewToken', data: 'UDAGetNewToken' },
        { action: 'UDASignOut', data: 'UDASignOut' },
    ]);
    assert.deepEqual(script.pageEvents.seen, []);
});

test('RequestUDASessionData: an action other than the five is dropped, with no alert', async () => {
    const script = await loadContentScript();
    script.panelClick();

    for (const data of [
        'createSession',
        'UDARenewAccessToken',
        'UDAGetEnvironment',
        'authtenicate',
        'UDASetDebug',
        'constructor',
        '__proto__',
        'UDASignIn ',
        '',
        7,
        null,
        { action: 'UDASignIn' },
        ['UDASignIn'],
    ])
        pageSends('RequestUDASessionData', { data });
    await settle();

    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, []);

    // The click was not used up by the dropped events.
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.deepEqual(script.sent, [{ action: 'UDASignIn', data: 'UDASignIn' }]);
});

test('each other page event cannot carry another action', async () => {
    const script = await loadContentScript();
    script.respond(() => Promise.resolve({ accessToken: null }));
    script.panelClick();
    const evil = { action: 'UDASignIn', data: 'UDASignInKeycloak' };

    pageSends('UDAGetEnvironment', evil);
    pageSends('UDARequestAccessToken', evil);
    pageSends('UDAPageEnvironment', evil);
    pageSends('UDAGetNewToken', evil);
    pageSends('CreateUDASessionData', { action: 'UDASignIn', data: {} });
    await settle();

    assert.deepEqual(script.sent, [
        { action: 'UDAGetEnvironment' },
        { action: 'UDARenewAccessToken' },
        { action: 'UDAGetNewToken', data: 'UDAGetNewToken' },
        { action: 'createSession', data: {} },
    ]);
});

test('wrong shapes: a missing detail, a missing data and a throwing getter are dropped with no exception', async () => {
    const script = await loadContentScript();
    script.panelClick();
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
        errors.push(event.error ?? event.message);
        event.preventDefault();
    };
    window.addEventListener('error', onError);
    const quiet = console.error;
    console.error = () => {};

    const throwingDetail = (type: string) => {
        const event = new CustomEvent(type);
        Object.defineProperty(event, 'detail', {
            get() {
                throw new Error('detail getter');
            },
        });
        return event;
    };
    const throwingData = (type: string) => {
        const detail = {};
        Object.defineProperty(detail, 'data', {
            get() {
                throw new Error('data getter');
            },
        });
        return new CustomEvent(type, { detail });
    };
    try {
        for (const type of [
            'RequestUDASessionData',
            'CreateUDASessionData',
            'UDAPageEnvironment',
        ]) {
            document.dispatchEvent(new CustomEvent(type));
            document.dispatchEvent(new CustomEvent(type, { detail: null }));
            document.dispatchEvent(new CustomEvent(type, { detail: 'text' }));
            document.dispatchEvent(new CustomEvent(type, { detail: {} }));
            document.dispatchEvent(throwingDetail(type));
            document.dispatchEvent(throwingData(type));
        }
        await settle();
    } finally {
        window.removeEventListener('error', onError);
        console.error = quiet;
    }

    assert.deepEqual(errors, [], 'no listener threw');
    assert.deepEqual(script.sent, []);
    assert.deepEqual(script.pageEvents.seen, []);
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
