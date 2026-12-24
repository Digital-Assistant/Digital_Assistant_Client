// Two tabs on different environments (3 of 3): two refreshes with different settings do not
// share one answer. The storage holds the keys of the earlier versions.
import {
    accessToken,
    chromeState,
    gateFirstGet,
    keycloakRequests,
    KEYCLOAK,
    loadWorker,
    send,
    sessionsSentTo,
    settle,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

chromeState.storage.set('udaUserData', storedSession('TEST'));
chromeState.storage.set('udanKeycloakTokens', storedTokens('TEST'));

test('a PROD refresh that overlaps a TEST refresh does not get the TEST answer', async () => {
    const held = gateFirstGet('udanKeycloakTokens');
    await loadWorker();

    const testTab = send({ action: 'UDAGetNewToken' }, 1);
    await settle();
    const prodTab = send(
        { action: 'UDAGetNewToken', pageEnvironment: 'PROD' },
        2,
    );
    await settle();
    held.release();
    assert.equal((await testTab).success, true);
    assert.equal((await prodTab).success, true);

    assert.deepEqual(
        sessionsSentTo(2),
        [],
        'the PROD tab never gets the TEST session',
    );
    assert.deepEqual(
        sessionsSentTo(1).map((s) => s.authData.token),
        [accessToken('TEST', 'new')],
        'the TEST tab gets its refreshed token',
    );
    assert.ok(
        keycloakRequests.every((r) => r.url.startsWith(KEYCLOAK.TEST)),
        'only the TEST Keycloak is asked',
    );
});
