// A migration that stopped between the write and the remove: the new keys win, the old ones go.
import {
    chromeState,
    loadWorker,
    send,
    sessionsSentTo,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const newer = storedTokens('TEST', { refreshToken: 'newer' });
chromeState.storage.set('udaUserData', storedSession('TEST'));
chromeState.storage.set('udanKeycloakTokens', storedTokens('TEST'));
chromeState.storage.set('udaUserData-TEST', storedSession('TEST'));
chromeState.storage.set('udanKeycloakTokens-TEST', newer);

await loadWorker();

test('the keys that are already under the new names stay', async () => {
    assert.equal(
        (await send({ action: 'getusersessiondata' }, 1)).success,
        true,
    );
    assert.equal(sessionsSentTo(1).length, 1);
    assert.deepEqual(chromeState.storage.get('udanKeycloakTokens-TEST'), newer);
    assert.equal(chromeState.storage.has('udaUserData'), false);
    assert.equal(chromeState.storage.has('udanKeycloakTokens'), false);
});
