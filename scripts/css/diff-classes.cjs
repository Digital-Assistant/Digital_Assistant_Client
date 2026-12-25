// Compares the class selectors of two style sheets and lists where the classes that only one of them has
// are used in `src/`.
//
//   node scripts/css/diff-classes.cjs <old> <new>
//
// <old> and <new> are a file path, or `git:<rev>:<path>` for a file at a git revision (for example the
// sheet before a build change: `git:pre-refactoring:src/index.css`). Build the new one with
// `node scripts/css/build-panel-css.cjs <out.css>`.
//
// Output: the classes that <old> has and <new> lacks ("dropped"), with the files of `src/` that write
// the name, or "unused" when no file does; then the classes that only <new> has ("added", names only).
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', '..');

function read(spec) {
    const git = /^git:([^:]+):(.+)$/.exec(spec);
    if (git) {
        return execFileSync('git', ['show', `${git[1]}:${git[2]}`], {
            cwd: root,
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
    }
    return fs.readFileSync(spec, 'utf8');
}

/** The class names in the selectors (the text before each `{`) of a style sheet. */
function classesOf(css) {
    const names = new Set();
    const text = css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        // An attribute selector such as `[class*=' text-']` holds a dot or a space that is not a class.
        .replace(/(?<!\\)\[[^\]]*\]/g, '[]');
    let chunk = '';
    for (const ch of text) {
        if (ch === '{') {
            if (!chunk.trim().startsWith('@')) {
                for (const [, name] of chunk.matchAll(
                    /(?<![\w-])\.((?:\\.|[\w-])+)/g,
                )) {
                    names.add(name.replace(/\\(.)/g, '$1'));
                }
            }
            chunk = '';
        } else if (ch === '}' || ch === ';') {
            chunk = '';
        } else chunk += ch;
    }
    return names;
}

/** Files of `src/` that hold the class name as a whole word of a string. */
function usedIn(name, files) {
    const pattern = new RegExp(
        `(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`,
    );
    return files.filter((file) => pattern.test(file.text)).map((f) => f.name);
}

const [oldSpec, newSpec] = process.argv.slice(2);
if (!oldSpec || !newSpec) {
    console.error('usage: diff-classes.cjs <old> <new>');
    process.exit(2);
}
const before = classesOf(read(oldSpec));
const after = classesOf(read(newSpec));

const files = fs
    .readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((file) => /\.(tsx?|css)$/.test(file))
    .map((file) => ({
        name: file,
        text: fs.readFileSync(path.join(root, 'src', file), 'utf8'),
    }));

const dropped = [...before].filter((name) => !after.has(name)).sort();
const added = [...after].filter((name) => !before.has(name)).sort();

console.log(`Classes in the old sheet only (dropped): ${dropped.length}`);
for (const name of dropped) {
    const where = usedIn(name, files);
    console.log(`  ${name}  (${where.length ? where.join(', ') : 'unused'})`);
}
console.log(`Classes in the new sheet only (added): ${added.length}`);
for (const name of added) console.log(`  ${name}`);
