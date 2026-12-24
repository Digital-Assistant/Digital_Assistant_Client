// PostCSS plugin: copies the default of each Tailwind `@property --tw-*` onto `:host`.
//
// Why: the panel lives in a Shadow DOM, and a browser ignores `@property` inside a shadow root. A
// Tailwind utility that reads a `--tw-*` variable (`shadow`, `ring`, `translate`, `border`, `space-y`,
// ...) needs the default that `@property` would give, or the whole declaration is invalid and the
// style is lost. Tailwind also writes the defaults in `@layer properties`, but that block sits behind
// an `@supports` test for old browsers and applies to `*`, so this build does not depend on it.
//
// What: for each `@property --tw-*` in the output that has an `initial-value`, the plugin adds
// `--tw-*: <initial-value>` to one `:host` rule in `@layer theme`. The `@property` rules stay as they
// are (they still work in a normal document). A property without an `initial-value` has the
// "guaranteed-invalid" default, which is the same as no declaration, so the plugin skips it.
//
// It reads the finished output, so a Tailwind update that adds or changes a variable is picked up
// without a change here. `tests/panelCss.test.ts` checks the result.
const PREFIX = '--tw-';

/** @type {import('postcss').PluginCreator<void>} */
const hostDefaults = () => ({
    postcssPlugin: 'udan-tw-host-defaults',
    OnceExit(root, { AtRule, Rule, Declaration }) {
        const defaults = new Map();
        root.walkAtRules('property', (atRule) => {
            const name = atRule.params.trim();
            if (!name.startsWith(PREFIX)) return;
            let value;
            atRule.walkDecls('initial-value', (decl) => {
                value = decl.value;
            });
            if (value !== undefined) defaults.set(name, value);
        });
        if (defaults.size === 0) return;

        const host = new Rule({ selector: ':host' });
        for (const [prop, value] of defaults) {
            host.append(new Declaration({ prop, value }));
        }
        const layer = new AtRule({ name: 'layer', params: 'theme' });
        layer.append(host);
        root.append(layer);
    },
});
hostDefaults.postcss = true;

module.exports = hostDefaults;
