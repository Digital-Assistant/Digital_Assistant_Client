// The keys of earlier versions: a session with no stored Keycloak tokens moves to the extension's
// own environment (TEST here).
import { chromeState, loadWorker, send } from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const session = JSON.stringify({ sessionKey: 'SK-OLD' });
chromeState.storage.set('udaUserData', session);

await loadWorker();

test('a session without tokens moves to the environment of the extension', async () => {
    await send({ action: 'UDARenewAccessToken', pageEnvironment: 'PROD' }, 1);
    assert.equal(chromeState.storage.get('udaUserData-TEST'), session);
    assert.equal(chromeState.storage.has('udaUserData'), false);
    assert.equal(chromeState.storage.has('udaUserData-PROD'), false);
});
