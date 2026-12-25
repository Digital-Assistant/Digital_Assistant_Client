# Digital Assistant Client (UDAN)

Browser extension UI for the Universal Digital Assistant Network. The core logic comes from the published SDK, `@udan/digital-assistant-sdk` (source: https://github.com/Digital-Assistant/Digital-Assistant-SDK), so no local SDK checkout is needed to build it. To try an SDK change inside the extension, see "Trying an SDK change".

This repo is part of UDAN. The full multi-repository setup (infrastructure, Server, SDK, Client) is in the udan-workspace repository: <https://github.com/Digital-Assistant/udan-workspace>. This repo also works on its own.

## Integrating a site and required settings

The SDK needs `realm` and `clientId` for the customer; since SDK 0.13.0 `clientSecret` is optional and deprecated. There are no defaults: without `realm` and `clientId` the SDK sends no request and logs which keys are missing. Host page setup (script tags, `UDAAuthDataConfig`, `UDAPluginSDK`, the `UDASdkReady` rule) is in the SDK's [`USAGE.md`](https://github.com/Digital-Assistant/Digital-Assistant-SDK/blob/main/USAGE.md), with a runnable [`sample/index.html`](https://github.com/Digital-Assistant/Digital-Assistant-SDK/blob/main/sample/index.html).

## Build

```
npm install
npm run build        # default build -> build/
npm run build:dev    # development
npm run build:prod   # production -> dist/ (local build folder, not committed)
npm run build:qa     # QA -> dist/
```

`npm start` runs webpack in watch mode.

The extension's content script (`UDAPluginSDK.js`) runs on every page. It imports only the SDK entry `@udan/digital-assistant-sdk/browser-env` (browser and screen checks), so it is about 17 KB; the panel (`UDASdk.js`) is added to a page only when those checks pass.

## Environment settings

The build reads public settings from `environments/<build>.env`: `local.env` for `npm run build`, `development.env`, `production.env` for `npm run build:prod`, `qa.env`. Copy `environments/env.example` (the schema, tracked) to that name and fill in the values; the copies are gitignored. Only the keys in `env.example` are inlined (webpack `DefinePlugin`, rules in `scripts/build-env.js`); an environment variable with the key's name overrides the file.

| Keys | What |
|---|---|
| `baseProdURL`, `baseTestURL` | Backend REST base, including `/api` |
| `tokenProdUrl`, `tokenTestUrl` | Token service |
| `llmProdUrl`, `llmTestUrl` | LLM search |
| `keycloakProdUrl`, `keycloakTestUrl` | Keycloak base URL |
| `keycloakRealm`, `keycloakClientId` | Keycloak realm, and the client id the SDK sends to the token service (Chrome identity sign-in) |
| `keycloakPublicClientId` | Public Keycloak client of the worker's PKCE sign-in (standard flow + PKCE S256, no secret, e.g. `udan-extension`). Empty = no Keycloak sign-in, only the Chrome identity flow |
| `keycloakIdpHint` | Optional identity provider alias sent as `kc_idp_hint` (the Google IdP on TEST/PROD). Empty = Keycloak's own sign-in page |
| `googleAnalyticsMeasurementId`, `enableGoogleAnalytics` | Google Analytics |

Each URL has a PROD and a TEST value, so one build serves both; the environment is chosen at runtime (next section). The values are exposed as `src/config/buildConfig.ts` and handed to the SDK at start-up. The two Google Analytics keys are carried there but nothing reads them yet.

**No secrets.** Everything in these files ends up in the extension, which anyone can unzip. `scripts/ci/check-env-keys.sh` fails the release build if a secret key (`keycloakClientSecret`, `profanityKey`, `googleTranslateApiKey`, `googleAnalyticsSecretKey`, `clientSecret`) has a value or is referenced in `src/`.

Older env files: rename `keyCloakUrl` to `keycloakProdUrl` / `keycloakTestUrl`, split `tokenUrl` and `llmUrl` into the `Prod`/`Test` pairs, add `keycloakPublicClientId` and `keycloakIdpHint` (empty is allowed; `check-env-keys.sh` needs every schema key present), and delete the secret keys. `baseURL`, `profanity*` and `googleTranslate*` are no longer read.

## TEST or PROD at runtime

One bundle serves both backends. The extension decides when it starts, first match wins:

| Order | Source | Notes |
|---|---|---|
| 1 | The host page: `window.UDAPluginSDK({ environment: 'TEST' })` | Only for pages that talk to the extension; call it after `UDASdkReady` (below). Ignored when the build is stamped TEST and the page asks for PROD |
| 2 | The options page override (`chrome.storage.local`, key `udanEnvironment`) | Extension options: Automatic, TEST or PROD; a change applies within seconds, no reload of the extension. A stored PROD is ignored when the build is stamped TEST |
| 3 | The **tier stamp**: `tier.json` at the root of the package, exactly `{"tier":"TEST"}` or `{"tier":"PROD"}` | Written by the store packaging (the TEST and the PROD store zip come from the same bundle and differ only by this file, the manifest name and a build-info line). Read by the worker with a fetch of its own package file (`src/config/tierStamp.ts`). Missing, unreadable or invalid (bad JSON, extra keys, other case or value) = no stamp |
| 4 | Install type: an **unpacked** install (`chrome.management.getSelf().installType === 'development'`) is TEST, any other install is PROD | Needs no extra permission; background service worker only |
| 5 | Default: PROD | Same as the SDK |

**Tier stamp.** The stamp is the default tier of a store install, so the TEST store item ("UDA TEST") and the PROD item ("Universal Digital Assistant by Nistapp (UDAN)") run the same code and differ only in this default. A stamp `TEST` **locks** the extension to TEST: the options page hides the PROD choice, and a PROD request from the options override or from a host page is ignored (the worker and the page side both check). A stamp `PROD` accepts the overrides as before. Without a stamp nothing changes: an unpacked development build (the `test-current` zip has no stamp) is TEST, anything else is PROD. A stamped zip that is loaded unpacked follows its stamp (a PROD-stamped zip gives PROD), so the file you unpack declares its tier. The stamp holds no secret and no URL; the URLs still come from the build settings. The `source` reported by the options page and by `UDASdkReady` is `stamp` when the stamp decided.

The URLs for the chosen environment come, per key, from the page (`apiBaseUrl`, `tokenUrl`, `llmUrl`, `keycloakUrl`), then from the build settings above, then from the SDK's own defaults. A key the page set is never overwritten. When the environment (or a backend, realm or client setting) changes while the panel is open, the panel drops the stored session of the old backend, asks the worker for the session again and runs the search again; no page reload is needed. This is `AuthContext` listening to `UDAConfigUpdated`. The Client never calls `authManager.init` (sign-in runs in the worker), so there is nothing else to re-run.

- **Several tabs.** Tabs can run on different environments (a host page that sets `environment`). The background worker keeps a session and tokens for each environment, so a sign-in or sign-out in a TEST tab does not change the PROD tabs, and each message runs with the tokens of its own environment. The worker handles one message at a time; tabs that wait behind a failing Server or Keycloak share the failed attempt. Limits of this separation: [ADR 0009](docs/adr/0009-state-ownership.md).
- **TEST badge.** When the extension runs against TEST, the panel header and the login screen show a `TEST` badge and the toolbar icon shows `TEST`. No badge means PROD.
- **`UDASdkReady`.** After the extension has applied the environment it fires a `window` event `UDASdkReady` with `detail: { environment: 'TEST' | 'PROD', source: 'page' | 'override' | 'stamp' | 'install-type' | 'default' }` and sets `window.UDASdkIsReady = true` (for pages that attach late). A host page must call `UDAAuthDataConfig` and `UDAPluginSDK` only after it: earlier calls reach a copy of the SDK that is replaced later and are lost. Guide: SDK `USAGE.md`.
- **Manifest.** The runtime choice added `action` (toolbar badge) and `options_ui`; no new permission. The `key` field pins the extension id (next section).
- **Rule of thumb for testers.** Unpacked build from `test-current` = TEST (no stamp). A build installed from the Chrome Web Store follows its stamp: the TEST item is TEST and cannot be switched to PROD, the PROD item is PROD.

## Installing in Chrome (unpacked)

1. Get a zip. Testers: the newest TEST build is on the [`test-current`](../../releases/tag/test-current) prerelease (every build also has its own `test-v<version>` prerelease). Developers: the `client-zip` artifact of a CI run, or `scripts/ci/package-extension.sh` locally (`out/udan-extension-<version>.zip`). Unzip it into a new folder. A plain `npm run build:prod` also works: use `dist/` (it also holds `assets/UDALoad.js`, which only hosted pages use and the zip does not carry).
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the folder.
3. The card shows the build identity, for example `1.1.0 (abc1234) run 173.2 cfg 8b97165d` (the `version_name`; it is also the first line of the release page); **Details** shows the full `1.1.0.<run>`. Same version but a different card text means a different build: reinstall.

Unpacked extensions do not update themselves: remove the old one and load the new folder.

### Developers: build and load your own copy

```
npm install
cp environments/env.example environments/production.env   # fill in public values; see "Environment settings"
npm run build:prod                                        # -> dist/
```

Then load `dist/` unpacked as above, or run `scripts/ci/package-extension.sh` to get the same zip CI makes (the files of `dist/` without the `UDALoad` files, see "Store zips"). A plain `npm run build` writes to `build/` and `npm start` rebuilds on change; reload the extension on `chrome://extensions` after each rebuild. `npm run knip` reports unused files and packages. `npm run typecheck` runs `tsc --noEmit` for `src` (`tsconfig.json`, `strict` on) and for `tests` (`tsconfig.tests.json`); the `UDA*` globals are declared once in `src/types/globals.d.ts`, and a type error is fixed with a real type, never with `any`, a `!` non-null assertion, `@ts-ignore` or `@ts-expect-error`. `npm run lint` runs ESLint over `src`, `tests` and `scripts`: it fails on an error and on more warnings than the limit in the `lint` script, and that limit only goes down ([ADR 0005](docs/adr/0005-lint-format-and-type-rules.md)). `npm run format:check` checks the formatting with Prettier (SDK settings in `.prettierrc.cjs`, excluded paths in `.prettierignore`), and `npm run format` rewrites the files. `npm test` runs the unit suite in `tests/` (`node --test`): the runtime-environment rules and the tier stamp, the SDK pin guard and the SDK alias, the sign-in lifecycle, the background worker's messaging and storage, the panel components against a mocked browser, and the UI behaviour tests in `tests/ui/` (below). `npm run test:coverage` runs the same suite with a line-coverage limit on `src/` (the number is in the script): `tests/coverageAllSrc.test.ts` loads each file of `src/` once, so a file that no other test imports still counts, and a file that cannot run in Node counts at 0% for its unrun lines. The limit only rises ([CONTRIBUTING.md](CONTRIBUTING.md), "How the coverage count works"); `npm run test:coverage:files` lists the coverage of each file. `npm run test:e2e` runs the Playwright extension check against a built zip. `npm run test:screenshots` compares each screen of the panel with its baseline image (below, "Screenshot tests"). `npm run test:ui` runs only the UI behaviour tests; `npm run test:ui:file -- tests/ui/<name>.test.ts` runs one file. The old Jest tests tested code that now lives in the SDK, which has its own. The other checks are the CI build, the type check and the sanity check below. `build:prod` and `build:qa` drop only `console.log`, `console.debug` and `console.info` calls (terser `compress.pure_funcs`); `console.error` and `console.warn` stay, and no log line prints a token, a session key, a user id, an email or a whole session object. `build` and `build:dev` keep every `console.*` call. `npm run size` (it runs `npm run build:prod` first) checks the size of each bundle in `dist/assets/` against the `size-limit` key of `package.json` (the production size plus 2%), and `npm run html:check` validates `public/options.html` with `html-validate`.

**UI behaviour tests (`tests/ui/*.test.ts`).** They render the real panel components in a `jsdom` window and drive them with `@testing-library/user-event`; they assert on visible text, roles and the calls that reach the SDK. They run in the same `node --test` runner as the rest (no Jest, no Vitest), so `npm test` and `npm run test:coverage` include them. The flows covered: record, name, save and a failed save; open a recording, play, pause, replay and the completed state; edit a step (save, cancel, validate); labels and permissions; vote, delete and share; the panel shell (`Layout`, `HomePageUser`); and the content script `src/ExtensionSDK.ts`, loaded unchanged, with every page event it listens for, a trusted click on the panel before each sign-in, and the checks of each page event (a fake clock moves the 2-second click window).
- The SDK is mocked at its boundary: `tests/helpers/ui-mocks-loader.mjs` (a module resolve hook) makes `@udan/digital-assistant-sdk` and `@udan/digital-assistant-sdk/browser-env` resolve to `tests/helpers/sdkBoundary.ts` and `src/services/coreSDK.ts` to `tests/helpers/coreSdkMock.ts`. `sdkBoundary.ts` re-exports the real SDK and replaces only the functions that reach the backend or the page (`vote`, `finalSaveSequence`, `updateRecording`, `fetchSearchResults`, `checkBrowser`, ...) with recording doubles: a test sets `impl.<name>` for its case and reads `calls.<name>`. `coreSdkMock.ts` records the actions the UI dispatches and lets a test play the SDK's store with `setCoreState()`. No network call leaves the process: the SDK's HTTP client, `fetch` and `XMLHttpRequest` fail loudly, and each file asserts that none was tried.
- `tests/helpers/jsdomEnv.ts` creates the jsdom window and installs it as the globals (`window`, `document`, `navigator`, `localStorage`, `CustomEvent`, `MutationObserver`, `getComputedStyle`, `ResizeObserver`, ...) together with the chrome mock of `mockBrowser.ts`; `tests/helpers/uiFixtures.ts` has a sample recording and config. A test file calls `registerUiLoaders()` and `installJsdomEnv()` before it imports anything from `src/`, and does not mix them with `installDomMocks()`. Timers use the `node:test` fake clock (`mock.timers`), never a sleep; with the fake `setTimeout` on, click with `fireEvent`, because `user-event` waits on a real timer.


## Sign-in and where the config lives

- **Two sign-in paths, both in the background worker.** The panel's Sign-in button sends the page event `RequestUDASessionData` with `UDASignIn`.
  - **Chrome identity** (`src/browser-auth/LoginWithBrowser.ts`, `chrome.identity.getProfileUserInfo`): used when the browser has a signed-in profile **and** the build carries the token service's `clientSecret` (only a local test build that adds it; no shipped build has one). Unchanged otherwise; it stays until the old token-service path is retired (track phase PK15). In a build without the secret the worker never starts it, on the Sign-in button or on page load (it could only end in a refused `POST /user/token`), so a signed-in Chrome profile signs in through Keycloak.
  - **Keycloak, authorization code + PKCE** (`src/browser-auth/LoginWithKeycloak.ts`): used when the Chrome identity flow is not (no Chrome identity, no client secret in the build, or the worker gets `UDASignInKeycloak`, the user's explicit choice), and only if the build has `keycloakPublicClientId`. It runs `chrome.identity.launchWebAuthFlow` against the public client: S256 challenge from a random verifier, `state` and `nonce` checked, scope `openid offline_access`, `kc_idp_hint` from `keycloakIdpHint`, or `google` when the build has none (users sign in with Google and have no Keycloak password, so the window goes straight to Google; a realm without that alias ignores the hint and shows its own page), `login_hint` from the Chrome email when there is one. It tries silently first (`interactive: false`, `prompt=none`) and opens a window only because the user pressed Sign in. The code is exchanged at Keycloak's `/token` with **no client secret**. The worker then calls `checkauthid` and `checkusersession` with the access token; the Server takes the user from the token (`sub`, authsource `keycloak`) and the session's `authData.id` is the numeric user row id the Server uses as owner key, so owner buttons work.
  - Without a public client in the build, or with neither path possible, the worker answers "login" and the login screen stays.
- **Sign-in needs a real click on the panel.** Any script on a host page can dispatch the page events, so the content script (`src/ExtensionSDK.ts`) treats each of them as untrusted. It forwards `UDASignIn` and `UDASignInKeycloak` to the worker only if a trusted click (`event.isTrusted`) whose path goes through the panel (`#udan-react-root`) happened at most 2 seconds ago; one click allows one request. A keyboard activation of the button also gives a trusted click, so it works. Without such a click nothing reaches the worker and the page gets the alert `signin-failed`, so the button does not stay on "Signing in…". A page cannot start a sign-in, and it cannot choose a worker action: each page event maps to fixed actions (`RequestUDASessionData` forwards only `getusersessiondata`, `UDAGetNewToken`, `UDASignIn`, `UDASignInKeycloak` and `UDASignOut`; `UDAGetNewToken` always means `UDAGetNewToken`; `CreateUDASessionData` always means `createSession` with a checked session; `UDAPageEnvironment` accepts only `TEST`, `PROD` or an empty value), and an event of a wrong shape is dropped without a log line. `UDADebugSetEvent` is removed. The rule is in `src/messaging/trustedClick.ts` and `src/messaging/pageEventChecks.ts` ([ADR 0006](docs/adr/0006-one-message-contract.md)). Known limits: the panel runs in the host page, so a page can still draw over it, or give an element of its own the id `udan-react-root`, to turn a real click of the user into a sign-in request; and a page can still request the access token with `UDARequestAccessToken`.
- **Sign-in screen and messages.** A signed-out panel shows "Sign in with Google" (`LoginScreen`); the button is disabled and reads "Signing in…" until the worker answers (the page's own immediate `login` answer to the press does not count). The worker reports a problem with a `UDAAlertMessageData` code, and `AuthContext` shows the plain-words text above the button (`role="alert"`): `signin-no-identity` (no Chrome profile is signed in and the build has no other sign-in), `signin-cancelled` (the sign-in window was closed), `signin-network` (Keycloak or the Server did not answer), `signin-failed` (anything else, also sent by the content script when the worker's answer is a failure or it cannot answer), `signin-reload` (the content script cannot reach the worker because the extension was reloaded or updated; reload the page), `session-expired` (Keycloak refused the refresh token while the panel was renewing; the worker signs out and the panel returns to the Sign-in button). The code `login` only means "not signed in" and shows no message. Logout is in the panel's Settings menu ("Sign Out").
- **Where the Keycloak tokens live.** Only in the worker: `chrome.storage.local`, keys `udanKeycloakTokens-TEST` and `udanKeycloakTokens-PROD` (access, refresh/offline and id token, expiry, subject). The session is stored beside them, under `udaUserData-TEST` and `udaUserData-PROD`. The worker moves the keys of earlier versions (`udanKeycloakTokens`, `udaUserData`) to the environment whose Keycloak and client the tokens belong to, so a signed-in user stays signed in. The refresh token never leaves the worker. The worker refreshes a minute before the access token expires, and on demand after a worker restart (it reads the tokens from storage). A Keycloak request is aborted after 15 seconds. A refused refresh (`invalid_grant`: revoked, idle too long) signs the user out of that environment.
- **Panel token.** The panel runs in the host page and calls the Server itself, so it gets the short-lived access token only, in the session the worker sends (`UDAAuthenticatedUserSessionData`). `AuthContext` hands it to the SDK's host-token API (`setAuthToken` with its expiry) and registers a renewer: before expiry the SDK fires `UDARequestAccessToken`, the content script asks the worker (`UDARenewAccessToken`) and answers with `UDAAccessTokenData` (`{token, expiresAt}` or null). A `401` still fires `UDAGetNewToken`; for a Keycloak session the worker refreshes and sends the session again.
- **Sign-out** (`UDASignOut`, sent by the panel's Logout): for the environment of that tab only, the worker forgets the stored session and tokens, then posts the refresh token to Keycloak's logout endpoint, which ends the offline session and the browser session it came from. A sign-out while a sign-in window is open cancels that sign-in (`signin-cancelled`).
- **No Keycloak `check-sso` on page load** (removed on purpose; the original extension never had it): opening a page makes zero Keycloak requests for a signed-out user. Do not add one back. A signed-in Keycloak user's page load may refresh the access token once it is about to expire.
- **Extension id and redirect URI.** `public/manifest.json` carries a public `key`, which pins the dev/TEST extension id to `lcnkfnijlogkgifbfhkcnmndhabnloco` for every unpacked build, so the redirect URI `https://lcnkfnijlogkgifbfhkcnmndhabnloco.chromiumapp.org/` is the same on every machine. Keycloak's `udan-extension` client must list, for this id and each store id, the redirect URI `https://<id>.chromiumapp.org/*` and the web origin `chrome-extension://<id>` (see "Keycloak CORS" below). The private key never goes into git (owner decision Q6). A Chrome Web Store upload must not carry `key`, because the store item keeps its own id: the store zips (README "Store zips") are cut without it and `check-store-zip.sh` refuses one that has it.
- **Firefox is not supported** (owner decision Q4): `manifest-firefox.json` has no gecko id and no `key`, and Firefox has no `getProfileUserInfo`. The PKCE module uses only `identity.launchWebAuthFlow` / `identity.getRedirectURL`, which Firefox also has, so adding it later needs a gecko id and a Firefox redirect URI in Keycloak. Firefox's extension origin is random per install, so Keycloak cannot list it as a web origin; the proposed answer is in workspace [ADR 0004](https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/adr/0004-extension-sign-in-across-browsers.md).
- **Config reaches the worker only through the build.** The worker (`src/Background.ts` and `src/worker/`) reads `src/config/buildConfig.ts`, which comes from the env settings above. A host page calling `UDAPluginSDK({...})` only changes the page world, not the worker, so realm, URLs and the Keycloak client cannot be set from a site. The host-page copy of the SDK (`src/Headers.ts`) carries its own SDK build.
- **Backend CORS.** The extension calls the backend from a `chrome-extension://` origin, and customer sites from their own origins. The backend must allow those origins (with credentials) and the request headers `Content-Type`, `Authorization`, `X-Requested-With`, `x-sdk-client` and `udan-realm`; otherwise the browser reports a CORS failure and the sanity check prints "TEST backend CORS". See the Server README, "CORS".
- **Keycloak CORS.** The worker's `/token` and `/logout` calls come from `chrome-extension://<id>`, and the manifest grants no host permission for Keycloak. Keycloak must therefore list `chrome-extension://<id>` in the `udan-extension` client's web origins; otherwise it sends no `Access-Control-Allow-Origin`, Chrome drops the tokens, and the panel says "Could not reach the sign-in service". An early local proof worked without it, through the host access of the content-script matches (`*://*/*`); a Windows (WSL 2) run on 2026-12-18 did not, so do not rely on that host access. The workspace realm file sets the web origin for the pinned id, and `./udan up infra` adds it to an older local Keycloak. Other browsers: workspace [ADR 0004](https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/adr/0004-extension-sign-in-across-browsers.md).

## Testing a change locally

The CI sanity check is unauthenticated. To exercise the whole flow against a local backend (no secrets in the repo, no committed flags):

1. Start the backend (Server `README`, "Run locally") and note its `/api` URL and the realm/client id the SDK must use.
2. Bring the SDK you want to test into the build without touching `package.json`: use the local alias or a tarball, see "Trying an SDK change" below. Check with `npm ls @udan/digital-assistant-sdk`.
3. `npm run build:dev` with a local env file, then load `build/` unpacked (`chrome://extensions`).
4. For automation use Playwright Chromium with the extension loaded in a persistent profile (`scripts/ci/smoke-extension.mjs` is the pattern) and stub `chrome.identity.getProfileUserInfo` in the service worker, so the Google sign-in needs no real account. For the Keycloak sign-in stub `chrome.identity.launchWebAuthFlow` instead (the runner's `keycloak-pkce` driver, next section).
5. Test the Keycloak sign-in (no secret anywhere): put `keycloakPublicClientId=udan-extension` (and an empty `keycloakIdpHint=`: the worker then sends `google`, which a local realm without a Google IdP ignores) in your gitignored `environments/local.env`; register the redirect URI of the pinned id, `https://lcnkfnijlogkgifbfhkcnmndhabnloco.chromiumapp.org/*`, and the web origin `chrome-extension://lcnkfnijlogkgifbfhkcnmndhabnloco` on the local `udan-extension` client (the workspace realm file and `./udan up infra` do both); build; load `build/` unpacked. The panel shows "Sign in with Google"; the button opens Keycloak's page (or Google, where the realm has that IdP) in a window, with or without a Chrome profile signed in. `npm run e2e:behaviour -- --auth keycloak-pkce` does the same unattended (next sections). The old Chrome identity path (kept until PK15) still needs `clientSecret` for the token service in an untracked local build; never share or upload such a build.

### Trying an SDK change

The Client takes the SDK from npm at an exact version. Three loops let you run an SDK change in the extension before it is released (decision: [ADR 0002](docs/adr/0002-local-sdk-alias-and-sdk-pin-guard.md)):

**(a) Local alias, fastest.** In the SDK checkout run its `npm start` (watch build). In this repo run `UDAN_SDK_PATH=../Digital-Assistant-SDK npm start` (or `npm run build:dev` with the variable set), then reload the unpacked extension. Only a development build accepts the variable: `build:prod`, `build:qa` and any build with `CI` set fail with a message. The variable covers both SDK entries that the Client imports, the main one and `browser-env`; an SDK checkout without a built `browser-env` entry fails the build. React and the libraries both repos use resolve to this repo's `node_modules`, so there is one copy of each.

**(b) SDK CI tarball.** From the udan-workspace repository, `./udan sdk try` installs the tarball that SDK CI built for a run or a pull request. By hand: download the tarball and run `npm install --no-save <sdk>.tgz`. `package.json` and the lockfile do not change. `npm ci` goes back to the pinned npm version, so install the tarball again after each `npm ci`.

**(c) npm `-dev.` prerelease, for TEST.** A maintainer dispatches the SDK prerelease workflow from the SDK `dev` branch; it publishes `<next>-dev.<run>.<sha>` under the npm tag `dev` (SDK ADR 0007). Pin that exact version in `package.json` and the lockfile in a pull request into `dev`, wait for the build, then run `Deploy to TEST`. The prerelease pin must be replaced by a released SDK version before a PROD release.

Nothing local is ever committed: committed Client code always takes the SDK from npm at an exact version, and `scripts/ci/check-sdk-pin.sh` enforces it (exact version, `registry.npmjs.org` only, no `UDAN_SDK_PATH`; with `--tier prod` also no prerelease and, with `--verify-signatures`, a valid npm signature). A build made with (a) or (b) is a test aid only and is never a build to release.

Behaviour checklist (all 14 pass on `dev` with the current SDK against a local backend). `npm run e2e:behaviour` runs it, see the next section.

| # | Check |
|---|---|
| 1 | Extension loads, worker starts |
| 2 | Content script injects, panel mounts (`#udan-react-root`, shadow root) |
| 3 | Panel opens, login screen shown |
| 4 | No console errors on load |
| 5 | Backend reached with the build's own defaults |
| 6 | Early host-page `UDAPluginSDK({environment, realm})` honoured (page world; the worker takes the build config) |
| 7 | Zero Keycloak requests on page load |
| 8 | Login: `getsessionkey` 200, `checkauthid` 200, token service `POST /user/token` 201, `checkusersession` 200, with the `UDAN-Realm` header (Keycloak sign-in: Keycloak `POST /token` 200 instead of `/user/token`, which must not be called; `checkauthid`/`checkusersession` carry the bearer token) |
| 9 | Search list `GET /api/search/all` 200; a text filter shows a saved recording |
| 10 | Record two clicks; steps listed |
| 11 | Save: `clickednode` x2 200, `recordsequencedata` 200 |
| 12 | Saved recording listed and searchable |
| 13 | Playback navigates the steps, `userclick` 204, ends on "Playback completed" |
| 14 | No failed backend calls in the whole run |

Sign-in UI checks (extras after the 14, run by the `keycloak-pkce` driver; `chrome-identity` runs the logout one). All must pass too:

| Extra | Check |
|---|---|
| No identity | With no Chrome identity the "Sign in with Google" button is shown |
| Busy | The button stays disabled ("Signing in…") while the worker signs in |
| Cancel | Closing the sign-in window shows "Sign-in was cancelled" and keeps the button; no tokens are stored |
| Worker error | A sign-in that fails inside the worker (the sign-in window answers on a wrong address) shows "Sign-in did not work" and keeps the button |
| Google | The sign-in window carries `kc_idp_hint=google` (build without `keycloakIdpHint`) and the Chrome profile's email as `login_hint` |
| Refresh | An access token that expired 6 minutes ago (idle longer than its 5 minutes) is renewed with the stored refresh token and the panel gets the new one |
| Logout | Settings > Sign Out shows the Sign-in button; Keycloak logout 2xx, tokens and session gone, the old refresh token is refused |
| Session expired | A refused refresh token shows "Your session has expired" and the Sign-in button |
| Owner | The saved recording's owner equals the panel's user id |

## Behaviour check (local stack)

`scripts/e2e/behaviour-check.mjs` runs the 14 checks above without a person: Chromium (pinned `playwright-core`, new headless mode) loads an unpacked build, opens `scripts/ci/fixtures/host-page.html` from a local server, signs in, records the two buttons, saves, searches and plays the recording.

```
npm run build                        # local.env -> build/ (the backend URLs of your local stack)
npm run e2e:behaviour -- --build <dir> --backend http://localhost:<port>/api [--auth chrome-identity|keycloak-pkce] [--identity <label>] [--keycloak-user <name>] [--out <dir>] [--headed]
```

- **The build must be able to sign in.** `chrome-identity` needs the token service's `clientSecret`, which this repo never holds, so a plain `build/` stops at check 5 ("worker SDK not configured"): pass a copy that your own local tooling completed, keep it out of the repo and delete it after the run. `keycloak-pkce` needs no secret, only a build with `keycloakPublicClientId` (check 5 fails if the worker holds a secret). The runner reads no secret and prints none.
- **Auth drivers** (`--auth`); in both the build is not patched, the runner replaces browser functions in the running worker:
  - `chrome-identity` (default) stubs `chrome.identity.getProfileUserInfo`. It answers "not signed in" while the page loads (check 3), then a labelled test identity (`<label>@example.test`, default label `pk-e2e-a`) when the runner clicks "Sign in with Google".
  - `keycloak-pkce` stubs `getProfileUserInfo` (signed out for the cancel and worker-error checks, then a signed-in profile `<label>@example.test` for the real sign-in, as on a tester's Chrome: the build has no secret, so the worker must still take the Keycloak path) and `chrome.identity.launchWebAuthFlow` with a stub that parks the authorization URL. The runner opens it in a tab, signs in on Keycloak's own page as `--keycloak-user` with the password from the environment variable `UDAN_E2E_KEYCLOAK_PASSWORD` (never printed), catches the redirect to `https://<extension id>.chromiumapp.org/` by route interception and hands it back. A silent request gets Keycloak's own answer (`login_required` on a fresh profile). Needs the client's redirect URI registered for the pinned id. Before check 8 it presses Sign in and closes the window (busy button, cancel message), then makes the next sign-in window answer on a wrong address (worker-error message); after check 14 it adds the extras listed above (Google hints, owner, refresh after idle, logout through the Settings menu, session expired). Check 14 also fails if any call carries a client secret field.
- **Data:** each run saves a new recording named `pk e2e <label> <run id>` on a fresh host-page port (the SDK scopes recordings by host and port), so reruns stay green. The data stays in the local backend.
- **Output** in `--out` (default `out/behaviour/<run id>/`, gitignored): `behaviour-check.json` (checks plus every backend, token-service and Keycloak call: method, path, status, `UDAN-Realm` yes/no) and `behaviour-check.md` (check, result, evidence), plus `failure.png` when a check fails. Hosts are shown as `<backend>`, `<token service>`, `<keycloak>`; tokens and bodies are never recorded.
- **Exit codes:** 0 all 14 pass, 1 a check failed, 2 usage or setup error, 3 backend unreachable (checked before the browser starts).
- Not in CI: it needs the Server, the token service and Keycloak. The first run on a machine needs `npx playwright-core install chromium`.

## Screenshot tests

`tests/screenshots/` holds Playwright specs that take a screenshot of each screen of the panel and compare it with a baseline image: login, list of recordings, empty list, recording detail, step edit, recording in progress, naming, saving, the error states (failed sign-in, failed save, failed search), the dialogs (delete, share) and the "Coming soon" hint of the Report control, which opens no dialog (`report-issue-coming-soon`). They load the built extension zip from `out/` (or `EXTENSION_ZIP`) in Chromium against the offline mock servers of `tests/e2e/mock-servers.mjs`; no call leaves the machine. Viewport, locale, time zone, clock, font, animations, caret and toasts are fixed, and the specs are written so that two runs on the same machine give the same pixels.

```
scripts/ci/generate-env.sh --build production && scripts/ci/package-extension.sh   # the zip in out/ (the CI build job does this)
npm run test:screenshots            # compare every screen with tests/screenshots/baseline/<name>.png
npm run test:screenshots:update     # write images (into SCREENSHOT_DIR, default the baseline folder); never commit a local one
```

- **Baselines** live in one folder, `tests/screenshots/baseline/` (no per-platform suffix). They are made on the CI runner (`ubuntu-24.04`): the fonts of another machine give other pixels, so an image made on a laptop is not a baseline and is never committed. A compare run never creates a baseline: a missing or a different image fails the test (the threshold is 0 differing pixels). Playwright writes no actual image for a missing baseline, so CI makes the images in a second run (below). The specs run headless; no display server (`xvfb-run`) is needed.
- **CI** runs the job `screenshots` on `ubuntu-24.04` after `build`, and it is part of `CI Gate`. The step "Compare the screens with the baselines" fails when an image differs or a baseline is missing, and the job stays failed. After that failure a second step runs the specs again with `--update-snapshots=all` and `SCREENSHOT_DIR=out/screenshots-actual`, which writes the complete set of 14 actual images. The job uploads that folder as the artifact `screenshots-actual` and the diffs of the compare run as `screenshots-diff` (14 days). The images are uploaded only when a compare failed; when all match there is nothing to upload.
- **Creating the baselines for the first time, or approving a screen that changes on purpose:** (1) open the failed CI run of your PR, the job `screenshots`; (2) download the artifact `screenshots-actual` and unzip it; (3) look at every image you copy (it becomes the reference; check against `screenshots-diff` for a changed one); (4) copy the accepted `<name>.png` files into `tests/screenshots/baseline/` (all 14 the first time); (5) commit them in the same PR and name the changed screens in the PR description; (6) the next CI run must pass, with 0 differing pixels.
- The first run on a machine needs `npx playwright-core install --with-deps chromium`.

## Privacy: what the extension stores
For the store listing and the privacy notice (the owner submits; draft text in `docs/store-listing-draft.md`).
- **In the browser, `chrome.storage.local` (the extension's own storage, not readable by websites):** with the Keycloak sign-in, an access token, a long-lived refresh token (offline) and an ID token from Keycloak, their expiry, the Keycloak user id, and the email and name Keycloak got from Google. With the older Chrome identity sign-in: a session key and a SHA-512 hash of the Chrome profile id and email. Sign Out ends the Keycloak session and deletes the tokens.
- **In the web page the panel runs in:** the short-lived access token only (about 5 minutes, renewed through the extension) and the session data (user row id, hashed email). **Any script on that page can ask the extension for a fresh access token** (`UDARequestAccessToken`), as it could already read the session from the page's `localStorage`; the refresh token never leaves the extension's worker.
- **Sent to the UDAN backend:** the access token on each call, the recordings the user saves, search terms, and the Keycloak user id. The email is sent as a hash.
- **Tier stamp:** the package file `tier.json` (`TEST` or `PROD`) is read from the extension's own package; it stores nothing and sends nothing. The TEST store item is locked to the TEST backend by it.
- **Not stored or sent:** the Google password (Google or Keycloak's own page handles it), browsing history outside the pages where the user records.

## CI and releases

How LOCAL, TEST and PROD differ, and how a build is promoted from one to the next: [`docs/release-and-environments.md`](docs/release-and-environments.md).

Branch from `dev` and open a PR into `dev`; the PR title must be a [Conventional Commit](https://www.conventionalcommits.org/) (`feat: ...`, `fix: ...`) because it becomes the squash commit and drives the changelog.

**Build once.** Every CI run builds the extension once and packs it into one zip, the extension's equivalent of an image digest. Testers and later the store get exactly that zip, never a rebuild. Scripts and details: `scripts/ci/README.md`.

- Zip: `udan-extension-<X.Y.Z.N>.zip`, plus `SHA256SUMS` and `build-info.json` (commit, branch, run, attempt, config hash, SDK version and integrity, names of the env keys that were set). Same commit, run number, attempt and build configuration give the same bytes.
- Version: CI stamps the built manifest with `version = X.Y.Z.<run number>` and `version_name = "X.Y.Z (<short commit>) run <run number>.<attempt> cfg <config hash>"`. X.Y.Z comes from `package.json` (Release Please owns it); the run number makes each build higher than the last. `version_name` is the build identity: a re-run of the same CI run (new attempt, e.g. after fixing an Actions variable) or any changed build setting changes it, while `version` stays. The config hash is 8 hex of a sha256 over the build settings the bundle inlines (`node scripts/build-env.js production --hash`); the values are not recoverable from it. The source manifests only hold the base version, for local builds.
- Store zips: the same run also writes the two Chrome Web Store zips, `udan-extension-<X.Y.Z.N>-store-test.zip` (for the unlisted TEST item "UDA TEST") and `udan-extension-<X.Y.Z.N>-store-prod.zip` (for the PROD item, "Universal Digital Assistant by Nistapp (UDAN)"), each with its line in `SHA256SUMS`. See "Store zips" below.
- Retention: artifact `client-zip`, 90 days for pushes to `dev`, 14 days for PRs. The run summary shows the version, SHA256 and SDK version.
- Build settings in CI come from GitHub Actions **variables** (`BASE_PROD_URL`, `TOKEN_TEST_URL`, ..., `KEYCLOAK_PUBLIC_CLIENT_ID`, `KEYCLOAK_IDP_HINT`: `scripts/ci/generate-env.sh --print-names`), never from secrets. They are set once at the organization level and shared with the SDK repo, which uses the same names.

```mermaid
flowchart LR
    PR["PR into dev<br/>Conventional Commit title"] --> CI{"CI Gate<br/>build and pack, typecheck, lint, size, e2e,<br/>screenshot tests, gitleaks,<br/>workflow lint, npm audit enforced<br/>(scripts/ci/audit-baseline.json)"}
    CI -- no --> PR
    CI -- "yes: squash merge" --> DEV["dev"]
    CI -. "PR runs: artifact client-zip, kept 14 days" .-> PZIP[("client-zip (PR)")]
    DEV --> BUILD["CI on dev: one build<br/>udan-extension-X.Y.Z.run.zip<br/>SHA256SUMS, build-info.json"]
    BUILD --> ZIP[("artifact client-zip<br/>kept 90 days")]
    ZIP -- "Deploy to TEST: manual, dev only<br/>same zip, no rebuild" --> PRE["Prereleases<br/>test-vX.Y.Z.run and test-current"]
    PRE --> SAN{"Sanity check TEST<br/>Chromium loads the same zip"}
    SAN --> TESTERS["Testers: load unpacked,<br/>badge says TEST"]
    SAN -- "red" --> RB["Rollback: Deploy to TEST<br/>with the previous version"]
    RB --> PRE
    ZIP -- "Release to Chrome Web Store: manual, dev only<br/>same store zips, STAGED_PUBLISH" --> STORE["Chrome Web Store<br/>TEST item, then PROD item"]
    ZIP -. "later: C09 SDK CDN" .-> CDN["SDK CDN"]
    DEV --> REL["PR dev into master, merge commit"]
    REL --> RP["Release Please PR<br/>package.json, CHANGELOG"]
    RP --> TAG["Tag vX.Y.Z and GitHub release"]
    TAG --> BM["Back-merge PR to dev<br/>new X.Y.Z for the next dev builds"]
```
Release Please no longer touches the manifests: CI owns the extension version. Attaching the zip to production releases comes in a later step; the store upload is the workflow `Release to Chrome Web Store` (below). `dist/` is no longer committed: it is only the local `build:prod` folder.

**Store zips (Chrome Web Store).** `scripts/ci/package-extension.sh --store` (CI always passes it) cuts two more zips from the **same** `dist/` as the sideload zip: no second `npm run build`, one `config_hash`. Nothing is uploaded by this step; the zips are the input of `Release to Chrome Web Store`. None of the three zips holds `assets/UDALoad.js` or `assets/UDALoad.js.LICENSE.txt`: only hosted pages use that file, `dist/` keeps it, and `package-extension.sh` fails when a zip it made holds one of the two or has no `manifest.json`.

| | Sideload zip `udan-extension-<v>.zip` | `...-store-test.zip` | `...-store-prod.zip` |
|---|---|---|---|
| Used for | `Deploy to TEST` prereleases, unpacked testing | the unlisted TEST store item | the PROD store item |
| Manifest `key` | kept (pins the dev/TEST id) | **removed** (the store fixes the item id) | **removed** |
| Manifest `name` | unchanged | `UDA TEST` | unchanged (`Universal Digital Assistant by Nistapp (UDAN)` from `public/manifest.json`) |
| `tier.json` | none (unpacked = TEST, as before) | `{"tier":"TEST"}` | `{"tier":"PROD"}` |
| Icons | `logos/nist-logo-*.png` | TEST badge from `store/test-icons/` | unchanged |

The two store zips differ **only** in `manifest.json` (`name`), `tier.json`, one `tier` field in `build-info.json` and the four badged icons; every other file is byte-identical, so what testers run on the TEST item is what ships on the PROD item. The extension reads `tier.json` at run time (see "TEST or PROD at runtime"). A store zip must never carry a secret: `scripts/ci/check-env-keys.sh` runs first, and the build job then runs `scripts/ci/check-store-zip.sh` on the pair.

```
scripts/ci/check-store-zip.sh <store-test zip> <store-prod zip>        # checks each zip and the pair
scripts/ci/check-store-zip.sh --require-keys keycloakPublicClientId,keycloakRealm <zip>
scripts/ci/test-store-packaging.sh                                     # fixture test of both scripts, no build
```

`check-store-zip.sh` prints only pass/FAIL lines, booleans (which build keys were set, never values) and sha256 hashes, because the run logs of this repo are public. It fails when the name is wrong, the archive is damaged, a `key` is in the manifest, the manifest or `build-info.json` version differs from the name, `tier.json` is not exactly the one-key stamp of the zip's tier, the TEST name is not `UDA TEST`, a secret key name is in `env_keys_set` or is assigned a non-empty string anywhere in the zip (the published SDK has an empty `clientSecret` property, so that bare name alone is allowed), or, for the pair, any file other than the allowed ones differs. To change the TEST badge, replace the PNGs in `store/test-icons/` (same file names and sizes as `public/logos/`).

**Release to Chrome Web Store.** Run the workflow `Release to Chrome Web Store` (`release-store.yml`) on `dev` with `tier` (`test` or `prod`), `version` (`X.Y.Z.N`) and `dry_run` (default **true**). A dry run checks the build and changes nothing. With `dry_run=false` it uploads that build's store zip to the item of the tier (`test-store` environment for the unlisted TEST item, `production` with two reviewers for the PROD item) and submits it with `STAGED_PUBLISH`; after Google's review the owner presses **Publish** in the dashboard. Release a version to TEST first: `tier=prod` is refused unless the TEST run of the same version uploaded the same bundle and the TEST item shows it published or staged; approving `production` is the smoke-pass sign-off. One pending submission per item: a second is refused unless `replace_pending=true`, which cancels the pending one (it loses its review queue position). The TEST store item is for release candidates (each upload is reviewed, days to weeks); per-commit checks stay on `Deploy to TEST`. **Before cutting a release, ask what is pending:** run the same workflow with `status_only=true` and the `tier` (no `version`, leave `dry_run` on). It is read-only (token exchange and `fetchStatus`, no upload, no submission, no cancel) and prints whether a new submission would be accepted (green) or refused because one is pending (red, exit code 3). It runs in `test-store` for both tiers, so it needs no approval, even for `tier=prod`. Guards, variables and the laptop command: `scripts/ci/README.md` "Store release".

**Deploy to TEST.** Testers get builds from GitHub prereleases, never from a rebuild. Run the workflow `Deploy to TEST` on `dev` (Actions tab, or `gh workflow run deploy-test.yml --ref dev`). With no input it takes the newest `dev` build; `-f version=X.Y.Z.N` (from a CI run summary) takes that one, which is also the rollback. It verifies `SHA256SUMS`, the version and that the commit is on `dev`, then publishes prerelease `test-v<version>` and moves `test-current` to it. Neither is ever marked latest. The notes say whether the build talks to the TEST backend and list known issues (`scripts/ci/test-known-issues.md`). The workflow refuses any other branch. A build is deployable while its artifact lives (90 days). After publishing, job `Sanity check TEST` loads that same zip into Chromium (Playwright) and checks that the extension starts, the panel mounts and the TEST backend answers; it is read-only and skips the backend checks for builds that call no backend. A failure turns the run red but does not unpublish; redeploy the previous version to roll back. Details and the laptop command: `scripts/ci/README.md`.

**Roll back TEST.** Run `Deploy to TEST` on `dev` with `version` set to the previous build (for example `1.1.0.11`; the version is in the earlier prerelease's name and in each CI run summary). `test-current` moves back to that build, the sanity job runs again, and testers reinstall from `test-current`. It works while that build's CI artifact is still kept (90 days). In the release notes of a rollback the "changes since" link compares newer to older and reads as empty; ignore it.

**Bumping the SDK.** The Client pins `@udan/digital-assistant-sdk` to an exact version (`package.json` and lockfile). To try a new SDK: PR with the new pin into `dev` (a `-dev.` prerelease is allowed here, see "Trying an SDK change"), wait for the build, run `Deploy to TEST`, test. Only after that passes does the SDK maintainer move npm `latest` (SDK `RELEASE_PROCESS.md`, "Promotion and rollback"). The SDK version of every build is in `build-info.json` and in the release notes.

**SDK pin guard for PROD.** `scripts/ci/check-sdk-pin.sh` lets only an exact, non-prerelease SDK from `registry.npmjs.org` reach PROD. `ci.yml` runs it with `--tier test` on every build, and with `--tier prod` on a pull request into `master`, so a `dev` to `master` release PR fails CI while the pin is a prerelease. `release.yml` runs `--tier prod` on the repo pin. `Release to Chrome Web Store` with `tier=prod` runs it automatically, with `--verify-signatures`, on the `build-info.json` of the build it ships, before any upload. No workflow in this repo deploys the hosted `<script>` bundle (`UDALoad`, `dist`) to PROD: before that deploy, run `scripts/ci/check-sdk-pin.sh --tier prod --build-info <build-info.json of that build> --verify-signatures`.

**Sanity check.** The `Sanity check TEST` job runs `scripts/ci/smoke-extension.sh` (details in `scripts/ci/README.md`); you can run it on a laptop with the same zip.

`webpack` is pinned to 5.112.2 (exact, like the other build tools). 5.112.0 once failed on the SDK bundle; 5.112.2 builds it and passes the extension smoke check (retried 2026-10-28).
