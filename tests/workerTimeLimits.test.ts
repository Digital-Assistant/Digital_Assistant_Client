// The time limits of the worker, on a mock clock: a task holds the queue for at most 30 seconds,
// except inside an SDK call that writes on its own, and a Keycloak request is aborted after 15.
import {
    alertsTo,
    apiRequests,
    chromeState,
    gate,
    keycloak,
    keycloakRequests,
    loadWorker,
    send,
    server,
    sessionsSentTo,
    settle,
    signInWindow,
    storedSession,
    storedTokens,
    until,
    type WorkerAnswer,
} from './helpers/workerHarness.ts';

import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const sdk = await loadWorker();
const serverAnswer = server.answer;
const keycloakAnswer = keycloak.answer;
console.error = () => {};
console.warn = () => {};

beforeEach(async () => {
    await settle();
    chromeState.storage.clear();
    chromeState.sentTabMessages.length = 0;
    apiRequests.length = 0;
    keycloakRequests.length = 0;
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    server.answer = serverAnswer;
    keycloak.answer = keycloakAnswer;
});

/** Reads the answer of a message: undefined while it has none. */
function watch(message: Promise<WorkerAnswer>) {
    let answered: WorkerAnswer | undefined;
    message.then((answer) => {
        answered = answer;
    });
    return () => answered;
}

/** A Keycloak that never answers: a request ends only when it is aborted. */
function hangKeycloak() {
    keycloak.answer = ({ signal }) =>
        new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason));
        });
}

test('a hung task is given up after 30 seconds, the next task runs and the old one writes nothing', async () => {
    const hung = gate();
    server.answer = async (url) => {
        if (url.includes('checkauthid')) await hung.opened;
        return serverAnswer(url);
    };
    const window = signInWindow();
    const signIn = watch(send({ action: 'UDASignIn' }, 1));
    await until(() => window.state.isOpen);
    window.complete();
    await until(() => apiRequests.some((r) => r.url.includes('checkauthid')));
    const next = watch(
        send({ action: 'getusersessiondata', pageEnvironment: 'PROD' }, 2),
    );

    mock.timers.tick(29_999);
    await settle();
    assert.equal(signIn(), undefined);
    assert.equal(next(), undefined, 'one task at a time');

    mock.timers.tick(1);
    await settle();
    assert.equal(signIn()?.success, false);
    assert.match(signIn()?.error ?? '', /given up/);
    assert.equal(next()?.success, true);
    assert.deepEqual(alertsTo(2), ['login']);

    // the old task gets its answer now: it goes no further
    hung.open();
    await settle();
    assert.equal(chromeState.storage.has('udaUserData-TEST'), false);
    assert.equal(chromeState.storage.has('udaUserData-PROD'), false);
    assert.deepEqual(sessionsSentTo(1), []);
    assert.deepEqual(alertsTo(1), []);
    assert.deepEqual(
        apiRequests.filter((r) => r.url.includes('checkusersession')),
        [],
    );
});

test('a task inside an SDK call that writes on its own is not given up', async () => {
    const slow = gate();
    server.answer = async (url) => {
        if (url.includes('checkauthid')) await slow.opened;
        return serverAnswer(url);
    };
    const created = watch(
        send({ action: 'createSession', data: { id: 'user-1' } }, 1),
    );
    await until(() => apiRequests.some((r) => r.url.includes('checkauthid')));

    mock.timers.tick(60_000);
    await settle();
    assert.equal(created(), undefined);

    slow.open();
    await settle();
    assert.equal(created()?.success, true);
});

test('a Keycloak token request is aborted after 15 seconds and the tokens stay', async () => {
    const tokens = storedTokens('TEST', { expiresAt: 1 });
    chromeState.storage.set('udaUserData-TEST', storedSession('TEST'));
    chromeState.storage.set('udanKeycloakTokens-TEST', tokens);
    hangKeycloak();

    const renewed = watch(send({ action: 'UDARenewAccessToken' }, 1));
    await until(() => keycloakRequests.length === 1);
    mock.timers.tick(14_999);
    await settle();
    assert.equal(keycloakRequests[0].signal?.aborted, false);
    assert.equal(renewed(), undefined);

    mock.timers.tick(1);
    await settle();
    assert.equal(keycloakRequests[0].signal?.aborted, true);
    assert.equal(renewed()?.success, false);
    assert.match(renewed()?.error ?? '', /timeout/);
    assert.deepEqual(
        chromeState.storage.get('udanKeycloakTokens-TEST'),
        tokens,
    );
});

test('a Keycloak logout request is aborted after 15 seconds and the sign-out is done', async () => {
    chromeState.storage.set('udanKeycloakTokens-TEST', storedTokens('TEST'));
    hangKeycloak();

    const out = watch(send({ action: 'UDASignOut' }, 1));
    await until(() => keycloakRequests.length === 1);
    mock.timers.tick(15_000);
    await settle();

    assert.equal(keycloakRequests[0].signal?.aborted, true);
    assert.equal(out()?.success, true);
    assert.equal(chromeState.storage.has('udanKeycloakTokens-TEST'), false);
    assert.equal(sdk.getAuthToken(), null);
});
