// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
// The shape checks of the page events (`src/messaging/pageEventChecks.ts`). A page can dispatch any
// `detail`, so each check must answer `undefined` (drop the event) and never throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    checkCreateSession,
    checkPageEnvironment,
    checkSessionRequest,
    isSignInAction,
} from '../src/messaging/pageEventChecks.ts';

const eventWith = (detail: unknown) => new CustomEvent('x', { detail });

/** An event whose `detail` getter throws. */
function throwingDetail(): Event {
    const event = new CustomEvent('x');
    Object.defineProperty(event, 'detail', {
        get() {
            throw new Error('detail getter');
        },
    });
    return event;
}

/** An event whose `detail.data` getter throws. */
function throwingData(): Event {
    const detail = {};
    Object.defineProperty(detail, 'data', {
        get() {
            throw new Error('data getter');
        },
    });
    return eventWith(detail);
}

test('checkSessionRequest: passes the five actions and nothing else', () => {
    for (const action of [
        'getusersessiondata',
        'UDAGetNewToken',
        'UDASignIn',
        'UDASignInKeycloak',
        'UDASignOut',
    ]) {
        assert.equal(checkSessionRequest(eventWith({ data: action })), action);
    }
    for (const other of [
        'createSession',
        'UDARenewAccessToken',
        'UDAGetEnvironment',
        'authtenicate',
        'UDASetDebug',
        'constructor',
        '__proto__',
        'UDASignIn ',
        '',
        5,
        null,
        undefined,
        { toString: () => 'UDASignIn' },
        ['UDASignIn'],
    ]) {
        assert.equal(
            checkSessionRequest(eventWith({ data: other })),
            undefined,
            String(typeof other),
        );
    }
});

test('checkSessionRequest: a missing detail, a missing data and a throwing getter are dropped', () => {
    assert.equal(checkSessionRequest(new CustomEvent('x')), undefined);
    assert.equal(checkSessionRequest(eventWith(null)), undefined);
    assert.equal(checkSessionRequest(eventWith('UDASignIn')), undefined);
    assert.equal(checkSessionRequest(eventWith({})), undefined);
    assert.equal(checkSessionRequest(throwingDetail()), undefined);
    assert.equal(checkSessionRequest(throwingData()), undefined);
});

test('isSignInAction: only the two sign-in actions', () => {
    assert.equal(isSignInAction('UDASignIn'), true);
    assert.equal(isSignInAction('UDASignInKeycloak'), true);
    assert.equal(isSignInAction('UDASignOut'), false);
    assert.equal(isSignInAction('getusersessiondata'), false);
    assert.equal(isSignInAction('UDAGetNewToken'), false);
});

test('checkPageEnvironment: TEST and PROD pass, an empty value clears, anything else is dropped', () => {
    assert.deepEqual(checkPageEnvironment(eventWith({ data: 'TEST' })), {
        value: 'TEST',
    });
    assert.deepEqual(checkPageEnvironment(eventWith({ data: 'PROD' })), {
        value: 'PROD',
    });
    for (const empty of ['', null, undefined]) {
        assert.deepEqual(checkPageEnvironment(eventWith({ data: empty })), {
            value: undefined,
        });
    }
    for (const other of [
        'test',
        'DEV',
        'STAGING',
        ' TEST',
        5,
        true,
        {},
        ['TEST'],
    ]) {
        assert.equal(
            checkPageEnvironment(eventWith({ data: other })),
            undefined,
        );
    }
});

test('checkPageEnvironment: a missing detail and a throwing getter are dropped', () => {
    assert.equal(checkPageEnvironment(new CustomEvent('x')), undefined);
    assert.equal(checkPageEnvironment(eventWith('TEST')), undefined);
    assert.equal(checkPageEnvironment(throwingDetail()), undefined);
    assert.equal(checkPageEnvironment(throwingData()), undefined);
});

test('checkCreateSession: passes each session shape that the SDK creates, also one without a token', () => {
    const sessions: unknown[] = [
        // a new `UDASessionData`
        {
            sessionKey: null,
            authenticated: false,
            authenticationSource: null,
            authData: { id: null, email: null, token: null },
            csp: {},
        },
        // a session of the Chrome identity flow before the token service answers: no token key
        {
            sessionKey: 'SK',
            authenticated: true,
            authenticationSource: 'google',
            authData: { id: 'u1', email: 'a@b.test' },
        },
        // a Keycloak session of the worker
        {
            sessionKey: 'SK',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: { id: '7', email: null, token: 'T', expiresAt: 1234 },
        },
        { sessionKey: 'SK', authenticated: true },
        { sessionKey: 'SK', authData: null },
    ];
    for (const session of sessions) {
        assert.deepEqual(
            checkCreateSession(eventWith({ data: session })),
            session,
        );
    }
});

test('checkCreateSession: the page-chosen action is ignored', () => {
    const session = { sessionKey: 'SK', authenticated: true };
    assert.deepEqual(
        checkCreateSession(eventWith({ action: 'UDASignIn', data: session })),
        session,
    );
});

test('checkCreateSession: a session of a wrong shape is dropped', () => {
    const wrong: unknown[] = [
        undefined,
        null,
        'text',
        5,
        true,
        [],
        [{ sessionKey: 'SK' }],
        () => ({}),
        { sessionKey: 5 },
        { authenticated: 'yes' },
        { authenticationSource: {} },
        { authData: 'token' },
        { authData: [] },
        { authData: { token: 5 } },
        { authData: { id: 7 } },
        { authData: { email: {} } },
        { authData: { expiresAt: 'soon' } },
        { csp: 'x' },
        { csp: [] },
    ];
    for (const value of wrong) {
        assert.equal(
            checkCreateSession(eventWith({ data: value })),
            undefined,
            JSON.stringify(value) ?? String(value),
        );
    }
});

test('checkCreateSession: a missing detail, a throwing getter and a cycle are dropped', () => {
    assert.equal(checkCreateSession(new CustomEvent('x')), undefined);
    assert.equal(checkCreateSession(eventWith({})), undefined);
    assert.equal(checkCreateSession(throwingDetail()), undefined);
    assert.equal(checkCreateSession(throwingData()), undefined);

    const getter = { sessionKey: 'SK' };
    Object.defineProperty(getter, 'authenticated', {
        enumerable: true,
        get() {
            throw new Error('session getter');
        },
    });
    assert.equal(checkCreateSession(eventWith({ data: getter })), undefined);

    const cycle: Record<string, unknown> = { sessionKey: 'SK' };
    cycle.self = cycle;
    assert.equal(checkCreateSession(eventWith({ data: cycle })), undefined);
});

test('checkCreateSession: a getter cannot answer differently after the check', () => {
    let reads = 0;
    const session = {};
    Object.defineProperty(session, 'sessionKey', {
        enumerable: true,
        get() {
            reads += 1;
            return reads === 1 ? 'SK' : 5;
        },
    });
    const checked = checkCreateSession(eventWith({ data: session }));
    assert.deepEqual(checked, { sessionKey: 'SK' });
    assert.deepEqual(checked, { sessionKey: 'SK' });
});
