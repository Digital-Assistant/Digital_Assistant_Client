// Run: npm test   (node --test). Covers scripts/ci/check-sdk-pin.sh (SDK pin guard, TEST and PROD tiers).
// Fixtures are written to a temp directory at run time; the script reads package.json and
// package-lock.json only, never node_modules, so these tests do not depend on the installed SDK.
// `npm` is a stub on PATH: no network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SDK = '@udan/digital-assistant-sdk';
const REGISTRY_URL = (v: string) =>
    `https://registry.npmjs.org/${SDK}/-/digital-assistant-sdk-${v}.tgz`;
const INTEGRITY =
    'sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';
const ATTESTATIONS =
    '{"url":"https://registry.npmjs.org/-/npm/v1/attestations/x","provenance":{"predicateType":"slsa"}}';

const repoRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
);
const script = path.join(repoRoot, 'scripts', 'ci', 'check-sdk-pin.sh');

let tmp: string;
let stubDir: string;
let counter = 0;

// A stub `npm`: `audit` exits with STUB_AUDIT_RC; `view` prints STUB_INTEGRITY or STUB_ATTEST.
const STUB_NPM = `#!/bin/sh
case "$1" in
  audit) exit "\${STUB_AUDIT_RC:-0}" ;;
  view)
    case "$*" in
      *dist.integrity*) printf '%s\\n' "\${STUB_INTEGRITY-}" ;;
      *dist.attestations*) printf '%s\\n' "\${STUB_ATTEST-}" ;;
    esac
    exit "\${STUB_VIEW_RC:-0}" ;;
esac
exit 99
`;

before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-pin-'));
    stubDir = path.join(tmp, 'bin');
    fs.mkdirSync(stubDir);
    fs.writeFileSync(path.join(stubDir, 'npm'), STUB_NPM, { mode: 0o755 });
});

after(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
});

interface RootOpts {
    spec?: string | null;
    version?: string | null;
    resolved?: string | null;
}

// Writes a fixture project root; returns its directory.
function makeRoot(o: RootOpts = {}): string {
    const dir = path.join(tmp, `root-${counter++}`);
    fs.mkdirSync(dir);
    const spec = o.spec === undefined ? '1.2.3' : o.spec;
    const version = o.version === undefined ? '1.2.3' : o.version;
    const resolved =
        o.resolved === undefined ? REGISTRY_URL(String(version)) : o.resolved;
    const dependencies: Record<string, string> = {};
    if (spec !== null) dependencies[SDK] = spec;
    fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'fixture', version: '0.0.0', dependencies }),
    );
    const entry: Record<string, string> = {};
    if (version !== null) entry.version = version;
    if (resolved !== null) entry.resolved = resolved;
    entry.integrity = INTEGRITY;
    fs.writeFileSync(
        path.join(dir, 'package-lock.json'),
        JSON.stringify({
            name: 'fixture',
            lockfileVersion: 3,
            packages: { '': {}, [`node_modules/${SDK}`]: entry },
        }),
    );
    return dir;
}

// Writes a build-info.json with the sdk block of package-extension.sh.
function makeBuildInfo(sdk: Record<string, string | undefined> = {}): string {
    const file = path.join(tmp, `build-info-${counter++}.json`);
    const version = sdk.version ?? '1.2.3';
    fs.writeFileSync(
        file,
        JSON.stringify({
            version: '1.2.3.4',
            sdk: {
                name: SDK,
                version,
                integrity: INTEGRITY,
                resolved: REGISTRY_URL(version),
                ...sdk,
            },
        }),
    );
    return file;
}

function run(args: string[], env: Record<string, string> = {}) {
    const childEnv: NodeJS.ProcessEnv = { ...process.env };
    delete childEnv.UDAN_SDK_PATH;
    childEnv.PATH = `${stubDir}${path.delimiter}${process.env.PATH ?? ''}`;
    Object.assign(childEnv, env);
    const r = spawnSync('bash', [script, ...args], {
        env: childEnv,
        encoding: 'utf8',
    });
    return {
        status: r.status,
        out: `${r.stdout}${r.stderr}`,
        stdout: r.stdout,
        stderr: r.stderr,
    };
}

function failLines(out: string): string[] {
    return out.split('\n').filter((l) => l.startsWith('FAIL:'));
}

// A `-dev.` prerelease pin is allowed on `dev` for TEST (SDK ADR 0007) and the PROD tier must refuse it,
// so the expectation follows the real pin: a release passes both tiers, a prerelease passes test only.
test('the real repo pin passes at tier test, and at tier prod unless it is a prerelease', () => {
    const pin = JSON.parse(
        fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ).dependencies[SDK] as string;
    const isPrerelease = pin.includes('-');
    for (const tier of ['test', 'prod']) {
        const r = run(['--tier', tier, '--root', repoRoot]);
        if (tier === 'prod' && isPrerelease) {
            assert.equal(r.status, 1, r.out);
            assert.match(
                r.stdout,
                /^FAIL: tier prod refuses a prerelease SDK version/m,
            );
        } else {
            assert.equal(r.status, 0, r.out);
            assert.match(
                r.stdout,
                new RegExp(`^PASS: ${SDK}@\\S+ \\(${tier}\\)$`, 'm'),
            );
        }
    }
});

test('the default --root is the repo root', () => {
    const r = run(['--tier', 'test']);
    assert.equal(r.status, 0, r.out);
});

test('a fixture with an exact pin passes and prints PASS', () => {
    const r = run(['--tier', 'prod', '--root', makeRoot()]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), `PASS: ${SDK}@1.2.3 (prod)`);
});

test('case 1: a spec that is not an exact version fails', () => {
    const specs = [
        '^1.2.3',
        '~1.2.3',
        '>=1.2.3',
        '1.2.x',
        '1.2',
        '1.0.0 - 2.0.0',
        '*',
        'latest',
        'next',
        'v1.2.3',
        'file:../sdk',
        'link:../sdk',
        'git+https://example.invalid/sdk.git',
        'git://example.invalid/sdk.git',
        'github:example/sdk',
        'example/sdk',
        'https://example.invalid/sdk.tgz',
        'http://example.invalid/sdk.tgz',
        '../sdk',
        '/abs/sdk.tgz',
        'npm:other-package@1.2.3',
        '1.2.3+build',
    ];
    for (const spec of specs) {
        const r = run([
            '--tier',
            'test',
            '--root',
            makeRoot({ spec, version: '1.2.3' }),
        ]);
        assert.equal(r.status, 1, `${spec}: ${r.out}`);
        assert.ok(
            failLines(r.out).some((l) =>
                l.includes('is not an exact MAJOR.MINOR.PATCH version'),
            ),
            `${spec}: ${r.out}`,
        );
    }
});

test('case 1: a missing dependency fails', () => {
    const r = run(['--tier', 'test', '--root', makeRoot({ spec: null })]);
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) => l.includes('has no dependency')),
        r.out,
    );
});

test('case 1: a spec URL with a credential is not echoed', () => {
    const r = run([
        '--tier',
        'test',
        '--root',
        makeRoot({ spec: 'https://user:s3cretT0ken@example.invalid/sdk.tgz' }),
    ]);
    assert.equal(r.status, 1, r.out);
    assert.ok(!r.out.includes('s3cretT0ken'), r.out);
    assert.ok(!r.out.includes('example.invalid'), r.out);
});

test('case 2: a lock version that differs from the spec fails', () => {
    const r = run([
        '--tier',
        'test',
        '--root',
        makeRoot({ spec: '1.2.3', version: '1.2.4' }),
    ]);
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) =>
            l.includes('differs from the package.json spec'),
        ),
        r.out,
    );
});

test('case 2: a missing lock entry fails', () => {
    const r = run([
        '--tier',
        'test',
        '--root',
        makeRoot({ version: null, resolved: null }),
    ]);
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) =>
            l.includes('package-lock.json has no entry'),
        ),
        r.out,
    );
});

test('a missing package-lock.json or invalid JSON fails', () => {
    const noLock = makeRoot();
    fs.rmSync(path.join(noLock, 'package-lock.json'));
    const r1 = run(['--tier', 'test', '--root', noLock]);
    assert.equal(r1.status, 1, r1.out);
    assert.ok(
        failLines(r1.out).some((l) =>
            l.includes('package-lock.json not found'),
        ),
        r1.out,
    );

    const badJson = makeRoot();
    fs.writeFileSync(path.join(badJson, 'package.json'), '{not json');
    const r2 = run(['--tier', 'test', '--root', badJson]);
    assert.equal(r2.status, 1, r2.out);
    assert.ok(
        failLines(r2.out).some((l) =>
            l.includes('package.json is not valid JSON'),
        ),
        r2.out,
    );
});

test('case 3: a resolved URL outside registry.npmjs.org fails', () => {
    const resolveds = [
        'https://example.invalid/sdk/-/digital-assistant-sdk-1.2.3.tgz',
        `https://registry.npmjs.org.example.invalid/${SDK}/-/digital-assistant-sdk-1.2.3.tgz`,
        `http://registry.npmjs.org/${SDK}/-/digital-assistant-sdk-1.2.3.tgz`,
        'https://registry.npmjs.org/other-package/-/other-package-1.2.3.tgz',
        'file:../sdk',
        'git+ssh://git@example.invalid/sdk.git#abc123',
    ];
    for (const resolved of resolveds) {
        const r = run(['--tier', 'test', '--root', makeRoot({ resolved })]);
        assert.equal(r.status, 1, `${resolved}: ${r.out}`);
        assert.ok(
            failLines(r.out).some((l) =>
                l.includes('resolved URL does not start with'),
            ),
            `${resolved}: ${r.out}`,
        );
        assert.ok(
            !r.out.includes('example.invalid'),
            `${resolved}: the bad URL is echoed: ${r.out}`,
        );
    }
});

test('case 3: a lock entry without resolved fails', () => {
    const r = run(['--tier', 'test', '--root', makeRoot({ resolved: null })]);
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) => l.includes('has no resolved URL')),
        r.out,
    );
});

test('case 4: UDAN_SDK_PATH set fails; empty passes', () => {
    const root = makeRoot();
    const r = run(['--tier', 'test', '--root', root], {
        UDAN_SDK_PATH: '/some/checkout/udan-sdk',
    });
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) => l.includes('UDAN_SDK_PATH is set')),
        r.out,
    );
    assert.ok(!r.out.includes('/some/checkout'), 'the path is not echoed');

    const rProd = run(['--tier', 'prod', '--root', root], {
        UDAN_SDK_PATH: '/some/checkout/udan-sdk',
    });
    assert.equal(rProd.status, 1, rProd.out);

    const rEmpty = run(['--tier', 'test', '--root', root], {
        UDAN_SDK_PATH: '',
    });
    assert.equal(rEmpty.status, 0, rEmpty.out);
});

test('case 5: a -dev. prerelease passes at tier test and fails at tier prod', () => {
    const root = makeRoot({
        spec: '0.16.0-dev.42.abc1234',
        version: '0.16.0-dev.42.abc1234',
    });
    const rTest = run(['--tier', 'test', '--root', root]);
    assert.equal(rTest.status, 0, rTest.out);
    assert.equal(
        rTest.stdout.trim(),
        `PASS: ${SDK}@0.16.0-dev.42.abc1234 (test)`,
    );

    const rProd = run(['--tier', 'prod', '--root', root]);
    assert.equal(rProd.status, 1, rProd.out);
    assert.ok(
        failLines(rProd.out).some((l) =>
            l.includes('tier prod refuses a prerelease'),
        ),
        rProd.out,
    );
});

test('every problem is printed before the exit', () => {
    const root = makeRoot({
        spec: '^1.2.3',
        version: '1.2.4-dev.1',
        resolved: 'https://example.invalid/x.tgz',
    });
    const r = run(['--tier', 'prod', '--root', root], { UDAN_SDK_PATH: '/x' });
    assert.equal(r.status, 1, r.out);
    assert.ok(failLines(r.out).length >= 5, r.out);
});

test('--build-info: passes, reads the build and ignores package.json', () => {
    const root = makeRoot({ spec: '^9.9.9' }); // would fail in package.json mode
    const bi = makeBuildInfo();
    const r = run(['--tier', 'prod', '--build-info', bi, '--root', root]);
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), `PASS: ${SDK}@1.2.3 (prod)`);

    const rNoRoot = run(['--tier', 'test', '--build-info', bi]);
    assert.equal(rNoRoot.status, 0, rNoRoot.out);
});

test('--build-info: a prerelease passes at tier test and fails at tier prod', () => {
    const bi = makeBuildInfo({
        version: '0.16.0-dev.42.abc1234',
        resolved: REGISTRY_URL('0.16.0-dev.42.abc1234'),
    });
    const rTest = run(['--tier', 'test', '--build-info', bi]);
    assert.equal(rTest.status, 0, rTest.out);
    const rProd = run(['--tier', 'prod', '--build-info', bi]);
    assert.equal(rProd.status, 1, rProd.out);
    assert.ok(
        failLines(rProd.out).some((l) =>
            l.includes('tier prod refuses a prerelease'),
        ),
        rProd.out,
    );
});

test('--build-info: a bad resolved URL, a non-exact version, a missing file and bad JSON fail', () => {
    const r1 = run([
        '--tier',
        'test',
        '--build-info',
        makeBuildInfo({ resolved: 'https://example.invalid/x.tgz' }),
    ]);
    assert.equal(r1.status, 1, r1.out);
    assert.ok(
        failLines(r1.out).some((l) =>
            l.includes('resolved URL does not start with'),
        ),
        r1.out,
    );

    const r2 = run([
        '--tier',
        'test',
        '--build-info',
        makeBuildInfo({ version: '^1.2.3' }),
    ]);
    assert.equal(r2.status, 1, r2.out);

    const r3 = run([
        '--tier',
        'prod',
        '--build-info',
        path.join(tmp, 'missing.json'),
    ]);
    assert.equal(r3.status, 1, r3.out);
    assert.ok(
        failLines(r3.out).some((l) => l.includes('not found')),
        r3.out,
    );

    const bad = path.join(tmp, 'bad-build-info.json');
    fs.writeFileSync(bad, 'nope');
    const r4 = run(['--tier', 'prod', '--build-info', bad]);
    assert.equal(r4.status, 1, r4.out);

    const noSdk = path.join(tmp, 'no-sdk-build-info.json');
    fs.writeFileSync(noSdk, JSON.stringify({ version: '1.2.3.4' }));
    const r5 = run(['--tier', 'prod', '--build-info', noSdk]);
    assert.equal(r5.status, 1, r5.out);
});

test('--verify-signatures (package.json mode): npm audit signatures exit 1 fails, exit 0 passes', () => {
    const root = makeRoot();
    const bad = run(['--tier', 'prod', '--verify-signatures', '--root', root], {
        STUB_AUDIT_RC: '1',
    });
    assert.equal(bad.status, 1, bad.out);
    assert.ok(
        failLines(bad.out).some((l) =>
            l.includes('npm audit signatures failed'),
        ),
        bad.out,
    );

    const ok = run(['--tier', 'prod', '--verify-signatures', '--root', root], {
        STUB_AUDIT_RC: '0',
    });
    assert.equal(ok.status, 0, ok.out);
    assert.equal(ok.stdout.trim(), `PASS: ${SDK}@1.2.3 (prod)`);
});

test('--verify-signatures (--build-info mode): integrity match and attestations pass', () => {
    const bi = makeBuildInfo();
    const r = run(
        ['--tier', 'prod', '--build-info', bi, '--verify-signatures'],
        {
            STUB_INTEGRITY: INTEGRITY,
            STUB_ATTEST: ATTESTATIONS,
        },
    );
    assert.equal(r.status, 0, r.out);
    assert.equal(r.stdout.trim(), `PASS: ${SDK}@1.2.3 (prod)`);
});

test('--verify-signatures (--build-info mode): an integrity mismatch fails', () => {
    const bi = makeBuildInfo();
    const r = run(
        ['--tier', 'prod', '--build-info', bi, '--verify-signatures'],
        {
            STUB_INTEGRITY: 'sha512-BBBB',
            STUB_ATTEST: ATTESTATIONS,
        },
    );
    assert.equal(r.status, 1, r.out);
    assert.ok(
        failLines(r.out).some((l) =>
            l.includes('differs from the registry integrity'),
        ),
        r.out,
    );
});

test('--verify-signatures (--build-info mode): no attestations fails', () => {
    const bi = makeBuildInfo();
    for (const attest of ['', 'null', '{}']) {
        const r = run(
            ['--tier', 'prod', '--build-info', bi, '--verify-signatures'],
            {
                STUB_INTEGRITY: INTEGRITY,
                STUB_ATTEST: attest,
            },
        );
        assert.equal(r.status, 1, `${attest}: ${r.out}`);
        assert.ok(
            failLines(r.out).some((l) =>
                l.includes('no npm provenance attestations'),
            ),
            `${attest}: ${r.out}`,
        );
    }
});

test('--verify-signatures (--build-info mode): npm view failing, or no sdk.integrity, fails', () => {
    const bi = makeBuildInfo();
    const r1 = run(
        ['--tier', 'prod', '--build-info', bi, '--verify-signatures'],
        {
            STUB_INTEGRITY: INTEGRITY,
            STUB_ATTEST: ATTESTATIONS,
            STUB_VIEW_RC: '1',
        },
    );
    assert.equal(r1.status, 1, r1.out);

    const noIntegrity = makeBuildInfo({ integrity: '' });
    const r2 = run(
        ['--tier', 'prod', '--build-info', noIntegrity, '--verify-signatures'],
        {
            STUB_INTEGRITY: INTEGRITY,
            STUB_ATTEST: ATTESTATIONS,
        },
    );
    assert.equal(r2.status, 1, r2.out);
    assert.ok(
        failLines(r2.out).some((l) => l.includes('no sdk.integrity')),
        r2.out,
    );
});

test('without --verify-signatures npm is not called', () => {
    // The stub would fail every call; the pin check must still pass.
    const r = run(['--tier', 'prod', '--root', makeRoot()], {
        STUB_AUDIT_RC: '1',
        STUB_VIEW_RC: '1',
    });
    assert.equal(r.status, 0, r.out);
});

test('wrong usage exits 2', () => {
    const root = makeRoot();
    const cases: string[][] = [
        [],
        ['--root', root],
        ['--tier'],
        ['--tier', 'staging', '--root', root],
        ['--tier', 'test', '--bogus'],
        ['--tier', 'test', '--root'],
        ['--tier', 'test', '--build-info'],
        ['--tier', 'test', '--root', path.join(tmp, 'no-such-dir')],
    ];
    for (const args of cases) {
        const r = run(args);
        assert.equal(r.status, 2, `${args.join(' ')}: ${r.out}`);
        assert.match(r.stderr, /usage:/, args.join(' '));
    }
});

test('output holds no URL other than the npm registry URL', () => {
    const outputs = [
        run(['--tier', 'prod', '--root', makeRoot()]).out,
        run([
            '--tier',
            'prod',
            '--root',
            makeRoot({ resolved: 'https://example.invalid/x.tgz' }),
        ]).out,
    ];
    for (const out of outputs) {
        for (const url of out.match(/[a-z]+:\/\/[^\s'"]+/g) ?? []) {
            assert.ok(
                url.startsWith('https://registry.npmjs.org/'),
                `unexpected URL in output: ${url}`,
            );
        }
    }
});
