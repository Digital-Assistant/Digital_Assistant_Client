# Parked files

Files that the extension does not use, kept because they may be useful later. They are in git, but nothing builds,
type-checks or tests them.

- Do not import from `parked/`, and do not delete anything in it. The owner decides what happens to each group.
- To use a file again, `git mv` it back to its original path, install the packages it needs, and run the checks.
- The files are unchanged, so their relative imports fit the original path, not this folder.
- An original path is the path at the time of parking. The live code is in `src/app/`, `src/features/` and `src/ui/`
  ([ADR 0008](../docs/adr/0008-panel-module-structure.md)), so check the imports of a file that comes back.

All of them came into this repository with commit `a4ada35b6`.

## `figma-exports/`

Screens exported from Figma. The live components were written from them.

| Here | Original path | What it is |
| --- | --- | --- |
| `imports/*.tsx` (20) | `src/imports/` | Complete screens with fixed sizes and sample text |
| `imports/svg-*.ts` (13) | `src/imports/` | Icon paths that no live component uses |
| `figma/ImageWithFallback.tsx` | `src/components/figma/` | Image with a placeholder when loading fails |
| `Guidelines.md` | `src/guidelines/` | Developer guidelines of the former UI repository: configuration, component roles, SDK patterns. Not checked against the current code |

Nine of the screens use an icon file that live components use too. Those nine icon files stay in `src/imports/`.

Packages: `react` and `clsx`. The extension has both.

## `ui-templates/`

47 files of the [shadcn/ui](https://ui.shadcn.com) component set, original path `src/components/ui/`. They import each
other, `./utils` and the packages below. `sonner.tsx` is used and lives in `src/ui/`.

The panel CSS is built from the live folders of `src/` only, so it does not contain the classes that only these components use.

| Package | Version |
| --- | --- |
| `@radix-ui/react-accordion` | 1.2.12 |
| `@radix-ui/react-alert-dialog` | 1.1.15 |
| `@radix-ui/react-aspect-ratio` | 1.1.8 |
| `@radix-ui/react-avatar` | 1.1.11 |
| `@radix-ui/react-checkbox` | 1.3.3 |
| `@radix-ui/react-collapsible` | 1.1.12 |
| `@radix-ui/react-context-menu` | 2.2.16 |
| `@radix-ui/react-dialog` | 1.1.15 |
| `@radix-ui/react-dropdown-menu` | 2.1.16 |
| `@radix-ui/react-hover-card` | 1.1.15 |
| `@radix-ui/react-label` | 2.1.8 |
| `@radix-ui/react-menubar` | 1.1.16 |
| `@radix-ui/react-navigation-menu` | 1.2.14 |
| `@radix-ui/react-popover` | 1.1.15 |
| `@radix-ui/react-progress` | 1.1.8 |
| `@radix-ui/react-radio-group` | 1.3.8 |
| `@radix-ui/react-scroll-area` | 1.2.10 |
| `@radix-ui/react-select` | 2.2.6 |
| `@radix-ui/react-separator` | 1.1.8 |
| `@radix-ui/react-slider` | 1.3.6 |
| `@radix-ui/react-slot` | 1.2.4 |
| `@radix-ui/react-switch` | 1.2.6 |
| `@radix-ui/react-tabs` | 1.1.13 |
| `@radix-ui/react-toggle` | 1.1.10 |
| `@radix-ui/react-toggle-group` | 1.1.11 |
| `@radix-ui/react-tooltip` | 1.2.8 |
| `class-variance-authority` | 0.7.1 |
| `clsx` | 2.1.1 |
| `cmdk` | 1.1.1 |
| `embla-carousel-react` | 8.6.0 |
| `input-otp` | 1.4.2 |
| `lucide-react` | 0.487.0 |
| `react-day-picker` | 9.14.0 |
| `react-hook-form` | 7.71.2 |
| `react-resizable-panels` | 2.1.9 |
| `recharts` | 2.15.4 |
| `tailwind-merge` | 3.5.0 |
| `vaul` | 1.1.2 |

These are the versions installed when the files were parked, with React 19. `clsx`, `lucide-react` and
`tailwind-merge` are still installed, the others are not.

## `experiments/`

Earlier ways to mount the panel, and pages for a Vite setup that this repository does not have.

| Here | Original path | What it is |
| --- | --- | --- |
| `App.debug.tsx` | `src/` | Panel in a Shadow DOM, with debug output |
| `App.shadow.tsx` | `src/` | Panel as an embeddable widget in a Shadow DOM |
| `App.simple-shadow.tsx` | `src/` | Smallest version of the same idea |
| `ShadowRootContext.tsx` | `src/contexts/` | React context that hands the shadow root to portals |
| `index.root.html` | `index.html` | Vite page for `src/main.tsx` |
| `index.src.html` | `src/index.html` | Vite page for `main.tsx` |
| `test-vite-shadow-css.html` | `src/` | Test page for CSS in a Shadow DOM |

Packages: only `react` and `react-dom`.
