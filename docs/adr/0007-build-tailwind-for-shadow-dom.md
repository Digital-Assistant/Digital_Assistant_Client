# 0007. Build Tailwind for Shadow DOM

## Context

The panel renders inside an open shadow root (`#udan-react-root`, see [the overview](../architecture/overview.md)), so a style sheet of the host page never reaches it. `customStyleLoader` in [`webpack.config.js`](../../webpack.config.js) inserts the panel's style into that shadow root.

The components use Tailwind class names. The sheet that the panel used to load was a precompiled Tailwind output that someone pasted into `src/index.css`, with no Tailwind build behind it. A class that the pasted file did not hold had no rule, however a component wrote it: the file did not follow the components. About 40 classes of live components (error colours, disabled states, some sizes) had no style.

Two facts of the browser shape the build:

- A browser ignores `@property` inside a shadow root. Tailwind v4 declares the defaults of its `--tw-*` variables with `@property ... initial-value`, so in the shadow root a utility that reads `--tw-shadow`, `--tw-ring-shadow`, `--tw-translate-x` or similar becomes invalid when nothing sets the variable, and its style is lost. Tailwind also writes the defaults in `@layer properties`, but that block sits behind an `@supports` test for old browsers and applies to `*`; it does not run in the browsers that the extension targets.
- `rem` follows the root font size of the host page, not of the panel. The panel sets `html { font-size: var(--font-size) }`, but `html` is not in the shadow tree, so the host page's value decides. This is the existing behaviour and this record does not change it.

## Decision

1. [`src/styles/globals.css`](../../src/styles/globals.css) is the one style source of the panel. [`src/App.tsx`](../../src/App.tsx) imports it and nothing else. It starts with `@import 'tailwindcss' source(none);`, so Tailwind does not scan on its own, and names the folders to scan with `@source`: `src/components`, `src/features`, `src/contexts`, `src/App.tsx` and `src/main.tsx`. `parked/` is never a source, so a class of a parked file gets no rule. A new class in a live component gets its rule at the next build.
2. The `.css` rule of `webpack.config.js` is `customStyleLoader`, `css-loader`, `postcss-loader`. [`postcss.config.js`](../../postcss.config.js) runs `@tailwindcss/postcss` and then the plugin of rule 3.
3. [`scripts/css/postcss-host-defaults.cjs`](../../scripts/css/postcss-host-defaults.cjs) reads the finished output. For each `@property --tw-*` that has an `initial-value`, it adds that default to one `:host` rule in `@layer theme`. The `@property` rules stay. Because the plugin reads the output, a Tailwind update that adds, drops or changes a variable needs no change here. The panel does not depend on `@layer properties`. Do not remove this step: without it the shadow-root panel loses the styles of every utility that reads a `--tw-*` variable.
4. The layer order is the one of Tailwind: `theme, base, components, utilities`. Unlayered rules win over layered ones: the design tokens (`:root, :host`, `.dark`), `html` and the hand-written rules are unlayered.
5. Hand-written rules live in `src/styles/*.css` and `globals.css` imports them at its end, after the layers and outside any `@layer`. [`src/styles/future-control.css`](../../src/styles/future-control.css) holds the classes of `FutureControl` (`.uda-future-control*`). It is plain CSS, so it works in the shadow root, and it is unlayered so that it wins over the layered utilities of `IconButton`.
6. A class that a component builds from a variable (`text-${color}`) cannot be found by the scan. Write the full class name somewhere in a scanned file, or add `@source inline(...)` for it. `npm run css:unstyled` lists the class names of the components that have no rule, and the parts of names that are built from a variable.
7. Versions are exact: `tailwindcss` and `@tailwindcss/postcss` have the same version, and `postcss-loader` is exact too (see `package.json`). A minor release of Tailwind can change an output value (a default shadow, a colour mix). On each change of these versions, build the panel, compare the screenshots (`npm run test:screenshots`), and approve the differences on purpose ([AGENTS.md](../../AGENTS.md)).
8. `tests/panelCss.test.ts` builds the sheet and reads the CSS text. It checks the `:host` default of each `@property --tw-*`, the marker rules, a class that needs the build, and that no class that only `parked/` uses is in the output. `npm run css:build -- <file>` writes the sheet to a file, `npm run css:unstyled -- <file>` lists the classes without a rule, and `npm run css:diff -- <old> <new>` compares the classes of two sheets.

```mermaid
flowchart LR
    A[src/components, features, contexts, App.tsx, main.tsx] -->|@source| B[Tailwind via @tailwindcss/postcss]
    G[src/styles/globals.css<br/>theme, base rules, hand-written imports] --> B
    B --> C[postcss-host-defaults<br/>@property --tw-* to :host]
    C --> D[css-loader]
    D --> E[customStyleLoader]
    E --> F[style tag in the shadow root]
```

## Alternatives Considered

| Alternative | Why it is rejected |
| --- | --- |
| Keep the pasted precompiled sheet | A class that is not in the file has no rule; the file drifts from the components |
| Let Tailwind scan the project automatically | It would pick up `parked/` and other folders, so classes of unused files reach the panel |
| Rely on `@layer properties` for the defaults | It sits behind an `@supports` test and applies to `*`; it is not made for a shadow root |
| Write the `--tw-*` defaults by hand | A Tailwind update can add a variable and leave it out |
| Add the `:host` rule in a post-build script | The step must run for the development and the production build alike; a PostCSS plugin runs in both |

## Consequences

### Positive

- A new class in a live component works without an edit of a style file.
- The panel gets the styles of classes that had no rule before (error colours, disabled states).
- The shadow-root defaults come from the build output, so a Tailwind update cannot leave a variable out.

### Negative / Trade-offs

- The visual result changes where a class had no rule. Screenshots are compared and approved by a person.
- A class built from a variable is not found; it needs a written-out class or `@source inline(...)`.
- `rem` still follows the root font size of the host page.
- The CSS stays as text in `UDASdk.js` and `UDALoad.js`, so `css-minimizer-webpack-plugin` does not shrink it.
