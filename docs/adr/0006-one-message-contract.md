# 0006. One message contract

## Context

Three parts of the extension talk by messages: the page (the panel, the SDK and the host page), the content script and the background worker. The page and the content script use DOM events on `document`; the content script and the worker use `runtime` and `tabs` messages. The names of these events and actions were plain strings in many files (`src/ExtensionSDK.ts`, `src/Background.ts`, `src/AuthService.ts`, `src/contexts/AuthContext.tsx`, `src/services/runtimeEnvironment.ts`, `src/Options.ts`, `src/browser-auth/LoginWithBrowser.ts`), so a typo or a rename could break a message without a check. Host pages and the SDK use some of the names, and old and new versions of the extension run side by side. Any script on a host page can dispatch a DOM event on `document`.

## Decision

1. [`src/messaging/contract.ts`](../../src/messaging/contract.ts) names all messages: the DOM events (page to content script, content script to page, and the events inside the page), the worker actions, the worker-to-tab actions, the alert codes and the payload types. Other files import the names; none writes a message name as a plain string ([AGENTS.md](../../AGENTS.md)).
2. The string values are fixed. Host pages, the SDK and old extension versions use them, so only the constants get clean names. The value `authtenicate` keeps its spelling; its constant is `WORKER_ACTION.AUTHENTICATE`. `tests/messagingContract.test.ts` compares each name with its literal value and fails when a value has no row in its table.
3. Each group in the file says which side sends each message (page, content script, worker or panel) and which ones the SDK also uses.
4. Page events are untrusted. A script on the host page can send any of them with any `detail`. The content script (`src/ExtensionSDK.ts`) follows these rules:
   - **Sign-in needs a trusted click.** The content script runs in an isolated world and listens for `click` on `window` in the capture phase. It remembers a click only if `event.isTrusted` is true and `event.composedPath()` goes through the panel (`#udan-react-root`). `RequestUDASessionData` with `UDASignIn` or `UDASignInKeycloak` reaches the worker only if such a click happened at most 2 seconds ago, and one click allows one request. Otherwise nothing is sent and the page gets the alert `signin-failed`, so the Sign-in button does not stay on "Signing in…". A keyboard activation of a button also gives a trusted click, so it keeps working. The check is a pure function in `src/messaging/trustedClick.ts` that takes plain values (`isTrusted`, `composedPath`, a time); `src` has no test-only flag, global or export for it.
   - **Fixed actions.** `RequestUDASessionData` forwards only `getusersessiondata`, `UDAGetNewToken`, `UDASignIn`, `UDASignInKeycloak` and `UDASignOut`; any other value is dropped. `UDAGetNewToken` always sends the action `UDAGetNewToken`, whatever the page sends (a free action there would be a way around the sign-in check). `CreateUDASessionData` always means `createSession`; the page chooses only the session.
   - **Checked shapes.** The payload of `CreateUDASessionData` is copied (as JSON) and checked against the session that the SDK creates: `sessionKey` and `authenticationSource` are text or null, `authenticated` is a boolean, `authData` holds `id`, `email` and `token` as text or null (a session without `token` is valid: the Chrome identity flow has none before the token service answers), `csp` is an object. `UDAPageEnvironment` accepts only `TEST`, `PROD` or an empty value (it clears the choice); another value is dropped. The checks are in `src/messaging/pageEventChecks.ts`.
   - **Dropped, not thrown.** An event with a wrong shape, with no `detail`, with no `detail.data`, or with a getter that throws is dropped without an exception and sends nothing to the worker. No payload is logged: it can hold a session key, a user id, an email or a token.
   - **Limits.** The panel runs in the host page. A page can draw over it, or give an element of its own the id `udan-react-root`, and so turn a real click of the user into a sign-in request. The check stops a page that asks without any click. A page can still request the access token (`UDARequestAccessToken`); the content script answers it. The messages from the worker to the page and `UDAGetEnvironment` do not change.
5. `UDADebugSetEvent` is sent by nothing in the Client or the SDK and has no worker action. It is removed: the content script has no listener for it and forwards nothing (it used to forward `detail.data.action` to the worker, so a page could choose the action). The contract keeps the name so that the removal is documented.
6. The contract imports no SDK, no React and no module with side effects. It uses `import type` only, and prefers plain types. The small bundles (`UDAHeaders`, `UDAInjectHeaders`) stay small because nothing in the contract pulls code into them.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Keep plain strings in each file | A typo or a rename breaks a message without a check; nobody sees all the messages together |
| Rename the values to a clean scheme | Host pages, the SDK and old extension versions that run next to this one use the old values |
| Let the contract import types from the SDK | It couples the contract to the SDK and risks pulling code into the small bundles |

## Consequences

### Positive

- One place lists every message, who sends it and its payload.
- A test fixes every value, so a change of a value is a visible change of the test.
- The content script checks each page event against the contract; a script on a host page cannot start a sign-in or choose a worker action.
- A page that cannot sign in gets `signin-failed` at once, and the panel shows its text.

### Negative / Trade-offs

- The contract is a shared file: a new message needs a change here first.
- The constants hold the old values, including the misspelled `authtenicate`.
- A click does not prove that the user meant to sign in: a page that draws over the panel can still steer a real click. The 2-second window and the one-click rule keep this small, they do not remove it.
- A host page or tool that sends `RequestUDASessionData` with a sign-in action by script gets `signin-failed`; only the panel's button signs in.
