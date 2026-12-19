// The content script `src/ExtensionSDK.ts` loaded once, under its own path (no query), so that the
// coverage report counts the lines these tests run. `tests/ui/contentScript.test.ts` loads it many
// times with a `?run=` query to get a fresh copy for each case; this file drives one copy through
// each page event and each message from the worker, and checks the message or event that results.
import {
    registerUiLoaders,
    installJsdomEnv,
    captureDocumentEvents,
    silenceConsoleLog,
} from '../helpers/jsdomEnv.ts';
registerUiLoaders();
const env = installJsdomEnv();
silenceConsoleLog();

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const boundary = await import('../helpers/sdkBoundary.ts');
const { impl } = boundary;

type Message = Record<string, any>;

/** What the click listener of the content script reads from a click. */
interface PlainClick {
    isTrusted: boolean;
    composedPath: () => unknown[];
}

const sent: Message[] = [];
let answer: (message: Message) => any = () => ({ success: true });
const workerListeners: Array<(request: Message) => void> = [];
const fakeChrome = {
    runtime: {
        getURL: (path: string) => `chrome-extension://test-extension/${path}`,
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
    enableUDAPlugin: true,
    udaBrowserVar: fakeChrome,
    udaIdentifiedBrowser: { name: 'Test browser' },
});
impl.checkScreenSize = () => ({ enablePluginForScreen: true });

// The click listener that the content script puts on `window`. A sign-in needs a trusted click on
// the panel, and jsdom cannot make a trusted event, so the tests give the listener a plain object.
const clickListeners: Array<(click: PlainClick) => void> = [];
const realWindowAdd = window.addEventListener.bind(window);
window.addEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: boolean | AddEventListenerOptions,
) => {
    if (type === 'click' && typeof listener === 'function')
        clickListeners.push(listener as unknown as (c: PlainClick) => void);
    return realWindowAdd(type, listener, opts);
}) as typeof window.addEventListener;
try {
    await import('../../src/ExtensionSDK.ts');
} finally {
    window.addEventListener = realWindowAdd as typeof window.addEventListener;
}
/** A trusted click on the panel: `#udan-react-root` is on its path. */
const panelClick = () =>
    clickListeners.forEach((listener) =>
        listener({
            isTrusted: true,
            composedPath: () => [{ id: 'udan-react-root' }],
        }),
    );

const pageEvents = captureDocumentEvents([
    'UDAEnvironmentData',
    'UDAAccessTokenData',
    'UDAAlertMessageData',
    'UDAUserSessionData',
    'UDAAuthenticatedUserSessionData',
]);

const pageSends = (type: string, detail?: unknown) =>
    document.dispatchEvent(new CustomEvent(type, { detail }));
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const fromWorker = (request: Message) =>
    workerListeners.forEach((fn) => fn(request));

after(() => {
    pageEvents.stop();
    env.teardown();
});

test('start-up: the page is marked and the page script is added', () => {
    assert.equal(
        document.documentElement.getAttribute('data-udan-extension'),
        '1',
    );
    assert.equal(
        document.body.querySelector('script')?.getAttribute('src'),
        'chrome-extension://test-extension/assets/UDASdk.js',
    );
});

test('the environment of the page is sent with each later message', async () => {
    sent.length = 0;
    answer = () => ({ success: true });
    pageSends('UDAPageEnvironment', { data: 'TEST' });
    panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].pageEnvironment, 'TEST');

    pageSends('UDAPageEnvironment', { data: '' });
    sent.length = 0;
    panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    assert.equal('pageEnvironment' in sent[0], false);
});

test('a sign-in that the worker refuses, or cannot answer, alerts the page', async () => {
    const alerts = () =>
        pageEvents.seen
            .filter((event) => event.type === 'UDAAlertMessageData')
            .map((event) => event.detail?.data);
    const before = alerts().length;

    answer = () => ({ success: false });
    panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignIn' });
    await settle();
    answer = () => {
        throw new Error('Extension context invalidated.');
    };
    panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();
    answer = () => Promise.reject(new Error('worker down'));
    panelClick();
    pageSends('RequestUDASessionData', { data: 'UDASignInKeycloak' });
    await settle();

    assert.equal(alerts().length - before, 3);
    answer = () => ({ success: true });
});

test('the environment request is answered with the worker answer, or null on failure', async () => {
    const received = () =>
        pageEvents.seen
            .filter((event) => event.type === 'UDAEnvironmentData')
            .map((event) => event.detail?.data);
    const before = received().length;
    answer = () => ({ environment: 'TEST', source: 'default' });
    pageSends('UDAGetEnvironment');
    await settle();
    answer = () => Promise.reject(new Error('worker down'));
    pageSends('UDAGetEnvironment');
    await settle();
    const added = received().slice(before);
    assert.deepEqual(added, [{ environment: 'TEST', source: 'default' }, null]);
    answer = () => ({ success: true });
});

test('the access token request gives the token, or null', async () => {
    const received = () =>
        pageEvents.seen
            .filter((event) => event.type === 'UDAAccessTokenData')
            .map((event) => event.detail?.data);
    const before = received().length;
    answer = () => ({ accessToken: { token: 't', expiresAt: 1 } });
    pageSends('UDARequestAccessToken');
    await settle();
    answer = () => ({});
    pageSends('UDARequestAccessToken');
    await settle();
    answer = () => Promise.reject(new Error('worker down'));
    pageSends('UDARequestAccessToken');
    await settle();
    assert.deepEqual(received().slice(before), [
        { token: 't', expiresAt: 1 },
        null,
        null,
    ]);
    answer = () => ({ success: true });
});

test('the other page events are forwarded to the worker with a fixed action; the debug event is not', async () => {
    sent.length = 0;
    pageSends('UDADebugSetEvent', { data: { action: 'x', value: 1 } });
    pageSends('UDAGetNewToken', { data: 'UDAGetNewToken' });
    pageSends('CreateUDASessionData', {
        action: 'a',
        data: { sessionKey: 'SK' },
    });
    await settle();
    assert.deepEqual(
        sent.map((message) => message.action),
        ['UDAGetNewToken', 'createSession'],
    );
});

test('messages from the worker reach the page as events', () => {
    const count = () => pageEvents.seen.length;
    const before = count();
    fromWorker({ action: 'UDAUserSessionData', data: { id: 1 } });
    fromWorker({ action: 'UDAAuthenticatedUserSessionData', data: { id: 1 } });
    fromWorker({ action: 'UDAEnvironmentChanged', data: null });
    fromWorker({ action: 'UDAAlertMessageData', data: 'code' });
    fromWorker({ action: 'somethingElse' });
    assert.equal(count() - before, 4);
});
