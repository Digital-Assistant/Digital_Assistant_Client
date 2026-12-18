# LOCAL, TEST and PROD

How a Client build differs between your laptop (LOCAL), the testers (TEST) and the users (PROD), and how a build is promoted. This page only states what this repository records. Where the repository says nothing, the page says "not documented yet".

Related pages:

- Workspace page for the same topic across the repositories: [`release-and-environments.md`](https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/release-and-environments.md).
- SDK side (npm tags, prerelease channel, promotion): [`RELEASE_PROCESS.md`](https://github.com/Digital-Assistant/Digital-Assistant-SDK/blob/dev/RELEASE_PROCESS.md), section "LOCAL, TEST and PROD".
- Decision record: [ADR 0002](adr/0002-local-sdk-alias-and-sdk-pin-guard.md).
- Details: [`README.md`](../README.md) ("TEST or PROD at runtime", "Trying an SDK change", "CI and releases"), [`scripts/ci/README.md`](../scripts/ci/README.md), [`AGENTS.md`](../AGENTS.md).

Backends are named by role ("the TEST backend", "the PROD backend"); no hostname belongs in this repository.

## The three environments

| | LOCAL | TEST | PROD |
| --- | --- | --- | --- |
| **SDK source allowed** | Any: a local SDK checkout through `UDAN_SDK_PATH` (development build or `npm start` only), an SDK CI tarball (`npm install --no-save`), or the pinned npm version. Nothing local is committed. | The exact npm pin in `package.json` and the lockfile, from `registry.npmjs.org`. A `-dev.` prerelease (npm tag `dev`) is allowed here. | An exact, non-prerelease version from `registry.npmjs.org` with a valid npm signature and provenance. No prerelease, no local source. |
| **How the build is made** | By hand: `npm run build:dev` (`build/`), `npm start` (watch), or `npm run build:prod` (`dist/`). Unpacked `build/` is loaded in `chrome://extensions`. | CI builds once per push to `dev` (`scripts/ci/package-extension.sh --store`): the sideload zip and both store zips from the same `dist/`. `Deploy to TEST` and the TEST store release never rebuild. | The same `dev` CI build that went to TEST. There is no PROD build workflow in this repository, so nothing is rebuilt for PROD. |
| **Tier stamp and runtime environment** | No `tier.json`. `src/config/runtimeEnvironment.ts` chooses: page key, then the options override, then the stamp (none), then install type: an unpacked install (`development`) is TEST. | Sideload zip: no stamp, unpacked install is TEST. TEST store zip: `tier.json` is `{"tier":"TEST"}`, the manifest name is `UDA TEST`, and PROD from a page or the options is ignored (locked to TEST). | PROD store zip: `tier.json` is `{"tier":"PROD"}`; page and options overrides are still accepted. Without a usable stamp the install type decides, and anything other than unpacked is PROD (default PROD). |
| **Delivery channel** | Unpacked folder; unpacked installs never update themselves. | `Deploy to TEST` publishes the prereleases `test-v<version>` and `test-current` (unpacked testing). The `Release to Chrome Web Store` workflow with `tier=test` submits the unlisted TEST store item. | The PROD item of the Chrome Web Store (`tier=prod`), and the hosted `<script>` bundle (`UDALoad`, `dist`) that host pages load. No workflow in this repository deploys the hosted bundle; where and how it is deployed is not documented yet. |
| **Approvals** | None. | `Deploy to TEST`: none beyond running it on `dev`. Store `tier=test`: environment `test-store`, no reviewers. | Store `tier=prod`: environment `production` with two reviewers (their approval is the TEST smoke sign-off); after Google's review the item is `STAGED` and the owner presses **Publish**. Approval for the hosted bundle: not documented yet. |
| **The guard** | `scripts/ci/check-sdk-pin.sh` is not run for you; run it by hand if you want (`--tier test` or `--tier prod`). A build with `UDAN_SDK_PATH` set is a test aid, never a build to release. | `check-sdk-pin.sh --tier test` in `ci.yml` job `build` on every build. | `check-sdk-pin.sh --tier prod`: in `ci.yml` on a pull request into `master`; in `release.yml` (push to `master`) on the repo pin; in `release-store.yml` with `tier=prod` on the shipped `build-info.json` with `--verify-signatures`, before any upload. For the hosted bundle, run it by hand before the deploy. |
| **Rollback** | Reload or remove the unpacked extension. | `Deploy to TEST` with `version` set to an older build (while its artifact lives, 90 days); `test-current` moves back. A rollback on the TEST store item: not documented yet. | Hosted bundle: every host page updates at once on deploy and there are no versioned URLs, so the safeguard is TEST before PROD; a rollback procedure is not documented yet. Chrome Web Store: old versions stay live beside new ones while stores review and update; a store rollback procedure is not documented yet. |

## Promote a build

From an SDK change to PROD. Every step names the workflow file and its inputs.

1. **Get the SDK change onto npm for TEST.** A maintainer dispatches the SDK prerelease workflow from the SDK `dev` branch; it publishes `<next>-dev.<run>.<sha>` under the npm tag `dev` (SDK `RELEASE_PROCESS.md`; the workflow's inputs are not documented in this repository).
2. **Pin it on `dev`.** Pull request into `dev` that sets the exact prerelease version in `package.json` and the lockfile. `ci.yml` runs `check-sdk-pin.sh --tier test`, then builds once and stamps `X.Y.Z.N`.
3. **Deploy to TEST.** `gh workflow run deploy-test.yml --ref dev [-f version=X.Y.Z.N]`. Empty `version` takes the newest `dev` build. The `Sanity check TEST` job loads that same zip.
4. **Test it.** Testers load `test-current` unpacked. For the store item: first `gh workflow run release-store.yml --ref dev -f tier=test -f status_only=true`, then `-f tier=test -f version=X.Y.Z.N` (dry run, default), then the same with `-f dry_run=false`. Set `-f replace_pending=true` only to cancel a pending submission on purpose.
5. **Replace the prerelease with a release.** After the TEST pass the SDK maintainer releases the SDK (npm `next`, then `latest`). Open a pull request into `dev` that pins that released version. The new build `X.Y.Z.N+k` goes through steps 3 and 4 again, because a prerelease build can never be promoted.
6. **Cut the release.** Pull request `dev` into `master` (merge commit). `ci.yml` runs `check-sdk-pin.sh --tier prod` on it and fails while the pin is a prerelease; `release.yml` runs it again on `master` before Release Please.
7. **Release to the PROD store item.** The version must be the one that already went to the TEST store item with the same bundle.
   - `gh workflow run release-store.yml --ref dev -f tier=prod -f status_only=true` (read-only, needs no approval).
   - `gh workflow run release-store.yml --ref dev -f tier=prod -f version=X.Y.Z.N` (dry run: runs the PROD guard with signatures, changes nothing).
   - The same with `-f dry_run=false`: the `production` reviewers approve; the job uploads and submits with `STAGED_PUBLISH`.
   - After Google's review the owner presses **Publish** in the dashboard.
8. **Hosted bundle.** Not covered by a workflow here. Before that deploy run `scripts/ci/check-sdk-pin.sh --tier prod --build-info <build-info.json of that build> --verify-signatures`. The rest is not documented yet.

## What never happens

- Committing a `file:`, `link:` or tarball SDK pin, or any path that exists on one machine. Committed Client code takes the SDK from npm at an exact version.
- Shipping a prerelease SDK (such as `-dev.`) to PROD. The PROD guard refuses it.
- Rebuilding between TEST and PROD. The zip that CI built on `dev` is the one that is tested and the one that ships; a store zip is never packaged from a second build.
- Setting `UDAN_SDK_PATH` in CI. `production` and `qa` builds and any build with `CI` set refuse it, and the pin guard fails when it is set.
- Uploading, releasing or shipping a zip that was built with a secret. `scripts/ci/check-env-keys.sh` and `check-store-zip.sh` fail such a build.

## Promotion path

```mermaid
flowchart LR
  L["LOCAL: UDAN_SDK_PATH or tarball, dev build only"] -.->|"never committed"| X0["Not a build to release"]
  N["SDK on npm: dev prerelease or released version"] --> PIN["Exact pin PR into dev"]
  PIN --> G1{"ci.yml: check-sdk-pin.sh --tier test"}
  G1 -->|"pass"| B["One CI build on dev, X.Y.Z.N"]
  G1 -->|"fail"| R1["PR refused"]
  B --> DT["Deploy to TEST: test-current, same zip"]
  B --> TS["Release to Chrome Web Store tier=test: TEST item"]
  DT --> OK{"TEST pass, released SDK pinned?"}
  TS --> OK
  OK -->|"prerelease pin"| PIN
  OK -->|"yes"| G2{"ci.yml PR into master: --tier prod"}
  G2 -->|"fail"| R2["Release refused"]
  G2 -->|"pass"| G3{"release-store.yml tier=prod: --tier prod on build-info.json, --verify-signatures"}
  G3 -->|"fail"| R3["Upload refused"]
  G3 -->|"pass"| A["environment production: reviewers approve"]
  A --> P["Chrome Web Store PROD item, STAGED_PUBLISH, owner presses Publish"]
  B -.->|"hosted bundle: run the guard by hand"| H["Hosted script bundle, no workflow here"]
```
