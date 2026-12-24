// The renewer of a task that was given up changes no token of the task that runs after it.
import {
    accessToken,
    apiRequests,
    chromeState,
    gate,
    keycloak,
    loadWorker,
    send,
    settle,
    signInWindow,
    storedSession,
    storedTokens,
    until,
} from './helpers/workerHarness.ts';

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

console.error = () => {};
console.warn = () => {};

const sdk = await loadWorker();

test('the renewer of a given-up TEST task leaves the token of the next PROD task', async () => {
    await settle();
    chromeState.storage.set('udaUserData-PROD', storedSession('PROD'));
    chromeState.storage.set('udanKeycloakTokens-PROD', storedTokens('PROD'));
    // the sign-in gets an access token that is about to end: the request for the session key of
    // its binding calls the renewer
    const answer = keycloak.answer;
    keycloak.answer = async (request) => {
        const body = await (await answer(request)).json();
        return new Response(JSON.stringify({ ...body, expires_in: 1 }));
    };

    // hold the first read of the saved TEST tokens: the one of the renewer
    const { local } = (
        globalThis as unknown as {
            chrome: {
                storage: {
                    local: { get(keys: unknown): Promise<unknown> };
                };
            };
        }
    ).chrome.storage;
    const get = local.get;
    const held = gate();
    let reading = false;
    local.get = async (keys: unknown) => {
        if (
            !reading &&
            keys === 'udanKeycloakTokens-TEST' &&
            chromeState.storage.has(keys)
        ) {
            reading = true;
            await held.opened;
        }
        return get.call(local, keys);
    };

    mock.timers.enable({ apis: ['setTimeout'] });
    const window = signInWindow();
    const testTab = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    window.complete();
    await until(() => reading);
    mock.timers.tick(30_000);
    await testTab;
    keycloak.answer = answer;

    const prodTab = await send(
        { action: 'getusersessiondata', pageEnvironment: 'PROD' },
        2,
    );
    assert.equal(prodTab.success, true);
    assert.equal(sdk.getAuthToken()?.token, accessToken('PROD'));

    // another TEST sign-in stored a fresh token meanwhile: the old renewer reads it now
    chromeState.storage.set('udanKeycloakTokens-TEST', storedTokens('TEST'));
    apiRequests.length = 0;
    held.open();
    await settle();
    mock.timers.reset();

    assert.equal(sdk.getAuthToken()?.token, accessToken('PROD'));
    assert.deepEqual(
        apiRequests.filter((r) =>
            r.authorization.includes(accessToken('TEST')),
        ),
        [],
    );
});
