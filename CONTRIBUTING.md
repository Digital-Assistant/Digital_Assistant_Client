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
   - `npm run test:coverage` (the same suite with a line-coverage limit on every file of `src/`, see below)
   - `npm run knip` (no unused files or packages)
   - `npm run html:check` (`html-validate` over `public/options.html`)
   - `npm run build:prod` (build)
   - `npm run size` (it builds first: each bundle of `dist/assets/` stays under its limit in the `size-limit` key of `package.json`; the limit is the production size plus 2%; raise it only in a PR that says why a bundle grew)
4. Update the docs in the same change when it alters behaviour or a decision.

### How the coverage count works

`node --experimental-test-coverage` reports only the files that a test loads. `tests/coverageAllSrc.test.ts` walks `src/` and loads each file once in a `jsdom` window (a new file is counted with no change in the test), so each live file is in the total, also an entry script or an options page that no other test imports. A file that needs a real page or the extension runtime can throw while it loads; its lines that did not run count as 0%, and the file is never excluded. The limit is `--test-coverage-lines` in the `test:coverage` script. It was 35, a floor below the real value, and it is 64 now (64.07% measured after the split of the recording, step, playback and search code, rounded down). It was 52 when this test was added: the measured line coverage was 52.48% before it and 52.92% with it. Five files were not counted before: `src/Headers.ts`, `src/InjectHeaders.ts`, `src/InjectSDK.ts`, `src/Options.ts` and `src/imports/svg-onrwwfl8wg.ts`. The limit rises after each phase of the refactor that adds tests and never falls: raise it in the PR that adds the coverage, never lower it. `npm run test:coverage:files` prints the coverage of each file of `src/`.

## Trying an SDK change

To run an SDK change in the extension without an SDK release, use one of the three loops in
[`README.md`](README.md), "Trying an SDK change": `UDAN_SDK_PATH=<SDK checkout> npm start` (development builds only),
an SDK CI tarball (`npm install --no-save`), or a `-dev.` prerelease pinned in a pull request for TEST. Never commit
a local pin (`file:`, `link:`, a path) or set `UDAN_SDK_PATH` in a workflow. `scripts/ci/check-sdk-pin.sh` checks the
pin in CI, and a PROD release also needs a released, non-prerelease SDK
([ADR 0002](docs/adr/0002-local-sdk-alias-and-sdk-pin-guard.md)).

A log line prints no token, session key, user id, email or whole session object. The production build keeps `console.error` and `console.warn` and drops `console.log`, `console.debug` and `console.info`; print an HTTP client error with `describeError(error)` from `src/util/describeError.ts`, never the error object.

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
