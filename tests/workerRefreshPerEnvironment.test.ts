// Two refreshes that run at the same time do not share one answer: one for each environment,
// and none with a refresh of a task that was given up. A waiting caller takes no access token
// that is due for renewal.
import {
    accessToken,
    chromeState,
    gate,
    keycloak,
    keycloakRequests,
    KEYCLOAK,
    storedTokens,
    until,
    type Env,
} from './helpers/workerHarness.ts';

import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const { nextInOrder } = await import('../src/util/sharedAttempt.ts');
const { refreshKeycloakTokens } =
    await import('../src/browser-auth/LoginWithKeycloak.ts');
const settings = (environment: Env) => ({
    environment,
    baseUrl: KEYCLOAK[environment],
    realm: 'UDAN',
    clientId: 'udan-public',
});
const answer = keycloak.answer;
let held = gate();

beforeEach(() => {
    held = gate();
    keycloakRequests.length = 0;
    keycloak.answer = async (request) => {
        await held.opened;
        return answer(request);
    };
    for (const environment of ['TEST', 'PROD'] as const)
        chromeState.storage.set(
            `udanKeycloakTokens-${environment}`,
            storedTokens(environment, { expiresAt: 1 }),
        );
});

test('a TEST and a PROD refresh at the same time are two calls with two answers', async () => {
    const forTest = refreshKeycloakTokens(settings('TEST'));
    const forProd = refreshKeycloakTokens(settings('PROD'));
    await until(() => keycloakRequests.length > 0);
    held.open();

    assert.equal((await forTest)?.accessToken, accessToken('TEST', 'new'));
    assert.equal((await forProd)?.accessToken, accessToken('PROD', 'new'));
    assert.equal(keycloakRequests.length, 2);
});

test('a refresh does not wait for the refresh of a task that was given up', async () => {
    const givenUp = new AbortController();
    const old = refreshKeycloakTokens(settings('TEST'), givenUp.signal);
    await until(() => keycloakRequests.length === 1);
    givenUp.abort(new Error('given up'));
    const next = refreshKeycloakTokens(settings('TEST'));
    held.open();

    await assert.rejects(old, /given up/);
    assert.equal((await next)?.accessToken, accessToken('TEST', 'new'));
    assert.equal(keycloakRequests.length, 2);
});

test('a waiting caller takes a kept token only while it is not due for renewal', async () => {
    mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const queuedAt = nextInOrder();
    const waiting = () =>
        refreshKeycloakTokens(settings('TEST'), undefined, queuedAt);
    held.open();
    await refreshKeycloakTokens(settings('TEST'));

    // the fake Keycloak gives 300 seconds; the renew margin is 60
    mock.timers.tick(239_000);
    await waiting();
    assert.equal(keycloakRequests.length, 1);
    mock.timers.tick(1_000);
    await waiting();
    assert.equal(keycloakRequests.length, 2);
    mock.timers.reset();
});

test('a caller that is already given up starts no refresh for the others to join', async () => {
    const givenUp = AbortSignal.abort(new Error('given up'));
    const old = refreshKeycloakTokens(settings('TEST'), givenUp);
    const next = refreshKeycloakTokens(settings('TEST'));
    held.open();

    await assert.rejects(old, /given up/);
    assert.equal((await next)?.accessToken, accessToken('TEST', 'new'));
    assert.equal(keycloakRequests.length, 1);
});
