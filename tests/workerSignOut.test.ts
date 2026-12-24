// Sign-out ends only the environment of its message, also while a sign-in window is open.
import {
    accessToken,
    alertsTo,
    apiRequests,
    chromeState,
    keycloakRequests,
    KEYCLOAK,
    loadWorker,
    send,
    sessionsSentTo,
    signInWindow,
    storedSession,
    storedTokens,
    until,
} from './helpers/workerHarness.ts';

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

await loadWorker();

beforeEach(() => {
    chromeState.storage.clear();
    chromeState.sentTabMessages.length = 0;
    apiRequests.length = 0;
    keycloakRequests.length = 0;
});

test('UDASignOut of a PROD tab keeps the TEST session and tokens', async () => {
    for (const environment of ['TEST', 'PROD'] as const) {
        chromeState.storage.set(
            `udaUserData-${environment}`,
            storedSession(environment),
        );
        chromeState.storage.set(
            `udanKeycloakTokens-${environment}`,
            storedTokens(environment),
        );
    }

    const out = await send(
        { action: 'UDASignOut', pageEnvironment: 'PROD' },
        2,
    );
    assert.equal(out.success, true);
    assert.deepEqual([...chromeState.storage.keys()].sort(), [
        'udaUserData-TEST',
        'udanKeycloakTokens-TEST',
    ]);
    assert.deepEqual(
        keycloakRequests.map((r) => [r.url, r.form.get('refresh_token')]),
        [
            [
                `${KEYCLOAK.PROD}/realms/UDAN/protocol/openid-connect/logout`,
                'refresh-PROD',
            ],
        ],
    );
    const renewed = await send({ action: 'UDARenewAccessToken' }, 1);
    assert.equal(renewed.accessToken?.token, accessToken('TEST'));
});

test('a sign-out while the sign-in window is open: nothing is saved and the tab hears signin-cancelled', async () => {
    const window = signInWindow();
    const signIn = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    const out = await send({ action: 'UDASignOut' }, 3);
    assert.equal(out.success, true);
    window.complete();
    assert.equal((await signIn).success, true);

    assert.deepEqual(alertsTo(1), ['signin-cancelled']);
    assert.deepEqual(sessionsSentTo(1), []);
    assert.equal(chromeState.storage.has('udanKeycloakTokens-TEST'), false);
    assert.equal(chromeState.storage.has('udaUserData-TEST'), false);
    assert.deepEqual(
        apiRequests.filter((r) => r.url.includes('checkauthid')),
        [],
    );
});

test('a sign-out of PROD while the TEST sign-in window is open does not cancel the sign-in', async () => {
    const window = signInWindow();
    const signIn = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    await send({ action: 'UDASignOut', pageEnvironment: 'PROD' }, 2);
    window.complete();
    assert.equal((await signIn).success, true);

    assert.equal(sessionsSentTo(1).length, 1);
    assert.ok(chromeState.storage.has('udanKeycloakTokens-TEST'));
    assert.ok(chromeState.storage.has('udaUserData-TEST'));
});
