// State after a worker restart: only the storage is filled, then the worker starts. It is a file
// of its own, because a second import in one process reuses the loaded modules of `src/worker/`.
import {
    accessToken,
    apiRequests,
    chromeState,
    environmentOf,
    keycloakRequests,
    loadWorker,
    send,
    sessionsSentTo,
    storedSession,
    storedTokens,
} from './helpers/workerHarness.ts';

import { test } from 'node:test';
import assert from 'node:assert/strict';

const environments = ['TEST', 'PROD'] as const;
for (const environment of environments) {
    chromeState.storage.set(
        `udaUserData-${environment}`,
        storedSession(environment),
    );
    chromeState.storage.set(
        `udanKeycloakTokens-${environment}`,
        storedTokens(environment),
    );
}

await loadWorker();

test('TEST and PROD sessions and access tokens come back after a worker restart', async () => {
    for (const [index, environment] of environments.entries()) {
        const tabId = index + 1;
        const request = { pageEnvironment: environment };
        const answer = await send(
            { ...request, action: 'getusersessiondata' },
            tabId,
        );
        assert.equal(answer.success, true);
        assert.deepEqual(
            sessionsSentTo(tabId).map((s) => [s.sessionKey, s.authData.token]),
            [[`SK-${environment}`, accessToken(environment)]],
        );
        const renewed = await send(
            { ...request, action: 'UDARenewAccessToken' },
            tabId,
        );
        assert.equal(renewed.accessToken?.token, accessToken(environment));
    }
    assert.deepEqual(keycloakRequests, [], 'the stored tokens are still valid');
});

test('an SDK call renews an expired token with the settings of its own task', async () => {
    chromeState.storage.set(
        'udanKeycloakTokens-PROD',
        storedTokens('PROD', { expiresAt: 1 }),
    );
    apiRequests.length = 0;

    const answer = await send(
        {
            action: 'createSession',
            pageEnvironment: 'PROD',
            data: { id: 'user-1' },
        },
        2,
    );
    assert.equal(answer.success, true);
    assert.ok(apiRequests.length > 0);
    for (const request of apiRequests) {
        assert.equal(environmentOf(request.url), 'PROD');
        assert.equal(
            request.authorization,
            `Bearer ${accessToken('PROD', 'new')}`,
        );
    }
});
