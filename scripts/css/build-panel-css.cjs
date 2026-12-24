// Builds the panel style sheet (`src/styles/globals.css`) with the PostCSS config of the repo,
// the same steps that `postcss-loader` runs in the webpack build.
//
//   node scripts/css/build-panel-css.cjs [out.css]     writes the file, or stdout without an argument
//
// `tests/panelCss.test.ts` and `npm run css:unstyled -- <file>` read the output as text. No network
// and no browser are needed. Not minified: that way a rule is easy to find.
const fs = require('node:fs');
const path = require('node:path');
// `postcss` is a peer of `postcss-loader` and is not a direct dependency: load the copy that
// `postcss-loader` uses, so the script and the webpack build run the same PostCSS.
const loaderDir = path.dirname(require.resolve('postcss-loader'));
const postcss = require(require.resolve('postcss', { paths: [loaderDir] }));

const root = path.resolve(__dirname, '..', '..');
const source = path.join(root, 'src', 'styles', 'globals.css');

/** Compiles `src/styles/globals.css` and resolves with the CSS text. */
async function buildPanelCss() {
    const config = require(path.join(root, 'postcss.config.js'));
    const result = await postcss(config.plugins).process(
        fs.readFileSync(source, 'utf8'),
        { from: source },
    );
    return result.css;
}

module.exports = { buildPanelCss };

if (require.main === module) {
    buildPanelCss().then((css) => {
        const out = process.argv[2];
        if (out) {
            fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
            fs.writeFileSync(out, css);
        } else process.stdout.write(css);
    });
}
