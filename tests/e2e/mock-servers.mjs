// Local offline mock HTTP server for Chromium extension E2E tests:
//   - Host fixture page (buttons, form, link, UDASdkReady config hook)
//   - Mock OIDC / Keycloak discovery, /auth, /token (PKCE S256 + refresh), /logout
//   - Mock UDAN Server REST API (/api/user/getsessionkey, checkauthid, checkusersession, users/me, search/all, clickevents)
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const MOCK_SEQUENCES = [
    {
        id: '9101',
        name: 'E2E Checkout Flow',
        status: 'Active',
        usersessionid: '9001',
        userclicknodesSet: [],
    },
    {
        id: '9102',
        name: 'E2E Account Settings',
        status: 'Active',
        usersessionid: '9001',
        userclicknodesSet: [],
    },
];

// Recordings with steps, for the screenshot specs (tests/screenshots). Served only when a spec sets
// `behaviour.search` to "steps"; the default list above stays as the E2E check expects it.
// `objectdata` is a JSON string, as in the backend.
function mockStep(id, label) {
    return {
        id,
        clickednodename: label,
        domain: '127.0.0.1',
        urlpath: '/',
        html5: '0',
        clickedpath: '',
        objectdata: JSON.stringify({ meta: { displayText: label }, node: {} }),
    };
}

const MOCK_SEQUENCES_WITH_STEPS = [
    {
        id: '9101',
        name: 'E2E Checkout Flow',
        status: 'Active',
        usersessionid: '9001',
        upVoteCount: 0,
        downVoteCount: 0,
        userclicknodesSet: [
            mockStep(9201, 'Open the cart'),
            mockStep(9202, 'Enter the address'),
            mockStep(9203, 'Pay'),
        ],
    },
    {
        id: '9102',
        name: 'E2E Account Settings',
        status: 'Active',
        usersessionid: '9001',
        upVoteCount: 0,
        downVoteCount: 0,
        userclicknodesSet: [
            mockStep(9211, 'Open the profile'),
            mockStep(9212, 'Change the language'),
        ],
    },
];

function makeJwt(payload) {
    const encode = (obj) =>
        Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.e2e-sig`;
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

function hostPageHtml() {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>UDAN E2E Host Fixture</title>
    <script>
      (function () {
        var params = new URLSearchParams(window.location.search);
        var env = params.get("udaEnvironment");
        var realm = params.get("udaRealm");
        var apiBaseUrl = params.get("udaApiBaseUrl");
        var keycloakUrl = params.get("udaKeycloakUrl");
        var clientId = params.get("udaClientId");
        window.addEventListener("UDASdkReady", function (event) {
          window.__udaReadyDetail = event.detail || true;
          if (!env && !realm && !apiBaseUrl && !keycloakUrl && !clientId) return;
          var cfg = {};
          if (env) cfg.environment = env;
          if (realm) cfg.realm = realm;
          if (apiBaseUrl) cfg.apiBaseUrl = apiBaseUrl;
          if (keycloakUrl) cfg.keycloakUrl = keycloakUrl;
          if (clientId) cfg.clientId = clientId;
          window.UDAPluginSDK(cfg);
          window.__udaAppliedHostConfig = cfg;
        });
      })();
    </script>
  </head>
  <body>
    <main>
      <h1>UDAN E2E Host Page</h1>
      <p id="host-status">Ready</p>
      <button type="button" id="primary-btn" onclick="document.getElementById('host-status').textContent='Clicked Primary'">Primary Action</button>
      <button type="button" id="secondary-btn">Secondary Action</button>
      <form id="sample-form" onsubmit="event.preventDefault(); document.getElementById('host-status').textContent='Submitted';">
        <label for="email-input">Email</label>
        <input id="email-input" type="email" placeholder="tester@example.test" />
        <button type="submit" id="submit-btn">Submit Form</button>
      </form>
      <a id="sample-link" href="#section-two">Jump to Section Two</a>
    </main>
  </body>
</html>`;
}

export async function startMockServers() {
    const authCodes = new Map();
    const activeRefreshTokens = new Map();
    const revokedRefreshTokens = new Set();
    const recordedRequests = [];

    // What the screenshot specs change per screen. The defaults are what the E2E check uses.
    //   search: "default" | "steps" (recordings with steps) | "empty" (no recordings) | "error" (HTTP 500)
    //   save:   "ok" | "fail" (HTTP 500 on the save calls) | "hold" (save calls wait for releaseSave())
    const behaviour = { search: 'default', save: 'ok' };
    let saveGate = null;
    const holdSave = () => {
        if (behaviour.save !== 'hold') return Promise.resolve();
        saveGate ??= new Promise((resolve) => {
            releaseSaveGate = resolve;
        });
        return saveGate;
    };
    let releaseSaveGate = () => {};

    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers':
            'Authorization, UDAN-Realm, Content-Type, X-SDK-Client',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    };

    const json = (res, status, data) => {
        res.writeHead(status, {
            'Content-Type': 'application/json',
            ...corsHeaders,
        });
        res.end(JSON.stringify(data));
    };

    const server = createServer(async (req, res) => {
        const url = new URL(
            req.url || '/',
            `http://${req.headers.host || '127.0.0.1'}`,
        );
        const path = url.pathname;
        const method = (req.method || 'GET').toUpperCase();
        const rawBody =
            method === 'POST' || method === 'PUT' ? await readBody(req) : '';

        recordedRequests.push({
            method,
            path,
            query: url.search,
            realm: req.headers['udan-realm'] || '',
            authorization: req.headers.authorization || '',
            contentType: req.headers['content-type'] || '',
            body: rawBody,
        });

        if (method === 'OPTIONS') {
            res.writeHead(204, corsHeaders);
            res.end();
            return;
        }

        // ---- Host HTML fixture ----
        if (method === 'GET' && (path === '/' || path === '/host.html')) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(hostPageHtml());
            return;
        }
        if (method === 'GET' && path === '/favicon.ico') {
            res.writeHead(204);
            res.end();
            return;
        }

        // ---- Mock OIDC / Keycloak ----
        const realmMatch = /^\/realms\/([^/]+)\/(.+)$/.exec(path);
        if (realmMatch) {
            const realm = decodeURIComponent(realmMatch[1]);
            const subPath = realmMatch[2];
            const issuer = `http://127.0.0.1:${server.address().port}/realms/${encodeURIComponent(realm)}`;

            if (
                method === 'GET' &&
                subPath === '.well-known/openid-configuration'
            ) {
                return json(res, 200, {
                    issuer,
                    authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
                    token_endpoint: `${issuer}/protocol/openid-connect/token`,
                    end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
                });
            }

            if (
                method === 'GET' &&
                subPath === 'protocol/openid-connect/auth'
            ) {
                const redirectUri = url.searchParams.get('redirect_uri');
                const state = url.searchParams.get('state') || '';
                const nonce = url.searchParams.get('nonce') || '';
                const clientId = url.searchParams.get('client_id') || '';
                const codeChallenge =
                    url.searchParams.get('code_challenge') || '';
                const codeChallengeMethod =
                    url.searchParams.get('code_challenge_method') || '';
                const prompt = url.searchParams.get('prompt') || '';

                if (!redirectUri)
                    return json(res, 400, { error: 'invalid_request' });
                const target = new URL(redirectUri);

                if (prompt === 'none') {
                    target.searchParams.set('error', 'login_required');
                    if (state) target.searchParams.set('state', state);
                    res.writeHead(302, { Location: target.toString() });
                    res.end();
                    return;
                }

                const code = `mock-code-${randomBytes(8).toString('hex')}`;
                authCodes.set(code, {
                    clientId,
                    redirectUri,
                    nonce,
                    codeChallenge,
                    codeChallengeMethod,
                    sub: 'e2e-user-sub-1',
                    email: 'e2e-tester@example.test',
                });
                target.searchParams.set('code', code);
                if (state) target.searchParams.set('state', state);
                res.writeHead(302, { Location: target.toString() });
                res.end();
                return;
            }

            if (
                method === 'POST' &&
                subPath === 'protocol/openid-connect/token'
            ) {
                const form = new URLSearchParams(rawBody);
                const grantType = form.get('grant_type');
                const clientId = form.get('client_id') || '';

                if (grantType === 'authorization_code') {
                    const code = form.get('code') || '';
                    const verifier = form.get('code_verifier') || '';
                    const saved = authCodes.get(code);
                    authCodes.delete(code);
                    if (!saved || saved.clientId !== clientId) {
                        return json(res, 400, { error: 'invalid_grant' });
                    }
                    if (saved.codeChallengeMethod === 'S256') {
                        const computed = createHash('sha256')
                            .update(verifier)
                            .digest('base64url');
                        if (computed !== saved.codeChallenge) {
                            return json(res, 400, {
                                error: 'invalid_grant',
                                error_description: 'PKCE mismatch',
                            });
                        }
                    }
                    const refreshToken = `mock-rt-${randomBytes(8).toString('hex')}`;
                    activeRefreshTokens.set(refreshToken, {
                        clientId,
                        sub: saved.sub,
                        email: saved.email,
                    });
                    const accessToken = makeJwt({
                        iss: issuer,
                        azp: clientId,
                        sub: saved.sub,
                        email: saved.email,
                    });
                    const idToken = makeJwt({
                        iss: issuer,
                        aud: clientId,
                        sub: saved.sub,
                        nonce: saved.nonce,
                        email: saved.email,
                    });
                    return json(res, 200, {
                        access_token: accessToken,
                        refresh_token: refreshToken,
                        id_token: idToken,
                        token_type: 'Bearer',
                        expires_in: 300,
                        refresh_expires_in: 86400,
                    });
                }

                if (grantType === 'refresh_token') {
                    const rt = form.get('refresh_token') || '';
                    const info = activeRefreshTokens.get(rt);
                    if (
                        !info ||
                        revokedRefreshTokens.has(rt) ||
                        info.clientId !== clientId
                    ) {
                        return json(res, 400, { error: 'invalid_grant' });
                    }
                    const nextAccess = makeJwt({
                        iss: issuer,
                        azp: clientId,
                        sub: info.sub,
                        email: info.email,
                    });
                    return json(res, 200, {
                        access_token: nextAccess,
                        refresh_token: rt,
                        token_type: 'Bearer',
                        expires_in: 300,
                    });
                }

                return json(res, 400, { error: 'unsupported_grant_type' });
            }

            if (
                method === 'POST' &&
                subPath === 'protocol/openid-connect/logout'
            ) {
                const form = new URLSearchParams(rawBody);
                const rt = form.get('refresh_token') || '';
                if (rt) {
                    activeRefreshTokens.delete(rt);
                    revokedRefreshTokens.add(rt);
                }
                res.writeHead(204, corsHeaders);
                res.end();
                return;
            }
        }

        // ---- Mock UDAN Server REST API (/api/*) ----
        if (path.startsWith('/api/')) {
            const realmHeader = req.headers['udan-realm'];
            if (!realmHeader || !String(realmHeader).trim()) {
                return json(res, 400, {
                    error: 'UDAN-Realm header is required',
                });
            }

            if (method === 'GET' && path === '/api/user/getsessionkey') {
                res.writeHead(200, {
                    'Content-Type': 'text/plain',
                    ...corsHeaders,
                });
                res.end('E2ESESSIONKEY1234567');
                return;
            }

            // Authenticated endpoints require Bearer token
            const authHeader = req.headers.authorization || '';
            if (!/^Bearer \S+/.test(authHeader)) {
                return json(res, 401, { error: 'Unauthorized' });
            }

            if (method === 'POST' && path === '/api/user/checkauthid') {
                const body = JSON.parse(rawBody || '{}');
                return json(res, 200, {
                    id: 9001,
                    authid: body.authid || 'e2e-user-sub-1',
                    authsource: body.authsource || 'keycloak',
                    emailid: body.emailid || null,
                });
            }

            if (method === 'POST' && path === '/api/user/checkusersession') {
                const body = JSON.parse(rawBody || '{}');
                return json(res, 200, {
                    usersessionid: body.usersessionid || 'E2ESESSIONKEY1234567',
                    userauthid: body.userauthid || 9001,
                });
            }

            if (method === 'GET' && path === '/api/users/me') {
                return json(res, 200, { userName: 'e2e-tester@example.test' });
            }

            if (method === 'GET' && path === '/api/search/all') {
                const domain = url.searchParams.get('domain');
                const userSessionId = url.searchParams.get('userSessionId');
                if (!domain || !userSessionId) {
                    return json(res, 400, {
                        error: 'domain and userSessionId are required',
                    });
                }
                if (behaviour.search === 'error') {
                    return json(res, 500, { error: 'Search is not available' });
                }
                if (behaviour.search === 'empty') {
                    return json(res, 200, []);
                }
                const source =
                    behaviour.search === 'steps'
                        ? MOCK_SEQUENCES_WITH_STEPS
                        : MOCK_SEQUENCES;
                const query = (url.searchParams.get('query') || '')
                    .trim()
                    .toLowerCase();
                const filtered = query
                    ? source.filter((s) => s.name.toLowerCase().includes(query))
                    : source;
                return json(res, 200, filtered);
            }

            if (method === 'PUT' && path === '/api/clickevents/userclick') {
                res.writeHead(204, corsHeaders);
                res.end();
                return;
            }

            if (
                method === 'POST' &&
                (path === '/api/clickevents/clickednode' ||
                    path === '/api/clickevents/recordsequencedata')
            ) {
                await holdSave();
                if (behaviour.save === 'fail') {
                    return json(res, 500, {
                        error: 'The recording could not be saved',
                    });
                }
                return json(res, 200, JSON.parse(rawBody || '{}'));
            }

            return json(res, 404, { error: 'Not found' });
        }

        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    return {
        port,
        baseUrl,
        apiBaseUrl: `${baseUrl}/api`,
        keycloakUrl: baseUrl,
        recordedRequests,
        revokedRefreshTokens,
        behaviour,
        /** Changes the answers of the mock API for the next requests (see `behaviour`). */
        setBehaviour: (next) => Object.assign(behaviour, next),
        /** Lets the save calls that wait because `behaviour.save` is "hold" go on. */
        releaseSave: () => {
            releaseSaveGate();
            saveGate = null;
        },
        close: () => new Promise((resolve) => server.close(resolve)),
    };
}
