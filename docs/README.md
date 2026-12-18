# Documentation

This folder holds the permanent documentation of the Client. Start with the page that matches your question.

| Page | What it holds |
| --- | --- |
| [`architecture/overview.md`](architecture/overview.md) | Components, entry points, sign-in, TEST or PROD choice and build configuration |
| [`adr/README.md`](adr/README.md) | The index of architecture decision records, including [ADR 0002](adr/0002-local-sdk-alias-and-sdk-pin-guard.md) on the SDK dev loop and the SDK pin guard |
| [`release-and-environments.md`](release-and-environments.md) | How LOCAL, TEST and PROD differ (SDK source, build, tier stamp, delivery, approvals, guard, rollback) and how a build is promoted |
| [`store-listing-draft.md`](store-listing-draft.md) | Draft text for the Chrome Web Store listing |
| [`agentic-readiness-report/`](agentic-readiness-report/README.md) | The audit reports: a point-in-time audit record; do not edit |

Pages at the repository root:

- [`README.md`](../README.md): what the extension is, how to build, test and install it. "Trying an SDK change" has the three ways to run an SDK change in the extension.
- [`AGENTS.md`](../AGENTS.md): the rules for AI coding agents.
- [`CONTRIBUTING.md`](../CONTRIBUTING.md): how a change reaches `dev`.
