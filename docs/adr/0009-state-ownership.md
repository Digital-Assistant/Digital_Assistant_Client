# 0009. State ownership in the background worker

## Context

One background worker serves every tab. Two tabs can run on different environments, because a host page can set
`environment` for its own messages. The SDK of the worker holds one config, one access token, one token renewer
and one session name for the whole worker. A message that changes one of them while another message waits for an
answer can send a TEST token to PROD, or remove the session of the other environment.

## Decision

1. **One queue.** All work of the worker runs in the one queue of [`src/worker/queue.ts`](../../src/worker/queue.ts),
   one task at a time. TEST and PROD share it. There is no queue for each environment, because the SDK state above
   exists once.
2. **Only the router queues.** [`src/worker/router.ts`](../../src/worker/router.ts) is the only file of `src` that
   imports `queue.ts`, and `queue.ts` imports no worker file. No function that a task calls puts work in the queue,
   also not the token renewer: it would wait for the end of its own task. `UDAGetEnvironment` is answered outside
   the queue. An unknown action runs no handler, but its task still sets up its environment.
3. **A task sets up its environment first.** It waits for the TEST or PROD choice, applies the environment of its
   message, clears the SDK token, sets the session name of that environment and then sets the stored Keycloak token
   of that environment with its renewer, or none. Tokens without a stored Keycloak session of that environment (a sign-in
   whose binding failed, a sign-out that stopped half way) are not set; the binding of a sign-in sets its token
   itself. `applyEnvironment` runs only inside a task, also at startup and
   after a change of the options override. Every function takes the environment and the Keycloak settings from its
   task and never reads what is applied later.
4. **One owner for each environment.**

   | State | Held for | Where |
   | --- | --- | --- |
   | Session | each environment | `chrome.storage.local`, keys `udaUserData-TEST` and `udaUserData-PROD` |
   | Keycloak tokens | each environment | `chrome.storage.local`, keys `udanKeycloakTokens-TEST` and `udanKeycloakTokens-PROD` |
   | Session in memory, sign-out count | each environment | `src/worker/session.ts` |
   | Running or last token refresh | each environment and owner (issuer and client) | `src/util/sharedAttempt.ts` |
   | Running or last failed request for a session key | each environment | `src/util/sharedAttempt.ts` |

   The `localStorage` key `udaUserData` of a host page is another store.
5. **The keys of earlier versions move once.** The first task reads `udaUserData` and `udanKeycloakTokens`, stores
   them under the names of one environment and removes them. Tokens and their session go to the environment whose
   owner matches; if both match, to the extension's own environment. A session without tokens goes to the
   extension's own environment. Tokens that match no environment stay, with their session, and the user signs in
   again.
6. **Sign-out ends one environment**, the one of its message.
7. **The sign-in window is outside the queue.** A sign-in is two tasks. The first tries the stored session and the
   Chrome identity flow. The window opens between the tasks. The second task saves the tokens and binds the session,
   for the environment of the first one. After a sign-out of that environment in the meantime it saves nothing and
   sends `SIGNIN_CANCELLED`.
8. **Time limits.** A Keycloak request (token and logout) is aborted after 15 seconds. A task holds the queue for at
   most 30 seconds. A task that is given up answers `{ success: false }`, and it checks its abort signal before each
   storage or session write and each new SDK call. The token renewer of an ended task changes no token.
9. **Exception: SDK calls that write on their own.** `keyCloakStore` and `UDABindAuthenticatedAccount` (also when
   `UDASendSessionData` calls it) call the Server and write storage inside the SDK. A task inside one of them is not
   given up. Each SDK request has its own limit of 30 seconds.
10. **Tasks that wait together share one attempt.** A task that was already in the queue when an earlier task's
    attempt ended takes its outcome and does not try again; a task queued later tries again. A counter gives this
    order, and no outcome is kept for a fixed time. This covers a failed request for a session key (also one whose
    task was given up) and a Keycloak token refresh, its success and its failure. An access token that is due for
    renewal is not taken. So tabs that ask for a forced renewal together make one refresh, and a sign-out behind
    many tabs does not wait for each of them to time out. A sign-in or sign-out of an environment forgets its
    outcomes.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| A queue for each environment | The SDK holds one token and one config, so two tasks at once still mix them |
| One stored session, and remove it when the owner does not match | A message of one environment then signs the other one out |
| A sign-in window inside a task | Every tab waits as long as the user takes to sign in, and the time limit ends the sign-in |
| `AbortSignal.timeout` for the limits | A test cannot move its clock |
| Sign-out goes to the front of the queue | It changes the order of the messages, and the other tabs still wait for each timeout |
| Keep a failure for a fixed time | A tab that comes after the Server is back would still fail |

## Consequences

### Positive

- Tabs on different environments keep their own sessions, and a task runs with the token of its own environment.
- A request that never answers cannot stop the worker for good, except inside the SDK calls of rule 9.

### Negative / Trade-offs

- A slow request delays the messages of every tab.
- A rollback to a version of the extension before this decision signs users out: it does not read the new keys.
- Tokens of the old key whose configuration matches no owner stay stored.
- The SDK sends a session of the Chrome identity flow, and the session of `createSession`, to the active tab, not to
  the tab that sent the message.
- An options override that changes while a sign-in window is open leaves the tab with the session of the environment
  that the sign-in started with.
- A task that is given up inside an SDK request can still finish that request with the settings of the next task.
  Nothing of it is stored.
- A sign-in that ends after a sign-out leaves its Keycloak session unused; the worker does not end it.
