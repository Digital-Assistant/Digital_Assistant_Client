// PKCE authorization, token storage, proactive renewal, error handling, sign-out,
// and AuthService session lifecycle unit tests.
import { register } from 'node:module';
register('./helpers/tsx-loader.mjs', import.meta.url);

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    installMockBrowser,
    installDomMocks,
    resetMockChrome,
    getMockChromeState,
    makeJwt,
} from './helpers/mockBrowser.ts';

// Install chrome/browser and DOM globals BEFORE importing SDK-dependent modules.
installMockBrowser();
const { eventTarget, localStore } = installDomMocks();
const g = globalThis as any;

const {
    KeycloakAuthError,
    signInWithKeycloak,
    saveKeycloakTokens,
    getKeycloakTokens,
    refreshKeycloakTokens,
    signOutOfKeycloak,
} = await import('../src/browser-auth/LoginWithKeycloak.ts');
const { getBrowserIdentity } =
    await import('../src/browser-auth/LoginWithBrowser.ts');
const { UDACheckUserSessionData, UDAClearSession } =
    await import('../src/AuthService.ts');

const SETTINGS = {
    environment: 'TEST' as const,
    baseUrl: 'https://kc.example.test',
    realm: 'UDAN',
    clientId: 'udan-public',
    idpHint: 'google',
};

const originalFetch = globalThis.fetch;

beforeEach(() => {
    resetMockChrome();
    localStore.clear();
});

afterEach(() => {
    globalThis.fetch = originalFetch;
});

test('signInWithKeycloak: silent fails -> interactive PKCE S256 flow stores tokens in chrome.storage.local', async () => {
    const state = getMockChromeState();
    const seenAuthUrls: URL[] = [];
    const tokenRequests: Array<{ url: string; body: URLSearchParams }> = [];
    let capturedVerifier = '';
    let capturedChallenge = '';
    let capturedNonce = '';

    state.launchWebAuthFlowHandler = async ({ url, interactive }) => {
        const parsed = new URL(url);
        seenAuthUrls.push(parsed);
        if (!interactive) {
            assert.equal(parsed.searchParams.get('prompt'), 'none');
            throw new Error('User interaction required.');
        }
        assert.equal(parsed.searchParams.get('prompt'), null);
        assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
        assert.equal(parsed.searchParams.get('client_id'), SETTINGS.clientId);
        assert.equal(parsed.searchParams.get('kc_idp_hint'), 'google');
        assert.equal(
            parsed.searchParams.get('login_hint'),
            'user@example.test',
        );
        assert.equal(parsed.searchParams.get('scope'), 'openid offline_access');
        capturedChallenge = parsed.searchParams.get('code_challenge') || '';
        capturedNonce = parsed.searchParams.get('nonce') || '';
        const authState = parsed.searchParams.get('state') || '';
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'auth-code-123');
        redirect.searchParams.set('state', authState);
        return redirect.toString();
    };

    globalThis.fetch = (async (
        input: RequestInfo | URL,
        init?: RequestInit,
    ) => {
        const url = String(input);
        const body = new URLSearchParams(String(init?.body || ''));
        tokenRequests.push({ url, body });
        capturedVerifier = body.get('code_verifier') || '';
        const accessToken = makeJwt({
            sub: 'user-sub-1',
            azp: SETTINGS.clientId,
            email: 'user@example.test',
        });
        const idToken = makeJwt({
            sub: 'user-sub-1',
            nonce: capturedNonce,
            email: 'user@example.test',
        });
        return new Response(
            JSON.stringify({
                access_token: accessToken,
                refresh_token: 'refresh-tok-1',
                id_token: idToken,
                expires_in: 300,
                refresh_expires_in: 86400,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
    }) as typeof fetch;

    const tokens = await signInWithKeycloak(SETTINGS, {
        interactive: true,
        loginHint: 'user@example.test',
    });

    assert.equal(seenAuthUrls.length, 2);
    assert.equal(tokenRequests.length, 1);
    assert.equal(
        tokenRequests[0].url,
        'https://kc.example.test/realms/UDAN/protocol/openid-connect/token',
    );
    assert.equal(tokenRequests[0].body.get('grant_type'), 'authorization_code');
    assert.equal(tokenRequests[0].body.get('code'), 'auth-code-123');

    // Verify S256(code_verifier) === code_challenge
    const expectedChallenge = createHash('sha256')
        .update(capturedVerifier)
        .digest('base64url');
    assert.equal(capturedChallenge, expectedChallenge);

    assert.equal(tokens.sub, 'user-sub-1');
    assert.equal(tokens.email, 'user@example.test');
    assert.equal(tokens.refreshToken, 'refresh-tok-1');
    assert.equal(
        tokens.owner,
        'https://kc.example.test/realms/UDAN udan-public',
    );
    assert.ok(tokens.expiresAt > Date.now());

    await saveKeycloakTokens(SETTINGS, tokens);
    const stored = state.storage.get('udanKeycloakTokens-TEST') as any;
    assert.equal(stored.accessToken, tokens.accessToken);
    assert.equal(stored.refreshToken, 'refresh-tok-1');
});

test('signInWithKeycloak: silent succeeds without opening an interactive window', async () => {
    const state = getMockChromeState();
    let calls = 0;

    state.launchWebAuthFlowHandler = async ({ url, interactive }) => {
        calls++;
        assert.equal(interactive, false);
        const parsed = new URL(url);
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'silent-code');
        redirect.searchParams.set('state', parsed.searchParams.get('state')!);
        (state as any)._nonce = parsed.searchParams.get('nonce')!;
        return redirect.toString();
    };

    globalThis.fetch = (async () => {
        return new Response(
            JSON.stringify({
                access_token: makeJwt({
                    sub: 'sub-silent',
                    azp: SETTINGS.clientId,
                }),
                id_token: makeJwt({ nonce: (state as any)._nonce }),
                refresh_token: 'rt-silent',
                expires_in: 600,
            }),
            { status: 200 },
        );
    }) as typeof fetch;

    const tokens = await signInWithKeycloak(SETTINGS, { interactive: false });
    assert.equal(calls, 1);
    assert.equal(tokens.sub, 'sub-silent');
});

test('signInWithKeycloak: rejects mismatched state, wrong azp, wrong nonce, and user cancellation', async () => {
    const state = getMockChromeState();

    // 1. Mismatched state
    state.launchWebAuthFlowHandler = async ({ url }) => {
        const parsed = new URL(url);
        if (parsed.searchParams.get('prompt') === 'none')
            throw new Error('User interaction required.');
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'c');
        redirect.searchParams.set('state', 'wrong-state');
        return redirect.toString();
    };
    await assert.rejects(
        () => signInWithKeycloak(SETTINGS, { interactive: true }),
        (err: unknown) =>
            err instanceof KeycloakAuthError && err.code === 'state',
    );

    // 2. Wrong azp
    let capturedNonce = '';
    state.launchWebAuthFlowHandler = async ({ url }) => {
        const parsed = new URL(url);
        if (parsed.searchParams.get('prompt') === 'none')
            throw new Error('User interaction required.');
        capturedNonce = parsed.searchParams.get('nonce')!;
        const redirect = new URL(parsed.searchParams.get('redirect_uri')!);
        redirect.searchParams.set('code', 'c');
        redirect.searchParams.set('state', parsed.searchParams.get('state')!);
        return redirect.toString();
    };
    globalThis.fetch = (async () =>
        new Response(
            JSON.stringify({
                access_token: makeJwt({ sub: 'u1', azp: 'wrong-client' }),
                id_token: makeJwt({ nonce: capturedNonce }),
                expires_in: 300,
            }),
            { status: 200 },
        )) as typeof fetch;
    await assert.rejects(
        () => signInWithKeycloak(SETTINGS, { interactive: true }),
        (err: unknown) =>
            err instanceof KeycloakAuthError && err.code === 'azp',
    );

    // 3. Wrong id_token nonce
    globalThis.fetch = (async () =>
        new Response(
            JSON.stringify({
                access_token: makeJwt({ sub: 'u1', azp: SETTINGS.clientId }),
                id_token: makeJwt({ nonce: 'stale-nonce' }),
                expires_in: 300,
            }),
            { status: 200 },
        )) as typeof fetch;
    await assert.rejects(
        () => signInWithKeycloak(SETTINGS, { interactive: true }),
        (err: unknown) =>
            err instanceof KeycloakAuthError && err.code === 'nonce',
    );

    // 4. Cancelled interactive window
    state.launchWebAuthFlowHandler = async ({ interactive }) => {
        throw new Error(
            interactive
                ? 'The user did not approve access.'
                : 'User interaction required.',
        );
    };
    await assert.rejects(
        () => signInWithKeycloak(SETTINGS, { interactive: true }),
        (err: unknown) =>
            err instanceof KeycloakAuthError && err.code === 'cancelled',
    );
});

test('getKeycloakTokens: returns cached token when valid > 60s, proactively renews within 60s, and deduplicates concurrent refreshes', async () => {
    const state = getMockChromeState();
    const owner = 'https://kc.example.test/realms/UDAN udan-public';

    // Valid token (> 60s remaining) -> zero network calls
    state.storage.set('udanKeycloakTokens-TEST', {
        accessToken: 'fresh-access',
        expiresAt: Date.now() + 120_000,
        refreshToken: 'rt-1',
        refreshExpiresAt: Date.now() + 86400_000,
        sub: 'sub-1',
        owner,
    });
    let fetchCount = 0;
    globalThis.fetch = (async () => {
        fetchCount++;
        throw new Error('should not fetch');
    }) as typeof fetch;

    const cached = await getKeycloakTokens(SETTINGS);
    assert.equal(cached?.accessToken, 'fresh-access');
    assert.equal(fetchCount, 0);

    // Token belonging to another realm/client -> null
    assert.equal(
        await getKeycloakTokens({ ...SETTINGS, realm: 'OTHER' }),
        null,
    );

    // Token within RENEW_BEFORE_MS (30s left) -> concurrent calls share single refresh
    state.storage.set('udanKeycloakTokens-TEST', {
        accessToken: 'expiring-access',
        expiresAt: Date.now() + 30_000,
        refreshToken: 'rt-1',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });

    let refreshCalls = 0;
    globalThis.fetch = (async (_url, init) => {
        refreshCalls++;
        const body = new URLSearchParams(String(init?.body || ''));
        assert.equal(body.get('grant_type'), 'refresh_token');
        assert.equal(body.get('refresh_token'), 'rt-1');
        await new Promise((r) => setTimeout(r, 15));
        return new Response(
            JSON.stringify({
                access_token: makeJwt({ sub: 'sub-1', azp: SETTINGS.clientId }),
                refresh_token: 'rt-2',
                expires_in: 300,
            }),
            { status: 200 },
        );
    }) as typeof fetch;

    const [r1, r2] = await Promise.all([
        getKeycloakTokens(SETTINGS),
        getKeycloakTokens(SETTINGS),
    ]);
    assert.equal(refreshCalls, 1);
    assert.equal(r1?.refreshToken, 'rt-2');
    assert.equal(r2?.accessToken, r1?.accessToken);
});

test('refreshKeycloakTokens: clears tokens on invalid_grant, preserves tokens on HTTP 503', async () => {
    const state = getMockChromeState();
    const owner = 'https://kc.example.test/realms/UDAN udan-public';

    state.storage.set('udanKeycloakTokens-TEST', {
        accessToken: 'old-access',
        expiresAt: Date.now() - 1000,
        refreshToken: 'rt-live',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });

    // 503 transient failure keeps stored tokens and throws
    globalThis.fetch = (async () =>
        new Response(JSON.stringify({}), { status: 503 })) as typeof fetch;
    await assert.rejects(
        () => refreshKeycloakTokens(SETTINGS),
        (err: unknown) =>
            err instanceof KeycloakAuthError && err.code === 'http_503',
    );
    assert.ok(state.storage.has('udanKeycloakTokens-TEST'));

    // 400 invalid_grant clears stored tokens and returns null
    globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: 'invalid_grant' }), {
            status: 400,
        })) as typeof fetch;
    const res = await refreshKeycloakTokens(SETTINGS);
    assert.equal(res, null);
    assert.equal(state.storage.has('udanKeycloakTokens-TEST'), false);
});

test('signOutOfKeycloak: clears storage and posts logout; handles logout HTTP error gracefully', async () => {
    const state = getMockChromeState();
    const owner = 'https://kc.example.test/realms/UDAN udan-public';
    const logoutCalls: Array<{ url: string; refreshToken: string | null }> = [];

    state.storage.set('udanKeycloakTokens-TEST', {
        accessToken: 'tok',
        expiresAt: Date.now() + 60_000,
        refreshToken: 'rt-logout',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });

    globalThis.fetch = (async (input, init) => {
        const body = new URLSearchParams(String(init?.body || ''));
        logoutCalls.push({
            url: String(input),
            refreshToken: body.get('refresh_token'),
        });
        return new Response(null, { status: 204 });
    }) as typeof fetch;

    await signOutOfKeycloak(SETTINGS);
    assert.equal(state.storage.has('udanKeycloakTokens-TEST'), false);
    assert.equal(logoutCalls.length, 1);
    assert.equal(
        logoutCalls[0].url,
        'https://kc.example.test/realms/UDAN/protocol/openid-connect/logout',
    );
    assert.equal(logoutCalls[0].refreshToken, 'rt-logout');

    // Second sign-out when network throws still leaves storage empty without throwing
    state.storage.set('udanKeycloakTokens-TEST', {
        accessToken: 'tok2',
        expiresAt: Date.now() + 60_000,
        refreshToken: 'rt-logout-2',
        refreshExpiresAt: 0,
        sub: 'sub-1',
        owner,
    });
    globalThis.fetch = (async () => {
        throw new Error('network down');
    }) as typeof fetch;
    await signOutOfKeycloak(SETTINGS);
    assert.equal(state.storage.has('udanKeycloakTokens-TEST'), false);
});

test('getBrowserIdentity: returns signed-in profile or null when absent/failing', async () => {
    const state = getMockChromeState();
    assert.equal(await getBrowserIdentity(), null);

    state.profileUserInfo = { id: 'google-123', email: 'tester@example.test' };
    assert.deepEqual(await getBrowserIdentity(), {
        id: 'google-123',
        email: 'tester@example.test',
    });
});

test('AuthService: UDACheckUserSessionData sends cached token or login alert and UDAClearSession removes storage', async () => {
    const sentEvents: Array<{ type: string; detail: unknown }> = [];
    const onSession = (e: Event) =>
        sentEvents.push({ type: e.type, detail: (e as CustomEvent).detail });
    const onAlert = (e: Event) =>
        sentEvents.push({ type: e.type, detail: (e as CustomEvent).detail });
    eventTarget.addEventListener('UDAUserSessionData', onSession);
    eventTarget.addEventListener('UDAAlertMessageData', onAlert);

    try {
        g.UDAAuthConfig = { id: '' };
        await UDACheckUserSessionData(JSON.stringify(null));
        assert.ok(
            sentEvents.some(
                (e) =>
                    e.type === 'UDAAlertMessageData' &&
                    (e.detail as any).data === 'login',
            ),
        );

        sentEvents.length = 0;
        g.UDAAuthConfig = { id: 'hash-id-1', email: 'hash-email-1' };
        await UDACheckUserSessionData(
            JSON.stringify({
                sessionKey: 'sess-123',
                authenticated: true,
                authenticationSource: 'web',
                authData: { id: 'hash-id-1', token: 'valid-jwt' },
            }),
        );
        assert.ok(sentEvents.some((e) => e.type === 'UDAUserSessionData'));

        localStore.set(
            'udaUserData-web',
            JSON.stringify({ sessionKey: 'sess-123' }),
        );
        await UDAClearSession();
        assert.equal(localStore.has('udaUserData-web'), false);
    } finally {
        eventTarget.removeEventListener('UDAUserSessionData', onSession);
        eventTarget.removeEventListener('UDAAlertMessageData', onAlert);
    }
});
