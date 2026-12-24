// The token of one task never goes out with the requests of the next one.
import {
    apiRequests,
    loadWorker,
    send,
    chromeState,
    environmentOf,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

chromeState.storage.set('udaUserData-TEST', storedSession('TEST'));
chromeState.storage.set('udanKeycloakTokens-TEST', storedTokens('TEST'));

const sdk = await loadWorker();

test('a signed-out PROD message after a TEST message sends no token', async () => {
    assert.equal(
        (await send({ action: 'getusersessiondata' }, 1)).success,
        true,
    );
    assert.ok(sdk.getAuthToken(), 'the TEST token is set');
    apiRequests.length = 0;

    const prod = await send(
        { action: 'getusersessiondata', pageEnvironment: 'PROD' },
        2,
    );

    assert.equal(prod.success, true);
    assert.ok(apiRequests.some((r) => environmentOf(r.url) === 'PROD'));
    assert.deepEqual(
        apiRequests.map((r) => r.authorization).filter(Boolean),
        [],
    );
});
