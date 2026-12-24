// The keys of earlier versions: tokens and their session move to the environment whose owner
// matches. Here the extension's own environment is TEST and the stored sign-in is a PROD one.
import {
    accessToken,
    chromeState,
    loadWorker,
    send,
    sessionsSentTo,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const tokens = storedTokens('PROD');
const session = storedSession('PROD');
chromeState.storage.set('udaUserData', session);
chromeState.storage.set('udanKeycloakTokens', tokens);

await loadWorker();

test('a signed-in user stays signed in: the old keys move to the environment of their owner', async () => {
    const answer = await send(
        { action: 'getusersessiondata', pageEnvironment: 'PROD' },
        1,
    );
    assert.equal(answer.success, true);
    assert.deepEqual(
        sessionsSentTo(1).map((s) => [s.sessionKey, s.authData.token]),
        [['SK-PROD', accessToken('PROD')]],
    );

    assert.deepEqual(
        chromeState.storage.get('udanKeycloakTokens-PROD'),
        tokens,
    );
    assert.ok(chromeState.storage.has('udaUserData-PROD'));
    for (const key of [
        'udaUserData',
        'udanKeycloakTokens',
        'udaUserData-TEST',
        'udanKeycloakTokens-TEST',
    ]) {
        assert.equal(chromeState.storage.has(key), false, key);
    }
});
