/**
 * Local SDK alias for webpack (development only).
 *
 * UDAN_SDK_PATH=<path to a udan-sdk checkout> makes a development build (or `npm start`)
 * resolve `@udan/digital-assistant-sdk` from that checkout's built output (dist/), so an
 * SDK change can be tried without touching package.json or package-lock.json.
 * Shared libraries (React and every package both repos depend on) resolve to the Client's
 * own node_modules, so there is one copy of each in the bundle.
 *
 * Refused (throws) in a production or qa build and whenever CI is set. Unset: no effect.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const SDK_NAME = '@udan/digital-assistant-sdk';

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sdkAlias({ build, env = process.env, clientRoot } = {}) {
    const sdkPathInput = env.UDAN_SDK_PATH;
    if (!sdkPathInput) return {};

    if (env.CI) {
        throw new Error(
            'UDAN_SDK_PATH is for local development only and must be unset in CI.',
        );
    }
    if (build === 'production' || build === 'qa') {
        throw new Error(
            `UDAN_SDK_PATH is not allowed for a production or qa build (build=${build}). Unset it: shipped builds take the SDK from npm.`,
        );
    }

    const sdkDir = path.resolve(process.cwd(), sdkPathInput);
    const sdkPkgFile = path.join(sdkDir, 'package.json');
    if (!fs.existsSync(sdkPkgFile)) {
        throw new Error(
            `UDAN_SDK_PATH: ${sdkPkgFile} not found. Point it at the root of a udan-sdk checkout.`,
        );
    }
    const sdkPkg = readJson(sdkPkgFile);
    if (sdkPkg.name !== SDK_NAME) {
        throw new Error(
            `UDAN_SDK_PATH: ${sdkPkgFile} is the package "${sdkPkg.name}", expected "${SDK_NAME}".`,
        );
    }
    const entry = sdkPkg.module || sdkPkg.main;
    const entryFile = entry
        ? path.resolve(sdkDir, entry)
        : path.join(sdkDir, 'dist');
    if (!entry || !fs.existsSync(entryFile)) {
        throw new Error(
            `UDAN_SDK_PATH: SDK entry file ${entryFile} not found. Build the SDK first (npm start or npm run build in the SDK checkout).`,
        );
    }

    const root = clientRoot || process.cwd();
    const clientPkg = readJson(path.join(root, 'package.json'));
    const clientDeps = clientPkg.dependencies || {};
    const sdkDeps = Object.assign(
        {},
        sdkPkg.peerDependencies,
        sdkPkg.dependencies,
    );

    const shared = new Set(
        Object.keys(clientDeps).filter((name) => name in sdkDeps),
    );
    for (const name of ['react', 'react-dom']) {
        if (name in clientDeps) shared.add(name);
    }

    const alias = { [`${SDK_NAME}$`]: sdkDir };
    let deduplicated = 0;
    for (const name of shared) {
        if (name === SDK_NAME) continue;
        try {
            alias[name] = path.dirname(
                require.resolve(`${name}/package.json`, { paths: [root] }),
            );
            deduplicated++;
        } catch (e) {
            // not resolvable from the Client (or no package.json export): skip
        }
    }

    console.warn(
        `[sdk-alias] ${SDK_NAME} -> ${sdkDir} (local development; ${deduplicated} shared libraries deduplicated to the Client node_modules)`,
    );
    return alias;
}

module.exports = { sdkAlias };
