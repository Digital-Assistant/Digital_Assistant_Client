# Parked files

Files that the extension does not use, kept because they may be useful later. They are in git, but nothing builds,
type-checks or tests them.

- Do not import from `parked/`, and do not delete anything in it. The owner decides what happens to each group.
- To use a file again, `git mv` it back to its original path, install the packages it needs, and run the checks.
- The files are unchanged, so their relative imports fit the original path, not this folder.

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
