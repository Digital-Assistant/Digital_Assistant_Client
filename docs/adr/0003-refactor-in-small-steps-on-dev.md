# 0003. Refactor in small steps on dev

## Context

The client refactor changes the structure of the panel, the content scripts and the background worker without changing
what the extension does. It runs over many pull requests. Each pull request into `dev` runs the CI checks
([`ci.yml`](../../.github/workflows/ci.yml)) and the pull request title check (`pr-title.yml`), and the merge into
`dev` is a squash merge.

The extension takes the core logic from the npm package `@udan/digital-assistant-sdk`, pinned to an exact version in
[`package.json`](../../package.json) and [`package-lock.json`](../../package-lock.json). The ways to run an SDK change
in the extension, and the guard that keeps a local or prerelease SDK out of PROD, are in
[ADR 0002](0002-local-sdk-alias-and-sdk-pin-guard.md).

## Decision

1. **Small pull requests directly into `dev`.** The refactor lands as small pull requests into `dev`. There is no
   long-lived refactor branch.
2. **A tag marks the start.** The tag `pre-refactoring` marks `dev` before the first change.
   `git diff pre-refactoring..origin/dev` shows everything the refactor has changed since then.
3. **The SDK comes from npm, with these exceptions.**
   - Normal work, CI and reviews use the pinned npm SDK, installed with `npm ci`.
   - `UDAN_SDK_PATH=<SDK checkout>` is for a quick local check of an SDK edit. It works in development builds only.
   - `./udan sdk try <tgz>`, then `./udan sdk reset`, is for a full check of an SDK that is not released yet.
   - An SDK change on TEST needs a new `-dev.` prerelease, pinned in its own pull request.
   - PROD uses a released SDK version.
4. **The SDK pin never changes in the same pull request as a refactor.** A pin change is its own pull request.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| A long-lived `major-refactor` branch | CI and `pr-title.yml` do not run on it; the merge queue squashes it into one commit; it needs one huge review; it cannot land in parts |
| The SDK directory as the default SDK source | Production and CI builds refuse the alias ([ADR 0002](0002-local-sdk-alias-and-sdk-pin-guard.md)); the checkout changes with its branch |

## Consequences

### Positive

- Every step is reviewed on its own, and CI and the title check run on each one.
- A step that is wrong is a small pull request to revert.
- The tag gives one fixed point to compare the whole refactor with.
- A refactor review never mixes in an SDK change, so a behaviour change has one cause.

### Negative / Trade-offs

- `dev` holds a half-finished refactor between steps, so every step has to leave the extension working.
- An SDK change that a refactor step needs waits for its own `-dev.` prerelease and pin pull request first.
- The tag has to be kept: whoever moves or deletes it loses the comparison point.
