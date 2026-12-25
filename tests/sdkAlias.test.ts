// Run: npm test   (node --test). Covers scripts/sdk-alias.js (UDAN_SDK_PATH local SDK alias).
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { sdkAlias } = require('../scripts/sdk-alias.js');

const SDK = '@udan/digital-assistant-sdk';
let tmp: string;
let sdkDir: string;
let clientRoot: string;
let originalWarn: typeof console.warn;
let warnings: string[];

function writeJson(file: string, data: unknown) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
}

function fakeSdk(
    dir: string,
    pkg: Record<string, unknown> = {},
    withDist = true,
) {
    writeJson(path.join(dir, 'package.json'), {
        name: SDK,
        version: '0.0.0-test',
        main: './dist/index.cjs.js',
        module: './dist/index.esm.mjs',
        exports: {
            './browser-env': {
                import: { default: './dist/browser-env.esm.mjs' },
            },
        },
        dependencies: { 'shared-lib': '^1.0.0', 'sdk-only-lib': '^1.0.0' },
        peerDependencies: { 'peer-lib': '^1.0.0' },
        ...pkg,
    });
    if (withDist) {
        fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
        fs.writeFileSync(
            path.join(dir, 'dist', 'index.esm.mjs'),
            'export {};\n',
        );
        fs.writeFileSync(
            path.join(dir, 'dist', 'browser-env.esm.mjs'),
            'export {};\n',
        );
    }
}

function fakeClient(dir: string) {
    writeJson(path.join(dir, 'package.json'), {
        name: 'fake-client',
        dependencies: {
            react: '18.0.0',
            'react-dom': '18.0.0',
            'shared-lib': '1.0.0',
            'peer-lib': '1.0.0',
            'client-only-lib': '1.0.0',
            'missing-lib': '1.0.0',
        },
    });
    for (const name of [
        'react',
        'react-dom',
        'shared-lib',
        'peer-lib',
        'client-only-lib',
    ]) {
        writeJson(path.join(dir, 'node_modules', name, 'package.json'), {
            name,
            version: '1.0.0',
        });
    }
}

before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-alias-'));
    clientRoot = path.join(tmp, 'client');
    fakeClient(clientRoot);
});

after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
    sdkDir = fs.mkdtempSync(path.join(tmp, 'sdk-'));
    fakeSdk(sdkDir);
    warnings = [];
    originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
        warnings.push(args.join(' '));
    };
});

afterEach(() => {
    console.warn = originalWarn;
});

test('UDAN_SDK_PATH unset or empty returns {}', () => {
    assert.deepEqual(
        sdkAlias({ build: 'development', env: {}, clientRoot }),
        {},
    );
    assert.deepEqual(
        sdkAlias({
            build: 'development',
            env: { UDAN_SDK_PATH: '' },
            clientRoot,
        }),
        {},
    );
    assert.deepEqual(
        sdkAlias({ build: 'production', env: {}, clientRoot }),
        {},
    );
    assert.equal(warnings.length, 0);
});

test('set with a development build returns the SDK alias and dedupes shared libraries', () => {
    const alias = sdkAlias({
        build: 'development',
        env: { UDAN_SDK_PATH: sdkDir },
        clientRoot,
    });
    assert.equal(alias[`${SDK}$`], sdkDir);
    assert.equal(
        alias['shared-lib'],
        path.join(clientRoot, 'node_modules', 'shared-lib'),
    );
    assert.equal(
        alias['peer-lib'],
        path.join(clientRoot, 'node_modules', 'peer-lib'),
    );
    assert.equal(alias.react, path.join(clientRoot, 'node_modules', 'react'));
    assert.equal(
        alias['react-dom'],
        path.join(clientRoot, 'node_modules', 'react-dom'),
    );
    assert.equal('sdk-only-lib' in alias, false);
    assert.equal('client-only-lib' in alias, false);
    assert.equal('missing-lib' in alias, false);
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0].includes(sdkDir));
    assert.ok(warnings[0].includes('4'));
});

test('set with an undefined build (npm start) returns the SDK alias', () => {
    const alias = sdkAlias({
        build: undefined,
        env: { UDAN_SDK_PATH: sdkDir },
        clientRoot,
    });
    assert.equal(alias[`${SDK}$`], sdkDir);
});

test('set with the local build returns the SDK alias', () => {
    const alias = sdkAlias({
        build: 'local',
        env: { UDAN_SDK_PATH: sdkDir },
        clientRoot,
    });
    assert.equal(alias[`${SDK}$`], sdkDir);
});

test('a relative path resolves against the current working directory', () => {
    const rel = path.relative(process.cwd(), sdkDir);
    const alias = sdkAlias({
        build: 'development',
        env: { UDAN_SDK_PATH: rel },
        clientRoot,
    });
    assert.equal(alias[`${SDK}$`], sdkDir);
});

test('set with a production build throws', () => {
    assert.throws(
        () =>
            sdkAlias({
                build: 'production',
                env: { UDAN_SDK_PATH: sdkDir },
                clientRoot,
            }),
        /UDAN_SDK_PATH is not allowed for a production or qa build/,
    );
});

test('set with a qa build throws', () => {
    assert.throws(
        () =>
            sdkAlias({
                build: 'qa',
                env: { UDAN_SDK_PATH: sdkDir },
                clientRoot,
            }),
        /UDAN_SDK_PATH is not allowed for a production or qa build/,
    );
});

test('set with CI throws even for a development build', () => {
    assert.throws(
        () =>
            sdkAlias({
                build: 'development',
                env: { UDAN_SDK_PATH: sdkDir, CI: 'true' },
                clientRoot,
            }),
        /local development only and must be unset in CI/,
    );
    assert.throws(
        () =>
            sdkAlias({
                build: undefined,
                env: { UDAN_SDK_PATH: sdkDir, CI: '1' },
                clientRoot,
            }),
        /local development only and must be unset in CI/,
    );
});

test('CI without UDAN_SDK_PATH is not an error', () => {
    assert.deepEqual(
        sdkAlias({ build: 'production', env: { CI: 'true' }, clientRoot }),
        {},
    );
});

test('a wrong package name throws', () => {
    fakeSdk(sdkDir, { name: 'not-the-sdk' });
    assert.throws(
        () =>
            sdkAlias({
                build: 'development',
                env: { UDAN_SDK_PATH: sdkDir },
                clientRoot,
            }),
        /expected "@udan\/digital-assistant-sdk"/,
    );
});

test('a missing package.json throws', () => {
    const empty = fs.mkdtempSync(path.join(tmp, 'empty-'));
    assert.throws(
        () =>
            sdkAlias({
                build: 'development',
                env: { UDAN_SDK_PATH: empty },
                clientRoot,
            }),
        /package\.json not found/,
    );
});

test('a missing dist entry throws and says to build the SDK', () => {
    const noDist = fs.mkdtempSync(path.join(tmp, 'nodist-'));
    fakeSdk(noDist, {}, false);
    assert.throws(
        () =>
            sdkAlias({
                build: 'development',
                env: { UDAN_SDK_PATH: noDist },
                clientRoot,
            }),
        (err: Error) =>
            err.message.includes('index.esm.mjs') &&
            /npm (start|run build)/.test(err.message),
    );
});

test('the main entry is used when module is absent', () => {
    const mainOnly = fs.mkdtempSync(path.join(tmp, 'main-'));
    fakeSdk(mainOnly, { module: undefined }, false);
    fs.mkdirSync(path.join(mainOnly, 'dist'), { recursive: true });
    fs.writeFileSync(
        path.join(mainOnly, 'dist', 'index.cjs.js'),
        'module.exports = {};\n',
    );
    fs.writeFileSync(
        path.join(mainOnly, 'dist', 'browser-env.esm.mjs'),
        'export {};\n',
    );
    const alias = sdkAlias({
        build: 'development',
        env: { UDAN_SDK_PATH: mainOnly },
        clientRoot,
    });
    assert.equal(alias[`${SDK}$`], mainOnly);
});

test('the browser-env subpath resolves to the built file of the checkout', () => {
    const alias = sdkAlias({
        build: 'development',
        env: { UDAN_SDK_PATH: sdkDir },
        clientRoot,
    });
    assert.equal(
        alias[`${SDK}/browser-env$`],
        path.join(sdkDir, 'dist', 'browser-env.esm.mjs'),
    );
});

test('an SDK checkout without the browser-env entry throws', () => {
    const old = fs.mkdtempSync(path.join(tmp, 'old-'));
    fakeSdk(old, { exports: undefined });
    assert.throws(
        () =>
            sdkAlias({
                build: 'development',
                env: { UDAN_SDK_PATH: old },
                clientRoot,
            }),
        /no built "browser-env" entry/,
    );
});

test('the real Client resolves react from its own node_modules', () => {
    const realRoot = path.resolve(import.meta.dirname, '..');
    const alias = sdkAlias({
        build: 'development',
        env: { UDAN_SDK_PATH: sdkDir },
        clientRoot: realRoot,
    });
    assert.equal(alias.react, path.join(realRoot, 'node_modules', 'react'));
});
