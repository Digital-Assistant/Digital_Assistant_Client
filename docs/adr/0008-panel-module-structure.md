# 0008. Panel module structure and import rules

## Context

The React components of the panel sat in one flat folder, `src/components/`, while the hooks and views that they use sat in `src/features/<feature>/`. One feature was spread over two places, shared building blocks stood between feature screens, and nothing stopped an import in any direction.

## Decision

1. `src/features/<feature>/` holds the components, views, hooks and types of one feature: `auth`, `recording`, `playback`, `sequence` and `search`. `src/features/futureFeatures.ts` is the registry of [ADR 0004](0004-preserve-and-mark-unfinished-features.md) and belongs to no feature.
2. `src/ui/` holds building blocks without feature knowledge.
3. `src/app/` holds the panel shell that puts the features together.
4. The webpack entries stay at the top of `src/`. `browser-auth`, `config`, `messaging`, `services`, `util`, `types`, `imports`, `styles` and `worker` (the parts of the background worker) are folders of their own.
5. `no-restricted-imports` in [`eslint.config.mjs`](../../eslint.config.mjs) makes these errors:
   - a feature imports another feature, except `sequence` and `auth`;
   - a feature imports from `src/app/`;
   - `src/ui/` imports from `src/features/`, `src/app/`, `src/services/` or `@udan/digital-assistant-sdk`.
6. There are two exceptions, each named in the config:
   - `search` imports `playback`, because the result list opens a recording;
   - `src/ui/FutureControl.tsx` imports `src/features/futureFeatures.ts`, which is data and imports nothing.
7. A file is imported from the place where it is. There are no re-export files for other places.

```mermaid
flowchart TD
    App[src/app] --> F[src/features]
    App --> UI[src/ui]
    F --> UI
    S[features/search] --> P[features/playback]
    R[features/recording, playback, search] --> Q[features/sequence, features/auth]
```

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Keep `src/components/` beside `src/features/` | One feature stays in two places |
| Put `FutureControl` in `src/app/` | The features that use it would have to import from the shell |
| An ESLint plugin for module boundaries | A new dependency for rules that the built-in rule covers |
| Re-export files at the old places | Two paths for one file |

## Consequences

### Positive

- The code of a feature is in one folder.
- A wrong import direction fails `npm run lint`.

### Negative / Trade-offs

- The rules match the import path as written (relative or `@/`), and `import()` is not checked.
- A new shared feature or exception needs an edit of the config.
