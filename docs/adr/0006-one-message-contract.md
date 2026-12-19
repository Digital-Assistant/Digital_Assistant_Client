# 0006. One message contract

## Context

Three parts of the extension talk by messages: the page (the panel, the SDK and the host page), the content script and the background worker. The page and the content script use DOM events on `document`; the content script and the worker use `runtime` and `tabs` messages. The names of these events and actions were plain strings in many files (`src/ExtensionSDK.js`, `src/Background.ts`, `src/AuthService.ts`, `src/contexts/AuthContext.tsx`, `src/services/runtimeEnvironment.ts`, `src/Options.ts`, `src/browser-auth/LoginWithBrowser.ts`), so a typo or a rename could break a message without a check. Host pages and the SDK use some of the names, and old and new versions of the extension run side by side. Any script on a host page can dispatch a DOM event on `document`.

## Decision

1. [`src/messaging/contract.ts`](../../src/messaging/contract.ts) names all messages: the DOM events (page to content script, content script to page, and the events inside the page), the worker actions, the worker-to-tab actions, the alert codes and the payload types. Other files import the names; none writes a message name as a plain string ([AGENTS.md](../../AGENTS.md)).
2. The string values are fixed. Host pages, the SDK and old extension versions use them, so only the constants get clean names. The value `authtenicate` keeps its spelling; its constant is `WORKER_ACTION.AUTHENTICATE`. `tests/messagingContract.test.ts` compares each name with its literal value and fails when a value has no row in its table.
3. Each group in the file says which side sends each message (page, content script, worker or panel) and which ones the SDK also uses.
4. Page events are untrusted. A script on the host page can send any of them with any `detail`. The content script does not check them yet. It is to map each event to fixed actions, check payloads, and ask for a recent trusted click on the panel before a sign-in.
5. `UDADebugSetEvent` is sent by nothing in the Client or the SDK and has no worker action. The content script still forwards it; that forwarding is to be removed. The contract keeps the name so that the removal is documented.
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
- The content script can check a page event against the contract.

### Negative / Trade-offs

- The contract is a shared file: a new message needs a change here first.
- The constants hold the old values, including the misspelled `authtenicate`.
