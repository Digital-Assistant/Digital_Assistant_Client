// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
// The string values of the message contract are fixed: host pages, the SDK and old extension
// versions use them. This table is the check; a new value needs a new row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ALERT_CODE,
    CONTENT_EVENT,
    PAGE_EVENT,
    PANEL_EVENT,
    TAB_ACTION,
    WORKER_ACTION,
} from '../src/messaging/contract.ts';

const groups: Record<
    string,
    {
        object: Record<string, string>;
        rows: Array<[name: string, literal: string]>;
    }
> = {
    PAGE_EVENT: {
        object: PAGE_EVENT,
        rows: [
            ['REQUEST_SESSION_DATA', 'RequestUDASessionData'],
            ['DEBUG_SET', 'UDADebugSetEvent'],
            ['GET_NEW_TOKEN', 'UDAGetNewToken'],
            ['GET_ENVIRONMENT', 'UDAGetEnvironment'],
            ['REQUEST_ACCESS_TOKEN', 'UDARequestAccessToken'],
            ['PAGE_ENVIRONMENT', 'UDAPageEnvironment'],
            ['CREATE_SESSION_DATA', 'CreateUDASessionData'],
        ],
    },
    CONTENT_EVENT: {
        object: CONTENT_EVENT,
        rows: [
            ['ENVIRONMENT_DATA', 'UDAEnvironmentData'],
            ['ACCESS_TOKEN_DATA', 'UDAAccessTokenData'],
            ['ALERT_MESSAGE_DATA', 'UDAAlertMessageData'],
            ['USER_SESSION_DATA', 'UDAUserSessionData'],
            [
                'AUTHENTICATED_USER_SESSION_DATA',
                'UDAAuthenticatedUserSessionData',
            ],
        ],
    },
    PANEL_EVENT: {
        object: PANEL_EVENT,
        rows: [
            ['CLEAR_SESSION_DATA', 'UDAClearSessionData'],
            ['CONFIG_UPDATED', 'UDAConfigUpdated'],
            ['SDK_READY', 'UDASdkReady'],
            ['PLAYBACK_COMPLETED', 'UDAPlaybackCompleted'],
            ['PANEL_CLOSED', 'UDAPanelClosed'],
        ],
    },
    WORKER_ACTION: {
        object: WORKER_ACTION,
        rows: [
            ['GET_USER_SESSION_DATA', 'getusersessiondata'],
            ['GET_NEW_TOKEN', 'UDAGetNewToken'],
            ['SIGN_IN', 'UDASignIn'],
            ['SIGN_IN_KEYCLOAK', 'UDASignInKeycloak'],
            ['SIGN_OUT', 'UDASignOut'],
            ['RENEW_ACCESS_TOKEN', 'UDARenewAccessToken'],
            ['GET_ENVIRONMENT', 'UDAGetEnvironment'],
            ['CREATE_SESSION', 'createSession'],
            // the old spelling is part of the contract: do not correct it
            ['AUTHENTICATE', 'authtenicate'],
        ],
    },
    TAB_ACTION: {
        object: TAB_ACTION,
        rows: [
            ['USER_SESSION_DATA', 'UDAUserSessionData'],
            [
                'AUTHENTICATED_USER_SESSION_DATA',
                'UDAAuthenticatedUserSessionData',
            ],
            ['ENVIRONMENT_CHANGED', 'UDAEnvironmentChanged'],
            ['ALERT_MESSAGE_DATA', 'UDAAlertMessageData'],
        ],
    },
    ALERT_CODE: {
        object: ALERT_CODE,
        rows: [
            ['LOGIN', 'login'],
            ['SIGNIN_NO_IDENTITY', 'signin-no-identity'],
            ['SIGNIN_CANCELLED', 'signin-cancelled'],
            ['SIGNIN_FAILED', 'signin-failed'],
            ['SIGNIN_NETWORK', 'signin-network'],
            ['SIGNIN_RELOAD', 'signin-reload'],
            ['SESSION_EXPIRED', 'session-expired'],
        ],
    },
};

for (const [groupName, { object, rows }] of Object.entries(groups)) {
    test(`contract ${groupName}: each name has its literal value`, () => {
        for (const [name, literal] of rows) {
            assert.equal(
                Object.hasOwn(object, name),
                true,
                `${groupName}.${name} is missing`,
            );
            assert.equal(object[name], literal, `${groupName}.${name}`);
        }
    });

    test(`contract ${groupName}: every exported name has a row in the table`, () => {
        assert.deepEqual(
            Object.keys(object).sort(),
            rows.map(([name]) => name).sort(),
        );
    });

    test(`contract ${groupName}: a value is used once`, () => {
        const values = Object.values(object);
        assert.equal(new Set(values).size, values.length);
    });
}

test('contract: the tab actions that become page events keep the event name', () => {
    assert.equal(TAB_ACTION.USER_SESSION_DATA, CONTENT_EVENT.USER_SESSION_DATA);
    assert.equal(
        TAB_ACTION.AUTHENTICATED_USER_SESSION_DATA,
        CONTENT_EVENT.AUTHENTICATED_USER_SESSION_DATA,
    );
    assert.equal(
        TAB_ACTION.ALERT_MESSAGE_DATA,
        CONTENT_EVENT.ALERT_MESSAGE_DATA,
    );
});
