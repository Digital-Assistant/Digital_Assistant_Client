// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError } from '../src/util/describeError.ts';

test('describeError: an Error gives its message only', () => {
    assert.equal(describeError(new Error('boom')), 'boom');
});

test('describeError: an HTTP client error gives the message and the status, never the request', () => {
    const httpError = Object.assign(new Error('Request failed'), {
        config: { headers: { Authorization: 'Bearer secret-token' } },
        response: { status: 401 },
    });
    const text = describeError(httpError);
    assert.equal(text, 'Request failed (HTTP 401)');
    assert.ok(!text.includes('secret-token'));
});

test('describeError: a status on the error itself is used', () => {
    assert.equal(
        describeError({ message: 'Bad gateway', status: 502 }),
        'Bad gateway (HTTP 502)',
    );
});

test('describeError: strings, empty values and objects without a message', () => {
    assert.equal(describeError('plain'), 'plain');
    assert.equal(describeError(undefined), 'undefined');
    assert.equal(describeError(null), 'null');
    assert.equal(describeError({ token: 'secret-token' }), 'unknown error');
});
