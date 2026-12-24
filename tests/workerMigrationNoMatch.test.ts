// The keys of earlier versions: tokens that belong to no environment of this build stay where
// they are, with their session, and the user signs in again.
import {
    alertsTo,
    chromeState,
    loadWorker,
    send,
    sessionsSentTo,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const tokens = storedTokens('TEST', {
    owner: 'https://kc-other.example.invalid/realms/UDAN udan-public',
});
const session = storedSession('TEST');
chromeState.storage.set('udaUserData', session);
chromeState.storage.set('udanKeycloakTokens', tokens);

await loadWorker();

test('tokens of no environment keep both old keys and the user is signed out', async () => {
    for (const [tabId, pageEnvironment] of [
        [1, 'TEST'],
        [2, 'PROD'],
    ] as const) {
        const answer = await send(
            { action: 'getusersessiondata', pageEnvironment },
            tabId,
        );
        assert.equal(answer.success, true);
        assert.deepEqual(sessionsSentTo(tabId), []);
        assert.deepEqual(alertsTo(tabId), ['login']);
    }

    assert.equal(chromeState.storage.get('udaUserData'), session);
    assert.deepEqual(chromeState.storage.get('udanKeycloakTokens'), tokens);
    assert.deepEqual([...chromeState.storage.keys()].sort(), [
        'udaUserData',
        'udanKeycloakTokens',
    ]);
});
