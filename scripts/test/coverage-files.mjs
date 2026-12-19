// Prints the line coverage of each file under `src/` and the live files that the coverage report
// does not count. Runs the same suite as `npm run test:coverage`, but with the lcov reporter.
//
//   node scripts/test/coverage-files.mjs
//
// Exit code 1 when a source file is missing from the report (it would not count in the total).
// The percentages are lcov percentages (executable lines only), so the total here reads a little
// higher than the "all files" line of `npm run test:coverage`, which is the one the limit uses.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'udan-cov-'));
const lcovFile = join(dir, 'lcov.info');

const run = spawnSync(
    process.execPath,
    [
        '--import',
        './scripts/test/register-ts.mjs',
        '--experimental-test-coverage',
        '--test-coverage-include=src/**',
        '--test-reporter=lcov',
        `--test-reporter-destination=${lcovFile}`,
        '--test',
        'tests/**/*.test.ts',
    ],
    { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] },
);

/** Source files that hold code: everything under src/ except styles, declaration files and images. */
function codeFiles(folder) {
    const out = [];
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) out.push(...codeFiles(path));
        else if (
            /\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry.name) &&
            !/\.d\.ts$/.test(entry.name)
        ) {
            out.push(relative(root, path));
        }
    }
    return out;
}

const counted = new Map();
let current = null;
for (const line of readFileSync(lcovFile, 'utf8').split('\n')) {
    if (line.startsWith('SF:')) {
        current = relative(root, line.slice(3));
        counted.set(current, { found: 0, hit: 0 });
    } else if (line.startsWith('LF:'))
        counted.get(current).found = Number(line.slice(3));
    else if (line.startsWith('LH:'))
        counted.get(current).hit = Number(line.slice(3));
}
rmSync(dir, { recursive: true, force: true });

let found = 0;
let hit = 0;
for (const [file, c] of [...counted].sort()) {
    if (!file.startsWith('src')) continue;
    found += c.found;
    hit += c.hit;
    const pct = c.found === 0 ? 100 : (100 * c.hit) / c.found;
    console.log(
        `${pct.toFixed(2).padStart(7)}  ${String(c.hit).padStart(5)}/${String(c.found).padEnd(5)} ${file}`,
    );
}
console.log(
    `\ntotal lines: ${hit}/${found} = ${((100 * hit) / found).toFixed(2)}%`,
);

const missing = codeFiles(join(root, 'src')).filter((f) => !counted.has(f));
if (missing.length > 0) {
    console.log('\nnot in the report:');
    for (const f of missing) console.log(`  ${f}`);
}
process.exit(run.status !== 0 || missing.length > 0 ? 1 : 0);
