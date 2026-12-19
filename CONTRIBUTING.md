# Contributing

Thank you for helping. This page says how a change reaches `dev`. Build, test and install steps are in
[`README.md`](README.md). The rules for this repository are in [`AGENTS.md`](AGENTS.md). More pages are listed in
[`docs/README.md`](docs/README.md).

## Set up

1. Install Node 22.18 or later (CI uses Node 22). `npm test` needs 22.18+ to run the TypeScript tests.
2. Run `npm ci` (or `npm install`).
3. Build with `npm run build:prod` (output in `dist/`) or `npm run build` (output in `build/`).

The repo has no commit hooks. The checks below run in CI, so run them yourself before you open a pull request.

## Make a change

1. Branch from `dev`: `git fetch origin && git switch -c <branch> origin/dev`.
2. Make the change.
3. Run the checks:
   - `npm run lint` (ESLint: no error, and no more warnings than the limit in the `lint` script; a button needs a `type`; lower the limit when you fix warnings, never raise it; see [ADR 0005](docs/adr/0005-lint-format-and-type-rules.md))
   - `npm run format:check` (Prettier; `npm run format` rewrites the files, and the paths in `.prettierignore` stay as they are)
   - `npm run typecheck` (`strict` type check of `src` and of `tests`; no new `any`, no `!` non-null assertion, no `@ts-ignore` or `@ts-expect-error`: give the value a real type; the `UDA*` globals are typed in `src/types/globals.d.ts`)
   - `npm test` (unit tests in `tests/`)
   - `npm run knip` (no unused files or packages)
   - `npm run build:prod` (build)
4. Update the docs in the same change when it alters behaviour or a decision.

## Trying an SDK change

To run an SDK change in the extension without an SDK release, use one of the three loops in
[`README.md`](README.md), "Trying an SDK change": `UDAN_SDK_PATH=<SDK checkout> npm start` (development builds only),
an SDK CI tarball (`npm install --no-save`), or a `-dev.` prerelease pinned in a pull request for TEST. Never commit
a local pin (`file:`, `link:`, a path) or set `UDAN_SDK_PATH` in a workflow. `scripts/ci/check-sdk-pin.sh` checks the
pin in CI, and a PROD release also needs a released, non-prerelease SDK
([ADR 0002](docs/adr/0002-local-sdk-alias-and-sdk-pin-guard.md)).

CI also runs more checks (for example gitleaks, a workflow lint, the store packaging and release tests, and
an enforced `npm audit` of the production dependencies, `scripts/ci/audit-check.sh`). The list and the scripts are in
[`scripts/ci/README.md`](scripts/ci/README.md).

## Commits and pull requests

- The pull request title is a Conventional Commit: `<type>(<scope>): <description>`.
  Allowed types: `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.
  The `Conventional Commit Title` check enforces it.
- Open the pull request into `dev`.
- Squash into `dev`. The pull request title becomes the commit.
- Release Please owns `package.json` and `CHANGELOG.md` (created by
  Release Please); do not edit them by hand for a release.
- Never touch `master`. It takes only the `dev` promotion.

## Rules for every change

- This repo is public. Never commit a secret, a real backend host or a value from a private env file.
- Secret keys must have no value in any env file. `scripts/ci/check-env-keys.sh` (run by `scripts/ci/package-extension.sh` in CI) fails the build otherwise.
  The key list is in [`AGENTS.md`](AGENTS.md), "Public-repo rule".
- Backend URLs reach the build only as Actions variables or from a gitignored `environments/<build>.env`.
- The SDK comes from npm at an exact version (`package.json` and the lockfile). Only a pull request changes the pin.
- Manifest changes (permissions, `action`, `options_ui`, `key`) need the owner's approval.
- Do not edit the files in `docs/agentic-readiness-report/`. They are a point-in-time audit record.
