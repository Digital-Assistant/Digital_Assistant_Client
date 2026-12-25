# Architecture overview

This repository is the Chrome extension (Manifest V3) of the Universal Digital Assistant Network. It holds the
panel UI, the content scripts and the background worker. The core logic comes from the published npm package
`@udan/digital-assistant-sdk`, pinned to an exact version in [`package.json`](../../package.json). This page is the
map. [`README.md`](../../README.md) and [`AGENTS.md`](../../AGENTS.md) hold the details.

## Components and entry points

`webpack.config.js` builds seven entries into `assets/` of the output folder (`build/` or `dist/`).
`public/` is copied to the output root, so `manifest.json` and `options.html` sit beside `assets/`.

| Bundle | Source | Role |
| --- | --- | --- |
| `UDAInjectHeaders` | `src/InjectHeaders.ts` | Content script at `document_start`. Adds a script tag for `UDAHeaders.js` to the page |
| `UDAHeaders` | `src/Headers.ts` | Runs in the page. Starts click tracking early, through `src/util/headers/clickTracking.ts`. It imports no SDK code and not the message contract, so the bundle stays small |
| `UDAPluginSDK` | `src/ExtensionSDK.ts` | Content script at `document_end`, about 17 KB: of the SDK it imports only `@udan/digital-assistant-sdk/browser-env`. Checks browser and screen size, adds a script tag for `UDASdk.js`, and passes messages between the page and the background worker. It uses the names and types of [`src/messaging/contract.ts`](../../src/messaging/contract.ts). Page events are untrusted: a sign-in request reaches the worker only after a trusted click on the panel, each event maps to fixed actions, and a wrong shape is dropped ([ADR 0006](../adr/0006-one-message-contract.md)) |
| `UDASdk` | `src/main.tsx` | Runs in the page. Mounts the React panel (`src/App.tsx`) once the TEST or PROD choice is known (or after a short timeout). The mount is a `<udan-root>` element, a child of `<html>`, that holds `#udan-react-root` with an open shadow root; the panel renders into the `#udan-react-app-root` div inside that shadow root |
| `UDABackground` | `src/Background.ts` | Service worker. Sign-in, session, and the environment choice. The entry file registers the listeners and makes the startup calls; the parts are in `src/worker/` ("Background worker" below) |
| `UDAOptions` | `src/Options.ts` | Script of the options page `public/options.html` |
| `UDALoad` | `src/InjectSDK.ts` | Not in the manifest, and in the hosted output only: the extension zips do not carry it. Entry point for host pages loading the built Client by `<script>`. When the browser and screen checks pass, it loads `src/AuthService.ts` and then `src/main.tsx` (`import()` in `eager` mode: the modules stay in the one `UDALoad.js` file, with no extra chunk) |

The content scripts, the background worker and the options page are declared in
[`public/manifest.json`](../../public/manifest.json). Changes to it need the owner's approval
([`AGENTS.md`](../../AGENTS.md), "Environment settings").

## Background worker

`src/Background.ts` imports the parts of `src/worker/`, registers `runtime.onMessage`, `tabs.onActivated` and
`storage.onChanged` at top level and makes the startup calls. The parts, in import order (a later one may import an
earlier one, never the reverse; the entry file comes last):

| File | Holds |
| --- | --- |
| `environment.ts` | The TEST or PROD choice, the applied build config, the toolbar badge and the notice to the tabs |
| `session.ts` | The setup of a task, the held sessions, the Keycloak session and access token, the Chrome identity session, sign-out and the move of the keys of earlier versions |
| `signIn.ts` | The Sign-in button: which flow runs, the two halves around the sign-in window and which message code the tab gets |
| `router.ts` | The message types, the `Map` of handlers, the listeners, the startup call and all work that goes into the queue |
| `queue.ts` | The one queue and the time limit of a task. It imports no other part, and only `router.ts` imports it |

The parts share state through functions. They are imported before the body of the entry file runs, so none of them
does storage, message or environment work while it loads.

All work runs in the queue, one task at a time, for TEST and PROD together: the SDK holds one config and one token
for the whole worker. A task first sets up the environment of its message. The session and the tokens are stored for
each environment. The sign-in window is open between two tasks ([ADR 0009](../adr/0009-state-ownership.md)).

## Panel code

The panel code has three places. `src/app/` is the shell: `HomePageUser`, `Layout`, `Header`, `Footer`,
`FloatingButton`, `SettingsMenu`, `NotificationObserver` and `PanelPositionContext`. `src/ui/` holds building blocks
without feature knowledge: buttons, fields, dialogs (also delete, share and report),
`EnvironmentBadge`, `FutureControl`, the toaster, and the `cn` and `focus` helpers. `src/features/<feature>/` holds the
components, views, hooks and types of one feature:

- `src/features/auth/` is the sign-in state of the panel (`AuthContext`) and `LoginScreen`.
- `src/features/recording/` is making a new recording: `StartRecording`, `Countdown`, `RecordingScreen` and
  `SavingProgress`.
- `src/features/sequence/` is the recording of a sequence. `recording.ts` has the shapes of a recording, its steps and
  its save data. `useSequenceForm.ts` is the form of the name, the aliases, the permissions, the status and the replay
  delay. `RecordingScreen` (a new recording) and `RecordingDetail` (the label editor of an opened recording) use it and
  pass its `fields` to `FinalSaveScreen`; each point where the two screens differ is a named option of the hook. The
  screens make the save call themselves. `useStepEditor.ts` is the form of one step: its fields, loaded again only when
  the step (place and id) changes, its actions and, while a step is edited, the draft that it writes to the SDK.
  `StepForm.tsx` gives it its props and chooses between `RecordingStepView.tsx` (while recording) and
  `EditingStepView.tsx` (a step of an opened recording), which share the card in `StepCard.tsx`. `selection.ts` reads
  and writes the selected recording and its playing flag, which live in the `localStorage` of the page because the SDK's
  playback engine uses them there, and has the hook that the result list renders from
  ([ADR 0009](../adr/0009-state-ownership.md)).
- `src/features/playback/` is an opened recording: `RecordingDetail` with its title bar, steps, player controls and feedback
  buttons. `usePlayback.ts` has
  the play state, the SDK events that change it (`BackToSearchResults`, `PausePlay`, `ContinuePlay` and playback
  completed) and the actions: play, pause, restart, play one step and reset of the step statuses. `useVote.ts` has the
  user's vote. The recording itself stays in the component, which gives both hooks its value and setter.
- `src/features/search/` is the search of recordings: the result list (`SearchResults`, `RecordingCard`, `Tab`) and the
  search field of the panel header. `useVoiceSearch.ts` has the browser's speech
  recognition: the mic state, the chosen language and, for a language other than `en-US`, the translation of what it
  heard into English. `SearchBar.tsx` shows the field with its clear, voice and language controls and holds no state.
  `src/app/Header.tsx` calls the hook once and shows the bar in one of two places, by the scroll position, so the
  typed text, the mic state, the chosen language and an open language list stay when the bar moves.

`src/features/futureFeatures.ts` is the registry of unfinished features, and `src/ui/FutureControl.tsx` shows their controls
([ADR 0004](../adr/0004-preserve-and-mark-unfinished-features.md)).

What may import what (`no-restricted-imports` in [`eslint.config.mjs`](../../eslint.config.mjs), decided in
[ADR 0008](../adr/0008-panel-module-structure.md)):

| From | May import | Must not import |
| --- | --- | --- |
| `src/app/`, `src/App.tsx` | anything | |
| `src/features/<feature>/` | its own folder, `sequence`, `auth`, `futureFeatures.ts`, `ui`, services, util; `search` also `playback` | other features, `src/app/` |
| `src/ui/` | `ui`, `imports`, `messaging` and other code outside the next column | `features`, `app`, `services`, the SDK; exception: `FutureControl` (`futureFeatures.ts`) |

## Sign-in

Sign-in runs in the background worker. `src/browser-auth/LoginWithKeycloak.ts` does authorization code with PKCE.
`src/browser-auth/LoginWithBrowser.ts` is the older Chrome identity path. `src/AuthService.ts` runs in the page as part
of `UDASdk` (`src/services/runtimeEnvironment.ts` imports it first) and also in `UDALoad`; it answers the SDK's
session requests with the SDK's own helpers. The rules and the choice
between the paths are in [`README.md`](../../README.md), "Sign-in and where the config lives".

## TEST or PROD at runtime

One build serves both environments. `src/config/runtimeEnvironment.ts` holds the rules, and `src/config/tierStamp.ts`
reads the `tier.json` stamp of a store install. The options page stores an override in `chrome.storage.local`.
The precedence is in [`README.md`](../../README.md), "TEST or PROD at runtime".

## Build configuration

Public build-time keys come from `environments/<build>.env`. The key list is `environments/env.example`.
`scripts/build-env.js` reads both, and `webpack.config.js` inlines the values with `DefinePlugin`.
`src/config/buildConfig.ts` exposes them to the code. Secret keys stay empty:
`scripts/ci/check-env-keys.sh` (run by `scripts/ci/package-extension.sh` in CI) fails the build otherwise.

## Styling build

The panel CSS is built, not pasted. `src/App.tsx` imports `src/styles/globals.css` as the only style source. In the
build, the `.css` rule of `webpack.config.js` runs `postcss-loader` (`postcss.config.js`) with `@tailwindcss/postcss`,
then `css-loader`, then `customStyleLoader`, which puts the style into the shadow root `#udan-react-root`.
`globals.css` starts with `@import 'tailwindcss' source(none);` and names the folders that hold JSX with `@source`
(`src/app`, `src/features`, `src/ui`, `src/App.tsx`, `src/main.tsx`; never `parked/`), so a new class in a
live component gets a rule. Hand-written rules sit in `src/styles/*.css` (`future-control.css`), imported at the end of
`globals.css` and outside any `@layer`. A browser ignores `@property` in a shadow root, so a small PostCSS plugin
(`scripts/css/postcss-host-defaults.cjs`) copies the default of each `@property --tw-*` to a `:host` rule. The CSS is text
inside `UDASdk.js` and `UDALoad.js`, so `css-minimizer-webpack-plugin` does not shrink it. `rem` follows the root font
size of the host page. The decision is in [ADR 0007](../adr/0007-build-tailwind-for-shadow-dom.md).

## Distribution channels

The built Client reaches users in two ways (cross-repository decision: [workspace ADR 0003][workspace-adr-0003]):

- **Browser extension stores** (Chrome today; Firefox, Edge and Safari planned): each store's review queue and
  auto-update schedule rolls out updates over days to weeks, so multiple Client versions run against the Server at once.
- **UDAN-hosted `<script>` bundle:** host pages load the latest built Client directly (`UDALoad` / `dist`), which
  embeds the latest SDK. Every host page updates at once on deploy, so TEST-before-PROD is the safeguard rather than
  versioned URLs.

[workspace-adr-0003]: https://github.com/Digital-Assistant/udan-workspace/blob/dev/docs/adr/0003-distribution-channels-and-release-decoupling.md

## The SDK dependency

The extension imports the SDK from npm. Committed code always takes it from npm at an exact version, and
`scripts/ci/check-sdk-pin.sh` enforces that. The SDK holds the core logic; this repository supplies the browser parts:
the content scripts, the worker and the panel UI.

Three ways bring an SDK change into a build while it is tried (decision: [ADR 0002](../adr/0002-local-sdk-alias-and-sdk-pin-guard.md);
steps: [`README.md`](../../README.md), "Trying an SDK change"):

- **Local alias.** `UDAN_SDK_PATH` makes `scripts/sdk-alias.js` point webpack at an SDK checkout (the main entry and
  `browser-env`), in a development build or `npm start` only. A production or qa build, or a build with `CI` set, refuses it.
- **CI tarball.** An SDK CI tarball installed with `npm install --no-save` replaces the package in `node_modules`
  until the next `npm ci`.
- **npm `dev` prerelease.** A `-dev.` version pinned in a pull request goes to TEST. The PROD guard refuses it.

The PROD guard runs `check-sdk-pin.sh --tier prod` in `release.yml`, on a pull request into `master`, and in
`release-store.yml` (`tier=prod`) on the `build-info.json` of the shipped build, with signature verification.

```mermaid
flowchart LR
    Page["Host page"]
    CS["Content scripts<br/>UDAInjectHeaders, UDAPluginSDK"]
    Panel["Page scripts<br/>UDAHeaders, UDASdk"]
    BG["Background worker<br/>UDABackground"]
    Opt["Options page<br/>UDAOptions"]
    SDK["npm SDK (exact pin)"]
    Page --- CS
    CS -->|adds script tags| Panel
    CS <-->|runtime messages| BG
    Opt <-->|runtime messages, storage| BG
    CS -->|uses| SDK
    Panel -->|uses| SDK
    BG -->|uses| SDK
```
