# 0004. Preserve and mark unfinished features

## Context

The panel holds parts that are not finished: controls that do nothing (skip previous, skip next, report issue), tabs
and a language selector that are hidden, components that no screen renders, and code kept for older installs. A user
sees a control that looks live and does nothing, and a reader of the code cannot tell a forgotten part from one that
is kept on purpose.

The refactor does not decide the future of an unfinished feature ([ADR 0003](0003-refactor-in-small-steps-on-dev.md)).
Deleting a part would remove that decision from the owner.

## Decision

1. **One registry.** [`src/features/futureFeatures.ts`](../../src/features/futureFeatures.ts) lists every unfinished
   feature as an id with a status and a summary. The status is `planned` (wanted, not built), `dormant` (finished code
   that nothing renders or calls) or `compat` (kept for older installs until the end date in the summary).
2. **A tag at the code.** Each part of a feature carries `/** @future <id> - <reason> */` at the code it concerns. The
   id is an id of the registry.
3. **A test keeps both in step.** [`tests/futureFeatures.test.ts`](../../tests/futureFeatures.test.ts) fails when a
   tag names an id that is not in the registry, and when a registry id has no tag in `src`.
4. **A visible control says "Coming soon".** A control of a `planned` feature that the user can see uses
   [`FutureControl`](../../src/features/FutureControl.tsx). The icon stays in place, the control is
   `aria-disabled="true"`, the hint "Coming soon" shows on hover and focus, and a click calls no handler. A part of a
   `planned` feature that is hidden stays hidden through a registry check.
5. **Nothing tagged is deleted.** A `@future` item is not removed to tidy the tree. A file that has to leave the live
   tree will move to a `parked/` folder, which does not exist yet (a later phase of the refactor adds it), and keeps
   its tag; until then such a file stays where it is. The owner decides when a feature is built or removed; removing it also
   removes its registry entry and its tags in the same pull request.
6. **A built feature leaves the registry.** When a feature is built, its control becomes a normal control, and its tags
   and registry entry are removed in the same pull request.

[`AGENTS.md`](../../AGENTS.md) states rule 5 for agents.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Delete the unfinished parts | Whether a part is built or removed is the owner's decision; deleting it loses the code and the intent |
| Leave the controls as they are | A control that looks live and does nothing misleads the user |
| Hide every unfinished control | The user cannot see that the feature is planned; the icons stay visible instead |
| Mark the parts with free-form comments only | Nothing checks them, so a comment and the code drift apart |

## Consequences

### Positive

- A reader finds every unfinished part with one search for `@future`, and the registry says its status.
- The user sees "Coming soon" instead of a control that does nothing.
- A test fails when a tag or a registry entry is left behind.

### Negative / Trade-offs

- A tagged part stays in the tree and in the bundle until the owner decides.
- A new unfinished part needs a registry entry and a tag in the same pull request.
