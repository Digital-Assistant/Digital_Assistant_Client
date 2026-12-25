# Architecture decision records

Each record states one current decision about this repository. Copy [`0000-template.md`](0000-template.md) for a new
one. Number it as the highest number used, plus one.

| Number | Title | Summary |
| --- | --- | --- |
| [0000](0000-template.md) | Template | The four sections every record has |
| [0001](0001-defer-babel-8.md) | Stay on Babel 7 until babel-loader supports Babel 8 | Dependabot ignores `@babel/*` major bumps; `babel.config.js` stays small |
| [0002](0002-local-sdk-alias-and-sdk-pin-guard.md) | Try an SDK change through a local alias and guard the SDK pin | `UDAN_SDK_PATH` alias for development builds only; `check-sdk-pin.sh` lets only an exact, signed, non-prerelease npm SDK reach PROD; a `-dev.` pin is allowed for TEST |
| [0003](0003-refactor-in-small-steps-on-dev.md) | Refactor in small steps on dev | Small pull requests directly into `dev`; the tag `pre-refactoring` marks the start; the SDK comes from npm and its pin changes in its own pull request |
| [0004](0004-preserve-and-mark-unfinished-features.md) | Preserve and mark unfinished features | The registry `src/features/futureFeatures.ts`, `@future <id>` tags checked by a test, "Coming soon" controls, nothing tagged is deleted (unused files move to `parked/`) |
| [0005](0005-lint-format-and-type-rules.md) | Lint, format and type rules | ESLint 10 flat config with a warning limit that only goes down, shared Prettier settings, strict types, size limits and the CI gates |
| [0006](0006-one-message-contract.md) | One message contract | `src/messaging/contract.ts` names every event, action, alert code and payload; the values are fixed and tested; page events are untrusted; the contract imports no SDK; `UDADebugSetEvent` is removed |
| [0007](0007-build-tailwind-for-shadow-dom.md) | Build Tailwind for Shadow DOM | `src/styles/globals.css` is the one style source, built by `postcss-loader` with `@tailwindcss/postcss` and `@source` for the live folders of `src`; a small PostCSS step copies each `@property --tw-*` default to `:host`; hand-written rules live in `src/styles/`; exact Tailwind versions, screenshots compared on a change |
| [0008](0008-panel-module-structure.md) | Panel module structure and import rules | `src/app/`, `src/features/<feature>/`, `src/ui/`; `no-restricted-imports` keeps the direction, with named exceptions |
| [0009](0009-state-ownership.md) | State ownership | Worker: one queue for TEST and PROD that only the router fills; session and tokens stored for each environment; the sign-in window outside the queue; time limits. Panel: the page's `localStorage` owns the selected recording, and only `selection.ts` uses its two keys |
| [0010](0010-api-calls-through-the-worker.md) | API calls through the worker | Proposed: the panel names an operation of a closed list and the worker sends the request with the token, outside its queue; the page of the extension gets no token; the SDK needs a transport setting |
