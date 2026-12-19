# 0005. Lint, format and type rules

## Context

The repository has a type check, unit tests and knip, but no lint gate, no shared formatting and a loose `tsconfig.json`. The audit found hooks called after an early return, buttons without a `type`, `any` types and no limit on warnings. The code base has hundreds of existing warnings, so a gate that fails on each one cannot start. The change must not alter a screen or a behaviour.

## Decision

1. ESLint 10 runs with the flat config [`eslint.config.mjs`](../../eslint.config.mjs), through `npm run lint`. It covers `src`, `tests` and `scripts`. `parked/`, `dist/`, `build/` and `out/` are ignored.
2. The config uses `@eslint/js`, `typescript-eslint` 8, `eslint-plugin-react-hooks` 7, `eslint-plugin-jsx-a11y` 6 and `globals`. `package.json` overrides the `eslint` peer of `eslint-plugin-jsx-a11y` so that it uses the installed ESLint 10. The override stays until the plugin supports ESLint 10 itself.
3. Three rules are errors from the start: `react-hooks/rules-of-hooks`, `no-self-assign`, and a `<button>` without a `type` attribute (`no-restricted-syntax`). A button that submits a form says `type="submit"`; every other button says `type="button"`.
4. Every other rule is a warning, among them `@typescript-eslint/no-explicit-any`, `@typescript-eslint/no-unused-vars`, the accessibility rules, `react-hooks/exhaustive-deps` and the compiler rules of `react-hooks` 7. A compiler rule is a warning and never `off`.
5. The `lint` script is `eslint . --max-warnings <N>`, where `<N>` is the measured warning count. The limit only goes down: a change that fixes warnings lowers it in the same pull request, and no change raises it.
6. Prettier uses one shared set of settings and a `format:check` script.
7. TypeScript `strict` is on, the `UDA*` globals have one declaration file, and `tests` have their own type check.
8. CI runs these checks and `CI Gate` needs each one: the job `typecheck` runs `npm run typecheck`; the job `lint` runs `npm run lint`, `npm run format:check`, `npm run knip` and `npm run html:check` (`html-validate` over `public/options.html`, config `scripts/ci/htmlvalidate.json`); the job `size` runs `npm run size`, which makes the production build (`npm run build:prod`) and then runs `size-limit`.
9. `npm run size` (`size-limit` with `@size-limit/file`, the `size-limit` key of `package.json`) checks the raw byte size of each file in `dist/assets/`. A limit is the size of the production build plus 2%, rounded up. A change that grows a bundle past its limit raises the limit in the same pull request and says why.
10. The production build drops only `console.log`, `console.debug` and `console.info` (terser `compress.pure_funcs`). `console.error` and `console.warn` stay, so a field problem leaves a trace. A log line never prints a token, a session key, a user id, an email or a whole session object; an error from an HTTP client holds the request with its headers, so the line prints `describeError(error)` (`src/util/describeError.ts`: the message and the HTTP status) and never the error object.

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Make every rule an error and fix the code first | Needs a large code change with a risk to behaviour; this change keeps screens and behaviour the same |
| Warnings without a limit | A warning count that can grow is not a gate |
| Turn off the `react-hooks` compiler rules that report | Hides real findings; a warning keeps them visible and counted |

## Consequences

### Positive

- A hook after an early return, a self-assignment and a button without a type fail the build.
- The warning count can only fall.

### Negative / Trade-offs

- The existing warnings stay until later changes fix them.
- The `package.json` override of `eslint-plugin-jsx-a11y` is a workaround that someone must remove later.
