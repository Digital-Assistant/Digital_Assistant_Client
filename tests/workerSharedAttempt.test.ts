// Tabs that wait together share one attempt: one failed session key, one Keycloak refresh. A tab
// that comes later, another environment and a tab behind a sign-in or sign-out try again.
import {
    accessToken,
    apiRequests,
    chromeState,
    environmentOf,
    gate,
    keycloak,
    keycloakRequests,
    loadWorker,
    send,
    server,
    settle,
    signInWindow,
    storedSession,
    storedTokens,
    until,
    type WorkerAnswer,
} from './helpers/workerHarness.ts';

import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

console.error = () => {};
console.warn = () => {};

await loadWorker();
const serverAnswer = server.answer;
const keycloakAnswer = keycloak.answer;

beforeEach(async () => {
    await settle();
    chromeState.storage.clear();
    chromeState.sentTabMessages.length = 0;
    apiRequests.length = 0;
    keycloakRequests.length = 0;
    server.answer = serverAnswer;
    keycloak.answer = keycloakAnswer;
});

const sessionKeyRequests = () =>
    apiRequests.filter((r) => r.url.includes('getsessionkey'));
const sessionData = (tabId: number, pageEnvironment?: string) =>
    send({ action: 'getusersessiondata', pageEnvironment }, tabId);
const failingServer = async (url: string) => {
    if (url.includes('getsessionkey')) throw new Error('Server down');
    return serverAnswer(url);
};
function signedIn(overrides: Record<string, unknown> = {}) {
    chromeState.storage.set('udaUserData-TEST', storedSession('TEST'));
    chromeState.storage.set(
        'udanKeycloakTokens-TEST',
        storedTokens('TEST', overrides),
    );
}

test('a hanging Server: five signed-out tabs and a sign-out are answered within one time limit', async () => {
    const hung = gate();
    server.answer = async (url) => {
        await hung.opened;
        return serverAnswer(url);
    };
    mock.timers.enable({ apis: ['setTimeout'] });
    const answers: WorkerAnswer[] = [];
    for (const message of [
        ...[1, 2, 3, 4, 5].map((tab) => sessionData(tab)),
        send({ action: 'UDASignOut' }, 6),
    ])
        message.then((answer) => answers.push(answer));
    await until(() => sessionKeyRequests().length === 1);

    mock.timers.tick(30_000);
    await settle(200);
    mock.timers.reset();

    assert.equal(answers.length, 6);
    assert.deepEqual(
        answers.map((a) => a.success),
        [false, false, false, false, false, true],
    );
    assert.equal(new Set(answers.slice(0, 5).map((a) => a.error)).size, 1);
    assert.equal(sessionKeyRequests().length, 1);

    server.answer = serverAnswer;
    assert.equal((await sessionData(7)).success, true);
    assert.equal(sessionKeyRequests().length, 2, 'a later tab asks again');
    hung.open();
});

test('a failed session key is not shared with the other environment', async () => {
    await send({ action: 'UDASignOut' }, 9);
    await send({ action: 'UDASignOut', pageEnvironment: 'PROD' }, 9);
    server.answer = failingServer;

    const answers = await Promise.all([
        sessionData(1),
        sessionData(2, 'PROD'),
        sessionData(3),
        sessionData(4, 'PROD'),
    ]);

    assert.ok(answers.every((a) => a.success === false));
    assert.deepEqual(
        sessionKeyRequests().map((r) => environmentOf(r.url)),
        ['TEST', 'PROD'],
    );
});

test('a tab behind a sign-out asks for the session key again', async () => {
    await send({ action: 'UDASignOut' }, 9);
    server.answer = failingServer;

    await Promise.all([
        sessionData(1),
        sessionData(2),
        send({ action: 'UDASignOut' }, 3),
        sessionData(4),
        sessionData(5),
    ]);

    assert.equal(sessionKeyRequests().length, 2);
});

test('a tab behind a sign-in asks for the session key again', async () => {
    await send({ action: 'UDASignOut' }, 9);
    server.answer = failingServer;
    const window = signInWindow();

    const first = [sessionData(1), sessionData(2)];
    const signIn = send({ action: 'UDASignIn' }, 3);
    const behind = sessionData(4);
    await Promise.all([...first, behind]);
    assert.equal(sessionKeyRequests().length, 2);

    server.answer = serverAnswer;
    await until(() => window.state.isOpen);
    window.complete();
    assert.equal((await signIn).success, true);
});

test('five forced renewals at once make one refresh; a later one makes a new one', async () => {
    signedIn();

    const answers = await Promise.all(
        [1, 2, 3, 4, 5].map((tab) => send({ action: 'UDAGetNewToken' }, tab)),
    );

    assert.ok(answers.every((a) => a.success === true));
    assert.equal(keycloakRequests.length, 1);
    await send({ action: 'UDAGetNewToken' }, 1);
    assert.equal(keycloakRequests.length, 2);
});

test('tabs that wait share a failed refresh; a later one tries again', async () => {
    signedIn({ expiresAt: 1 });
    keycloak.answer = async () => new Response('down', { status: 503 });
    const renew = (tab: number) => send({ action: 'UDARenewAccessToken' }, tab);

    const answers = await Promise.all([1, 2, 3].map(renew));

    assert.ok(answers.every((a) => a.success === false));
    assert.equal(new Set(answers.map((a) => a.error)).size, 1);
    assert.equal(keycloakRequests.length, 1);
    keycloak.answer = keycloakAnswer;
    assert.equal(
        (await renew(4)).accessToken?.token,
        accessToken('TEST', 'new'),
    );
    assert.equal(keycloakRequests.length, 2);
});

test('tokens without a session are neither sent nor refreshed', async () => {
    await send({ action: 'UDASignOut' }, 9);
    chromeState.storage.set(
        'udanKeycloakTokens-TEST',
        storedTokens('TEST', { expiresAt: 1 }),
    );

    assert.equal((await sessionData(1)).success, true);

    assert.equal(sessionKeyRequests().length, 1);
    assert.deepEqual(
        apiRequests.map((r) => r.authorization).filter(Boolean),
        [],
    );
    assert.deepEqual(keycloakRequests, []);
});

test('an invalid_grant from before a sign-in does not sign out the new session', async () => {
    await send({ action: 'UDASignOut' }, 9);
    keycloakRequests.length = 0;
    const window = signInWindow();
    const signIn = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    // another sign-in was stored meanwhile, with a refresh token that Keycloak refuses
    signedIn();
    const refused = gate();
    let refreshes = 0;
    keycloak.answer = async (request) => {
        if (
            request.form.get('grant_type') !== 'refresh_token' ||
            ++refreshes > 1
        )
            return keycloakAnswer(request);
        await refused.opened;
        return new Response('{"error":"invalid_grant"}', { status: 400 });
    };
    const before = send({ action: 'UDAGetNewToken' }, 2);
    await until(() => refreshes === 1);
    window.complete();
    await settle();
    const behind = send({ action: 'UDAGetNewToken' }, 3);
    refused.open();
    await Promise.all([before, signIn, behind]);

    assert.equal(refreshes, 2);
    assert.ok(chromeState.storage.has('udanKeycloakTokens-TEST'));
    assert.ok(chromeState.storage.has('udaUserData-TEST'));
});
