// Two tabs on different environments (2 of 3): a TEST token never goes to a PROD address, also
// when another message or the options override changes the environment while a sign-in window is
// open. The storage starts with the keys of the earlier versions, holding an ended TEST session.
import {
    accessToken,
    apiRequests,
    chromeState,
    environmentOf,
    loadWorker,
    send,
    sessionsSentTo,
    signInWindow,
    storedSession,
    storedTokens,
    until,
} from './helpers/workerHarness.ts';

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

chromeState.storage.set('udaUserData', storedSession('TEST'));
chromeState.storage.set(
    'udanKeycloakTokens',
    storedTokens('TEST', { expiresAt: 1, refreshExpiresAt: 1 }),
);

await loadWorker();

beforeEach(() => {
    apiRequests.length = 0;
    chromeState.sentTabMessages.length = 0;
});

const testToken = `Bearer ${accessToken('TEST', 'new')}`;

function assertTestTokenStaysOnTest() {
    const withToken = apiRequests.filter((r) => r.authorization === testToken);
    assert.ok(
        withToken.some((r) => r.url.includes('checkauthid')),
        'the sign-in binds the session with the new token',
    );
    assert.deepEqual(
        withToken.filter((r) => environmentOf(r.url) !== 'TEST'),
        [],
        'the TEST token goes to the TEST Server only',
    );
}

test('a PROD message while the TEST sign-in window is open: the TEST token stays on TEST', async () => {
    const window = signInWindow();
    const testTab = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    const prodTab = await send(
        { action: 'getusersessiondata', pageEnvironment: 'PROD' },
        2,
    );
    assert.equal(prodTab.success, true);
    window.complete();
    assert.equal((await testTab).success, true);

    assertTestTokenStaysOnTest();
    assert.equal(sessionsSentTo(1).length, 1);
    assert.deepEqual(sessionsSentTo(2), []);
});

test('the options override changes while the TEST sign-in window is open: the TEST token stays on TEST', async () => {
    await send({ action: 'UDASignOut' }, 1);
    const window = signInWindow();
    const testTab = send({ action: 'UDASignIn' }, 1);
    await until(() => window.state.isOpen);
    const { storage } = (
        globalThis as unknown as {
            chrome: {
                storage: {
                    local: { set(items: object): Promise<void> };
                };
            };
        }
    ).chrome;
    await storage.local.set({ udanEnvironment: 'PROD' });
    const info = await send({ action: 'UDAGetEnvironment' }, 1);
    assert.equal((info as { environment?: string }).environment, 'PROD');
    window.complete();
    assert.equal((await testTab).success, true);

    assertTestTokenStaysOnTest();
});
