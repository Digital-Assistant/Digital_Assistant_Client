// Makes the coverage report count every file of `src/`.
//
// `node --experimental-test-coverage` reports only the files that a test loads, so a file that no
// test imports (an entry script, the options page, a dormant component) would be missing from the
// total, and the total would read higher than the truth. This test loads each file of `src/` once,
// in a jsdom window with the chrome mock and the SDK mocked at its boundary (the same set-up as
// `tests/ui/`), so each file is in the report. A file that needs a browser page or the extension
// runtime can throw while it loads: that is allowed here, the lines that did not run stay at 0%.
//
// The test finds the files by walking `src/`, so a new file is counted without a change here.
import { readdirSync } from 'node:fs';
import { register } from 'node:module';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    installJsdomEnv,
    registerUiLoaders,
    silenceConsoleLog,
} from './helpers/jsdomEnv.ts';
registerUiLoaders();
register('./ui/cssLoader.mjs', import.meta.url);
const env = installJsdomEnv();
silenceConsoleLog();
console.warn = () => {};
console.error = () => {};

import { after, test } from 'node:test';
import assert from 'node:assert/strict';

const srcDir = fileURLToPath(new URL('../src', import.meta.url));

/** Each file of `src/` that holds code or a style sheet; declaration files hold no line to run. */
function sourceFiles(folder: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) files.push(...sourceFiles(path));
        else if (
            /\.(?:[cm]?jsx?|tsx?|css)$/.test(entry.name) &&
            !entry.name.endsWith('.d.ts')
        ) {
            files.push(path);
        }
    }
    return files.sort();
}

after(() => {
    env.teardown();
});

test('the test finds the entry points and the panel files in src/', () => {
    const names = sourceFiles(srcDir).map((file) => relative(srcDir, file));
    for (const expected of [
        'Background.ts',
        'Options.ts',
        'InjectSDK.ts',
        'main.tsx',
    ]) {
        assert.ok(names.includes(expected), `${expected} is in the list`);
    }
});

test('each file of src/ is loaded once so that the coverage report counts it', async () => {
    const loaded: string[] = [];
    const refused: string[] = [];
    const notCounted: string[] = [];
    for (const file of sourceFiles(srcDir)) {
        try {
            await import(pathToFileURL(file).href);
            loaded.push(file);
        } catch (error) {
            // The file needs a real page or the extension runtime; its unrun lines stay uncovered.
            refused.push(file);
            // A file that Node cannot find or parse is never compiled, so the report would miss it.
            const name = (error as Error)?.name;
            const code = (error as { code?: string })?.code;
            if (name === 'SyntaxError' || code === 'ERR_MODULE_NOT_FOUND') {
                notCounted.push(`${relative(srcDir, file)}: ${String(error)}`);
            }
        }
    }
    assert.deepEqual(
        notCounted,
        [],
        'each file of src/ must be found and parsed, or the coverage report does not count it',
    );
    // Let the timers that a loaded file started finish before the window closes.
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    assert.equal(
        loaded.length + refused.length,
        sourceFiles(srcDir).length,
        'every file was tried',
    );
    assert.ok(loaded.length > 0, 'at least one file loads');
});
