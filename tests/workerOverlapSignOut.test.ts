// Two tabs on different environments (1 of 3): a message of a PROD tab does not sign out the
// TEST session. The storage holds the keys of the earlier versions.
import {
    accessToken,
    chromeState,
    gateFirstGet,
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

test('a message of a PROD tab that overlaps a TEST tab does not sign out the TEST session', async () => {
    const held = gateFirstGet('udaUserData');
    await loadWorker();

    const testTab = send({ action: 'getusersessiondata' }, 1);
    await settle();
    const prodTab = send(
        { action: 'getusersessiondata', pageEnvironment: 'PROD' },
        2,
    );
    await settle();
    held.release();
    assert.equal((await testTab).success, true);
    assert.equal((await prodTab).success, true);

    assert.deepEqual(
        sessionsSentTo(1).map((s) => s.authData.token),
        [accessToken('TEST')],
        'the TEST tab gets its session',
    );
    assert.deepEqual(sessionsSentTo(2), [], 'the PROD tab is signed out');

    const renewed = await send({ action: 'UDARenewAccessToken' }, 1);
    assert.equal(renewed.accessToken?.token, accessToken('TEST'));
});
