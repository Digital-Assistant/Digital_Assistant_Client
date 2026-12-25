# 0010. API calls through the worker

Status: Proposed. Nothing in this record is built.

## Context

The facts below are read from `src` and from the pinned `@udan/digital-assistant-sdk` (0.16.0-dev.25.5f84d96).

**How the SDK sends a call.** API calls go through one axios instance, `apiClient`, with a time limit of 30 s and JSON
bodies. Before each request it adds `Authorization: Bearer`, `UDAN-Realm` and the base URL from the page config. For
Server requests it adds `UDAN-SDK-Version`, and `UDAN-Client` when the config names a client. From the answers of Server
requests it reads the deprecation and sunset headers and the 'client unsupported' problem; after that problem it stops
requests. A 401 dispatches `UDAGetNewToken`. An error is a plain object `{message, status, code, data}`, with `problem`
added when the body is Problem Details. The SDK has no transport setting. The only hook is
`apiClient.getAxiosInstance()`. The error log of the SDK (`UDAErrorLogger.error`, which the panel calls) does not use
`apiClient`: it posts to the token service, and the SDK adds no token to it.

**Where the token is.** The panel runs in the host page and calls the Server itself, so the page holds the panel's
short-lived access token: in the session data, in the SDK and in the events that carry them. A script of the page can
get it. See ["Panel token"](../../README.md#sign-in-and-where-the-config-lives) and
["Privacy"](../../README.md#privacy-what-the-extension-stores) in the README.

**Data size.** The panel sends no file and no `FormData`. The largest data is a recording. A save is one request for
each step that has no id yet, then one for the sequence, which carries all steps again. A change of a recording also
carries its steps. Sizes are not measured.

## Decision

The extension will keep the access token in the worker, and the worker will send the API calls of the panel.

### Transport

1. The SDK will accept a transport. In the extension a call will name an operation and give typed parameters: no URL,
   method or header. The SDK will add no token and need none.
2. A request will go from a page event to the content script and to the worker. The answer will come back with the
   request id of the call, so that two calls in one page do not mix. The page event will have a fixed worker action and
   a shape check, and the content script will drop an event of a wrong shape
   ([ADR 0006](0006-one-message-contract.md)). The names will be in
   [`contract.ts`](../../src/messaging/contract.ts).
3. A hosted page has no worker: there the SDK will send the request itself with its token, as today. The extension will
   be told apart by `data-udan-extension`, as today. A page that removes the attribute gains no token.

### The closed list

4. The worker will have a closed list of operations. It will build method, path, base URL and headers itself, from its
   own build settings and the environment of the message. It will never take a URL, a host, a header or a realm from the
   page. It will check the type of each parameter and encode it, so that a parameter cannot change the path.

   | Operation (SDK function) | Request today |
   | --- | --- |
   | search (`fetchSearchResults`) | `GET /search/all` or `GET /search/withPermissions` |
   | one record (`fetchRecord`) | `GET /search/{id}` or `GET /search/withPermissions/{id}` |
   | save a step (`recordClicks`, `finalSaveSequence`) | `POST /clickevents/clickednode` |
   | save a recording (`recordSequence`, `finalSaveSequence`) | `POST /clickevents/recordsequencedata` |
   | change a step (`updateRecordClicks`, `saveStepChanges`) | `POST /clickevents/updateclickednode` |
   | change a recording (`updateRecording`) | `POST /sequence/update` |
   | reindex (`updateSequnceIndex`, `saveStepChanges`) | `POST /sequence/reindex/{id}` |
   | delete (`deleteRecording`) | `POST /clickevents/sequence/delete` |
   | usage event (`recordUserClickData`, also from inside `fetchSearchResults`) | `PUT /clickevents/userclick` |
   | statuses (`fetchStatuses`) | `GET /status/category/{category}` |
   | vote, read a vote (`vote`, `getVoteRecord`) | `POST /votes`, `GET /votes/{id}/{user id}` |
   | error log (`UDAErrorLogger.error`) | `POST logging/error` on the token service, without a token |

5. The profanity check (`profanityCheck`, a third-party URL, off by default with `enableProfanity`) and AI search (the
   LLM URL, off by default with `enableAISearch`) are not in the list. With a transport set, the SDK will send no
   request that has no operation. Turning one of them on in the extension will need its own operation, and the worker
   will send no UDAN token to a third party.
6. The worker will fill the session ids from its stored session of that environment and overwrite a value of the page:
   `sessionid` (the session key) and `usersessionid` / `userSessionId` (the user id) in bodies, queries and the vote
   path. In a body these are the top-level fields, which the SDK fills today. The steps inside a recording keep their
   values.

### Sessions

7. Session calls will stay worker actions, not operations: sign-in, sign-out, `getusersessiondata`, `createSession`.
   In the extension the panel will get a session without a token, on every path that sends a session to a tab (also
   where the SDK of the worker delivers it itself), and `UDARequestAccessToken` will get no token. The new panel will
   remove a token that is already stored in the page.
8. [`AuthService.ts`](../../src/AuthService.ts) also runs in `UDASdk`, for host pages that give their own user. In the
   extension its session calls from the page will be off, and the worker will take no user id from a host page. The user
   signs in with the panel's Sign-in button. Hosted pages keep these calls. Not checked: whether a host page relies on
   them with the extension.

### The queue

9. A panel request will not wait in the queue of [`queue.ts`](../../src/worker/queue.ts). It will not use the SDK
   `apiClient` of the worker either: that holds one token, one config and one session name for the whole worker.
10. The worker will send the request with its own request code, outside the queue. Environment, settings, token and
    session ids will be values of that one request, read from the environment choice and `chrome.storage.local`. It will
    write no storage and change no global state.
11. Only a token that is missing or due for renewal will go through a queued task. The router queues it, and attempts
    are shared as in [ADR 0009](0009-state-ownership.md), rules 4 and 10. Then the request will run outside the queue. A
    read will never wait for a renewal that it does not need. A token of the older Chrome identity flow comes with no
    expiry: it will be used as stored, and a 401 renews it.
12. After a sign-out of that environment, the answer of a request in flight will be dropped, and the call will fail.
13. When this is built, ADR 0009 changes ("All work of the worker runs in the one queue").

### Errors, size and a stopped worker

14. The answer will hold status and data, or the error shape `{message, status, code, data}`, and the headers and
    problem body that the SDK reads (deprecation, sunset, link, 'client unsupported'). No answer and no log line will
    hold a token.
15. After a 401 nothing repeats the request. The page does what the SDK does today: it sends `UDAGetNewToken` (the
    worker renews the session) and the call fails.
16. A Chrome runtime message is at most 64 MiB and is JSON: a property with `undefined` is lost. One request and one
    answer will each be at most 32 MiB of JSON. A larger one will fail with the error shape and the code
    `UDA_REQUEST_TOO_LARGE` or `UDA_RESPONSE_TOO_LARGE`; after the second, a write is already done. Firefox clones
    values in another way, so the payload will stay plain JSON.
17. Chrome stops the worker after 30 s without events or API calls, when one event takes more than 5 minutes, or when a
    `fetch` response takes more than 30 s to arrive. So the worker will give one call 25 s, a wait for a renewal
    included, and the page will have its own limit of 30 s. When the worker stops or the extension reloads, the call
    will end with an error in the page. A write may have reached the Server: nothing repeats it on its own.
18. Requests of the worker come from the origin `chrome-extension://<id>`, and the
    [manifest](../../public/manifest.json) has no host permission. The Server must allow this origin for every operation
    and method. A host permission would be a manifest change that needs the owner's approval. Not checked: whether the
    Server uses the `Origin` of a panel request today, and whether it lets this origin read the headers of rule 14.

### SDK and documents

19. The SDK needs: a public transport setting with named operations; no token, base URL or auth-key requirement in the
    page when a transport is set; deprecation and 'client unsupported' handling from the transport answer; the default
    transport unchanged for hosted pages; its own decision record; and a release, not a prerelease, before any PROD
    release ([ADR 0002](0002-local-sdk-alias-and-sdk-pin-guard.md)).
20. These documents change when it is built, and not before: the [README](../../README.md) ("Privacy: what the extension
    stores" and "Panel token"), the [store listing draft](../store-listing-draft.md) (the description bullet on the
    page's token and "Facts behind the text"), the [architecture overview](../architecture/overview.md),
    [ADR 0006](0006-one-message-contract.md), [ADR 0009](0009-state-ownership.md) and [AGENTS.md](../../AGENTS.md); in
    the workspace repository `docs/containers/client.md`, `docs/flows/auth-oidc.md` and the LikeC4 model; and check 8 of
    the [behaviour check](../../README.md#behaviour-check-local-stack).

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| The worker forwards any URL or path and adds the token | An open proxy for every page |
| Only the Client changes: an axios adapter on `apiClient.getAxiosInstance()` | The worker gets method, URL and body and must turn them back into operations; the SDK still builds URL and headers in the page; it ties the Client to an SDK internal |
| The panel moves into an extension frame or side panel | No token in the page and no operation events, but recorder and playback work on the page DOM: a large rebuild; a side panel needs a manifest change |

## Consequences

### Positive

- A page script can no longer take the token and use it elsewhere or later.
- The requests that the extension sends for a page are a fixed list in one place.

### Negative / Trade-offs

- A page script can still ask for every operation of the list and read the answers, and so change or delete what the
  signed-in user may change, while the page is open. It chooses the parameters (domain, record ids), so the Server must
  check the rights.
- Hosted pages keep their token.
- A trusted click for writes is an open question: one click of a final save leads to many requests, and the 2 s rule of
  sign-in ([ADR 0006](0006-one-message-contract.md)) does not fit them.
- The extension depends on a new SDK release, and a new API call needs an operation in the SDK and in the worker.
- A host page that gives its own user id cannot sign in with it through the extension (rule 8).
- A request and its answer must fit in one message, and a stopped or reloaded worker ends the calls in flight.
