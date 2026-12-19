// React UI component tests using React.createElement + react-test-renderer (no jsdom, no .tsx in tests/).
import { register } from 'node:module';
register('./helpers/tsx-loader.mjs', import.meta.url);

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import {
    installMockBrowser,
    installDomMocks,
    resetMockChrome,
    makeJwt,
} from './helpers/mockBrowser.ts';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

installMockBrowser();
const { eventTarget, localStore } = installDomMocks();
const g = globalThis as any;

// Configure SDK runtime config before importing components
g.window.UDAGlobalConfig = {
    environment: 'TEST',
    apiBaseUrl: 'https://test.example.invalid/api',
    realm: 'UDAN',
    clientId: 'uda-client',
};
g.UDAGlobalConfig = g.window.UDAGlobalConfig;

const sdk = await import('@udan/digital-assistant-sdk');

const { AuthProvider, useAuth } =
    await import('../src/contexts/AuthContext.tsx');
const { PanelPositionProvider } =
    await import('../src/contexts/PanelPositionContext.tsx');
const { EnvironmentBadge } =
    await import('../src/components/EnvironmentBadge.tsx');
const { LoginScreen } = await import('../src/components/LoginScreen.tsx');
const { Header } = await import('../src/components/Header.tsx');
const { SearchResults } = await import('../src/components/SearchResults.tsx');

const axiosInstance = sdk.apiClient.getAxiosInstance();
const originalAdapter = axiosInstance.defaults.adapter;

const collectText = (node: TestRenderer.ReactTestInstance): string => {
    const parts: string[] = [];
    for (const child of node.children) {
        if (typeof child === 'string') parts.push(child);
        else parts.push(collectText(child));
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
};

beforeEach(() => {
    resetMockChrome();
    localStore.clear();
    sdk.clearAuthToken();
    sdk.AppConfig({
        environment: 'TEST',
        apiBaseUrl: 'https://test.example.invalid/api',
        realm: 'UDAN',
        clientId: 'uda-client',
    });
    g.window.UDAGlobalConfig = g.UDAGlobalConfig;
});

afterEach(() => {
    axiosInstance.defaults.adapter = originalAdapter;
});

test('EnvironmentBadge: renders TEST badge in TEST mode, hides in PROD, and reacts to UDAConfigUpdated', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await TestRenderer.act(async () => {
        renderer = TestRenderer.create(
            React.createElement(EnvironmentBadge, { className: 'extra' }),
        );
    });

    const badge = renderer.root.findByProps({
        'data-testid': 'udan-env-badge',
    });
    assert.equal(collectText(badge), 'TEST');

    // Switch to PROD and dispatch UDAConfigUpdated -> renders null
    await TestRenderer.act(async () => {
        g.window.UDAGlobalConfig.environment = 'PROD';
        g.window.dispatchEvent(new g.CustomEvent('UDAConfigUpdated'));
    });
    assert.equal(renderer.toJSON(), null);

    // Switch back to TEST -> badge reappears
    await TestRenderer.act(async () => {
        g.window.UDAGlobalConfig.environment = 'TEST';
        g.window.dispatchEvent(new g.CustomEvent('UDASdkReady'));
    });
    assert.equal(
        collectText(
            renderer.root.findByProps({ 'data-testid': 'udan-env-badge' }),
        ),
        'TEST',
    );

    await TestRenderer.act(async () => {
        renderer.unmount();
    });
});

test('LoginScreen + AuthProvider: handles Sign-in click, busy state, error alert banner, and session transition', async () => {
    const dispatched: Array<{ type: string; detail: any }> = [];
    const onReq = (e: Event) =>
        dispatched.push({ type: e.type, detail: (e as CustomEvent).detail });
    eventTarget.addEventListener('RequestUDASessionData', onReq);

    let renderer!: TestRenderer.ReactTestRenderer;
    try {
        await TestRenderer.act(async () => {
            renderer = TestRenderer.create(
                React.createElement(
                    AuthProvider,
                    null,
                    React.createElement(LoginScreen),
                ),
            );
        });

        // TEST badge visible inside LoginScreen
        assert.equal(
            collectText(
                renderer.root.findByProps({ 'data-testid': 'udan-env-badge' }),
            ),
            'TEST',
        );

        // Sign-in button initially enabled
        const btn = renderer.root.findByProps({
            'aria-label': 'Sign in with Google',
        });
        assert.equal(btn.props.disabled, false);
        assert.match(collectText(btn), /Sign in with Google/);

        // Click Sign in -> button disabled + "Signing in…", triggers UDASignIn
        await TestRenderer.act(async () => {
            btn.props.onClick();
        });
        assert.ok(dispatched.some((d) => d.detail?.data === 'UDASignIn'));
        const busyBtn = renderer.root.findByProps({
            'aria-label': 'Sign in with Google',
        });
        assert.equal(busyBtn.props.disabled, true);
        assert.match(collectText(busyBtn), /Signing in/);

        // Worker returns signin-cancelled alert -> alert banner rendered, button re-enabled
        await TestRenderer.act(async () => {
            g.document.dispatchEvent(
                new g.CustomEvent('UDAAlertMessageData', {
                    detail: { data: 'signin-cancelled' },
                }),
            );
        });
        const alertEl = renderer.root.findByProps({
            'data-testid': 'auth-message',
        });
        assert.match(collectText(alertEl), /Sign-in was cancelled/i);
        assert.equal(
            renderer.root.findByProps({ 'aria-label': 'Sign in with Google' })
                .props.disabled,
            false,
        );

        // Worker returns authenticated session -> authMessage clears and AuthContext updates
        const jwt = makeJwt({ sub: 'sub-1', azp: 'uda-client' });
        await TestRenderer.act(async () => {
            g.document.dispatchEvent(
                new g.CustomEvent('UDAAuthenticatedUserSessionData', {
                    detail: {
                        data: JSON.stringify({
                            sessionKey: 'SK-UI-1',
                            authenticated: true,
                            authenticationSource: 'keycloak',
                            authData: {
                                id: '101',
                                token: jwt,
                                expiresAt: Date.now() + 60_000,
                            },
                        }),
                    },
                }),
            );
        });
        assert.equal(
            renderer.root.findAllByProps({ 'data-testid': 'auth-message' })
                .length,
            0,
        );
        assert.equal(sdk.getAuthToken()?.token, jwt);
    } finally {
        eventTarget.removeEventListener('RequestUDASessionData', onReq);
        if (renderer) {
            await TestRenderer.act(async () => {
                renderer.unmount();
            });
        }
    }
});

test('Header: hides Settings menu when signed out, opens Sign Out when authenticated, triggers logout', async () => {
    const dispatched: any[] = [];
    const onReq = (e: Event) => dispatched.push((e as CustomEvent).detail);
    eventTarget.addEventListener('RequestUDASessionData', onReq);

    // Pre-seed authenticated session in localStorage
    const jwt = makeJwt({ sub: 'sub-hdr', azp: 'uda-client' });
    localStore.set(
        sdk.CONFIG.USER_AUTH_DATA_KEY,
        JSON.stringify({
            sessionKey: 'SK-HDR',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: { id: '7', token: jwt, expiresAt: Date.now() + 60_000 },
        }),
    );

    let searchArgs: Array<{ display: string; query: string }> = [];
    let renderer!: TestRenderer.ReactTestRenderer;
    try {
        await TestRenderer.act(async () => {
            renderer = TestRenderer.create(
                React.createElement(
                    AuthProvider,
                    null,
                    React.createElement(
                        PanelPositionProvider,
                        null,
                        React.createElement(Header, {
                            showSearchBar: true,
                            searchKeyword: 'checkout',
                            onSearchChange: (d: string, q: string) =>
                                searchArgs.push({ display: d, query: q }),
                        }),
                    ),
                ),
            );
        });

        // Authenticated -> Settings button visible
        const settingsBtn = renderer.root.findByProps({
            'aria-label': 'Settings',
        });
        await TestRenderer.act(async () => {
            settingsBtn.props.onClick();
        });

        // Sign Out menu item visible
        const signOutBtn = renderer.root
            .findAllByType('button')
            .find((b) => collectText(b).includes('Sign Out'));
        assert.ok(signOutBtn, 'Sign Out button should appear in SettingsMenu');

        // Clear search button triggers onSearchChange("", "")
        const clearBtn = renderer.root.findByProps({
            'aria-label': 'Clear search',
        });
        await TestRenderer.act(async () => {
            clearBtn.props.onClick();
        });
        assert.deepEqual(searchArgs.at(-1), { display: '', query: '' });

        // Click Sign Out -> clears auth token, triggers UDASignOut, hides Settings button
        await TestRenderer.act(async () => {
            signOutBtn.props.onClick();
        });
        assert.ok(dispatched.some((d) => d?.data === 'UDASignOut'));
        assert.equal(sdk.getAuthToken(), null);
        assert.equal(
            renderer.root.findAllByProps({ 'aria-label': 'Settings' }).length,
            0,
        );
    } finally {
        eventTarget.removeEventListener('RequestUDASessionData', onReq);
        if (renderer) {
            await TestRenderer.act(async () => {
                renderer.unmount();
            });
        }
    }
});

test('SearchResults: fetches /api/search/all when authenticated and renders RecordingCard items (or empty state)', async () => {
    const jwt = makeJwt({ sub: 'sub-sr', azp: 'uda-client' });
    localStore.set(
        sdk.CONFIG.USER_AUTH_DATA_KEY,
        JSON.stringify({
            sessionKey: 'SK-SR',
            authenticated: true,
            authenticationSource: 'keycloak',
            authData: { id: '9', token: jwt, expiresAt: Date.now() + 60_000 },
        }),
    );

    const apiCalls: Array<{ url: string; auth?: string; realm?: string }> = [];
    axiosInstance.defaults.adapter = async (config: any) => {
        apiCalls.push({
            url: `${config.baseURL || ''}${config.url || ''}`,
            auth: config.headers?.Authorization,
            realm: config.headers?.['UDAN-Realm'],
        });
        return {
            data: [
                {
                    id: 'seq-1',
                    name: 'Checkout Flow',
                    status: 'Active',
                    userclicknodesSet: [],
                },
                {
                    id: 'seq-2',
                    name: 'Reset Password',
                    status: 'Active',
                    userclicknodesSet: [],
                },
            ],
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
        };
    };

    let renderer!: TestRenderer.ReactTestRenderer;
    await TestRenderer.act(async () => {
        renderer = TestRenderer.create(
            React.createElement(
                AuthProvider,
                null,
                React.createElement(SearchResults, { searchKeyword: '' }),
            ),
        );
    });
    await TestRenderer.act(async () => {
        await new Promise((r) => setTimeout(r, 40));
    });

    assert.ok(
        apiCalls.some(
            (c) =>
                c.url.includes('/search/all') &&
                c.auth === `Bearer ${jwt}` &&
                c.realm === 'UDAN',
        ),
    );
    const renderedText = collectText(renderer.root);
    assert.match(renderedText, /Checkout Flow/);
    assert.match(renderedText, /Reset Password/);

    // Verify empty results state on debounced keyword change
    axiosInstance.defaults.adapter = async (config: any) => ({
        data: [],
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
    });
    await TestRenderer.act(async () => {
        renderer.update(
            React.createElement(
                AuthProvider,
                null,
                React.createElement(SearchResults, {
                    searchKeyword: 'nonexistent',
                }),
            ),
        );
    });
    await TestRenderer.act(async () => {
        await new Promise((r) => setTimeout(r, 550));
    });
    await TestRenderer.act(async () => {
        await new Promise((r) => setTimeout(r, 40));
    });
    assert.match(collectText(renderer.root), /No recordings found\./);

    await TestRenderer.act(async () => {
        renderer.unmount();
    });
});
