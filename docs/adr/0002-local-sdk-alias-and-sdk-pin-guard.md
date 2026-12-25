# 0002. Try an SDK change through a local alias and guard the SDK pin

## Context

The extension takes the core logic from the npm package `@udan/digital-assistant-sdk`, pinned to an exact version in
[`package.json`](../../package.json) and [`package-lock.json`](../../package-lock.json). Until now every SDK change
needed an SDK release and a pin PR before it could run inside the extension, even only to see whether it works.

The hosted `<script>` bundle and the Chrome Web Store release both ship a Client build that contains the SDK. A host
page or a store user must never receive an SDK that came from a laptop, a branch or a prerelease
([workspace ADR 0003][workspace-adr-0003]). No workflow in this repository deploys the hosted bundle to PROD. The PROD
store release ships a `dev` CI build chosen by version ([`release-store.yml`](../../.github/workflows/release-store.yml)),
and the SDK of that build is in its `build-info.json` (`sdk.version`, `sdk.resolved`, `sdk.integrity`), which
[`scripts/ci/package-extension.sh`](../../scripts/ci/package-extension.sh) writes.

The cross-repository decision is [workspace ADR 0005][workspace-adr-0005]. The npm `dev` prerelease channel is
[SDK ADR 0007][sdk-adr-0007].

## Decision

1. **A development-only webpack alias.** `UDAN_SDK_PATH=<SDK checkout>` makes a development build or `npm start`
   resolve `@udan/digital-assistant-sdk` and its `browser-env` entry from that checkout's built output
   ([`scripts/sdk-alias.js`](../../scripts/sdk-alias.js), used by [`webpack.config.js`](../../webpack.config.js)).
   Libraries that both repositories depend on, and React, resolve to the Client's own `node_modules`, so the bundle
   holds one copy of each. The build throws when the variable is set for a production or qa build, or when `CI` is
   set. Nothing local is committed: `package.json` and the lockfile are not touched.
2. **A pin guard.** [`scripts/ci/check-sdk-pin.sh`](../../scripts/ci/check-sdk-pin.sh) fails unless the SDK is an exact
   version, `resolved` is under `https://registry.npmjs.org/@udan/digital-assistant-sdk/-/`, and `UDAN_SDK_PATH` is
   unset. With `--tier prod` it also refuses a prerelease version, and with `--verify-signatures` it checks the npm
   signature and provenance. It runs in three places:
   - `ci.yml` with `--tier test` on every build, and with `--tier prod` on a pull request into `master`, so a
     `dev` to `master` release PR fails while the pin is a prerelease;
   - `release.yml` (push to `master`) with `--tier prod` on the repository pin;
   - `release-store.yml` with `tier=prod`, with `--tier prod --build-info <build-info.json of the shipped build>
     --verify-signatures`, before any upload. The shipped build is the truth, not the pin on `dev`.
   The PROD deploy of the hosted bundle has no workflow here. Whoever deploys it must first run the same command,
   `scripts/ci/check-sdk-pin.sh --tier prod --build-info <build-info.json of that build> --verify-signatures`.
3. **A `-dev.` prerelease may be pinned for TEST.** A pin such as `0.16.0-dev.42.abc1234`, taken from the npm tag `dev`
   (SDK ADR 0007), is allowed on `dev` and passes `--tier test`. It must be replaced by a released version
   (`next` then `latest`) before a PROD store release; the PROD guard refuses it.

```mermaid
flowchart LR
  E["SDK edit"] --> A["Loop 1: local alias (UDAN_SDK_PATH, dev build only)"]
  E --> B["Loop 2: SDK CI tarball, ./udan sdk try"]
  E --> C["Loop 3: npm prerelease, tag dev"]
  C --> T["Client dev pin, Deploy to TEST"]
  R["Real SDK release, tag next then latest"] --> P["Client dev pin"]
  P --> G{"PROD guard: exact, non-prerelease, npmjs, signed"}
  T -.->|"prerelease pin"| G
  G -->|"pass"| S["Chrome Web Store PROD"]
  G -->|"fail"| X["Release refused"]
```

[workspace-adr-0003]: https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/adr/0003-distribution-channels-and-release-decoupling.md
[workspace-adr-0005]: https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/adr/0005-sdk-dev-loop-and-npm-only-prod.md
[sdk-adr-0007]: https://github.com/Digital-Assistant/Digital-Assistant-SDK/blob/dev/docs/adr/0007-npm-prerelease-channel.md

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| `npm link` or `yalc` | They change `node_modules` and often the lockfile or `package.json`, give a second copy of React and the shared libraries, and are easy to commit by mistake |
| A local tarball pinned in `package.json` (`file:`) | It puts a path that exists on one machine into committed files, and the PROD guard would have to be the only barrier |
| A private registry such as Verdaccio | One more service to run and trust; the tarball and the `dev` prerelease already cover the cases |
| GitHub Packages | A second registry and an auth token for every build; PROD must come from registry.npmjs.org only |

## Consequences

### Positive

- An SDK change runs in the extension in seconds with a watch build, without a release.
- A change can also be tried from a CI tarball, or put on TEST through a `-dev.` prerelease pin in a pull request.
- A PROD release can only carry an exact, non-prerelease, signed SDK from registry.npmjs.org, and the check reads the
  build that ships.
- Committed Client code always takes the SDK from npm at an exact version.

### Negative / Trade-offs

- The guard cannot see the hosted-bundle PROD deploy, because no workflow here does it. A person must run the command.
- A `-dev.` pin has to be replaced by a release before PROD, so a PROD release can be delayed by a pin PR.
- `--verify-signatures` needs the network and is not part of the offline tests; they stub `npm`.
- The alias is a local convenience; a build made with it is never a valid test of what ships.
