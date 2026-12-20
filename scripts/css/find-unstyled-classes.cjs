// Lists the class names of the components that have no rule in the style sheets.
//
//   node scripts/css/find-unstyled-classes.cjs [file.css ...]
//
// Without arguments it builds the panel style sheet (`src/styles/globals.css` through PostCSS and
// Tailwind, see `build-panel-css.cjs`) and reads that output. With arguments it reads those files, for
// example a build that was saved with `node scripts/css/build-panel-css.cjs out/panel.css`.
// It reads the string parts of each
// `className` attribute and each `cn(...)` call in `src/**/*.tsx`. A class that is put together
// from a variable (`text-${color}`) cannot be found this way and is listed apart.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');

const root = path.resolve(__dirname, '..', '..');
const texts =
    process.argv.length > 2
        ? process.argv.slice(2).map((file) => fs.readFileSync(file, 'utf8'))
        : [
              execFileSync(
                  process.execPath,
                  [path.join(__dirname, 'build-panel-css.cjs')],
                  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
              ),
          ];

const styled = new Set();
for (const css of texts) {
    for (const [, name] of css.matchAll(/\.((?:\\.|[\w-])+)/g)) {
        styled.add(name.replace(/\\(.)/g, '$1'));
    }
}

const missing = new Map();
const built = new Map();
const add = (map, name, file) =>
    map.set(name, (map.get(name) ?? new Set()).add(file));

/** Adds the classes of one string part. `open` marks a side that touches a `${...}`. */
function addClasses(text, file, openStart, openEnd) {
    const names = text.split(/\s+/);
    names.forEach((name, i) => {
        if (!name) return;
        const cut =
            (openStart && i === 0) || (openEnd && i === names.length - 1);
        if (cut) add(built, name, file);
        else if (!styled.has(name)) add(missing, name, file);
    });
}

/** Reads each string that ends up as a class; a compared value (`mode === 'on'`) is not a class. */
function readClasses(node, file) {
    if (ts.isStringLiteralLike(node)) {
        addClasses(node.text, file, false, false);
    } else if (ts.isTemplateExpression(node)) {
        addClasses(node.head.text, file, false, true);
        node.templateSpans.forEach((span, i) => {
            readClasses(span.expression, file);
            const last = i === node.templateSpans.length - 1;
            addClasses(span.literal.text, file, true, !last);
        });
    } else if (ts.isConditionalExpression(node)) {
        readClasses(node.whenTrue, file);
        readClasses(node.whenFalse, file);
    } else if (ts.isBinaryExpression(node)) {
        const op = node.operatorToken.kind;
        const K = ts.SyntaxKind;
        if (op === K.AmpersandAmpersandToken) readClasses(node.right, file);
        else if (
            [K.BarBarToken, K.QuestionQuestionToken, K.PlusToken].includes(op)
        ) {
            readClasses(node.left, file);
            readClasses(node.right, file);
        }
    } else if (ts.isCallExpression(node)) {
        node.arguments.forEach((arg) => readClasses(arg, file));
    } else if (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
        if (node.expression) readClasses(node.expression, file);
    }
}

function visit(node, file) {
    if (
        ts.isJsxAttribute(node) &&
        node.name.getText() === 'className' &&
        node.initializer
    ) {
        readClasses(node.initializer, file);
        return;
    }
    if (ts.isCallExpression(node) && node.expression.getText() === 'cn') {
        readClasses(node, file);
        return;
    }
    ts.forEachChild(node, (child) => visit(child, file));
}

const files = fs
    .readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((file) => file.endsWith('.tsx'))
    .sort();
for (const file of files) {
    const text = fs.readFileSync(path.join(root, 'src', file), 'utf8');
    const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
    );
    visit(source, file);
}

const print = (title, map) => {
    console.log(`${title}: ${map.size}`);
    for (const [name, where] of [...map].sort()) {
        console.log(`  ${name}  (${[...where].join(', ')})`);
    }
};
print('Classes without a rule', missing);
print('Parts of classes that are built from a variable', built);
