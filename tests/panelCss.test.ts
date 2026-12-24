// Run: npm test   (node --test). Builds the panel style sheet (src/styles/globals.css through PostCSS:
// Tailwind and the `:host` defaults step, see postcss.config.js) and reads the CSS text. No browser and no
// webpack run: scripts/css/build-panel-css.cjs runs the same PostCSS steps that postcss-loader runs.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { buildPanelCss } = require('../scripts/css/build-panel-css.cjs') as {
    buildPanelCss: () => Promise<string>;
};

const ROOT = path.resolve(import.meta.dirname, '..');
let css = '';

before(async () => {
    css = await buildPanelCss();
});

/** The class names that a style sheet writes in a selector (an escaped character is unescaped). */
function classNames(text: string): Set<string> {
    const names = new Set<string>();
    for (const [, name] of text.matchAll(/\.((?:\\.|[\w-])+)/g)) {
        names.add((name ?? '').replace(/\\(.)/g, '$1'));
    }
    return names;
}

function filesOf(dir: string, pattern: RegExp): string[] {
    return fs
        .readdirSync(path.join(ROOT, dir), { recursive: true })
        .map(String)
        .filter((file) => pattern.test(file))
        .map((file) => path.join(ROOT, dir, file));
}

test('each @property --tw-* with an initial-value has the same default on :host', () => {
    const properties = [
        ...css.matchAll(
            /@property\s+(--tw-[\w-]+)\s*\{[^}]*?initial-value:\s*([^;}]+?)\s*;?\s*\}/g,
        ),
    ];
    // A Tailwind update may add or drop a variable, but never all of them: an empty list is a broken read.
    assert.ok(properties.length > 5, 'the build has @property --tw-* rules');

    const hostBodies = [...css.matchAll(/:host\s*\{([^}]*)\}/g)].map(
        (match) => match[1] ?? '',
    );
    for (const [, name, value] of properties) {
        const declaration = new RegExp(
            `${name}:\\s*${(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*;`,
        );
        assert.ok(
            hostBodies.some((body) => declaration.test(body)),
            `:host sets ${name}: ${value}`,
        );
    }
});

test('@property stays in the output next to the :host defaults', () => {
    assert.match(css, /@property --tw-shadow \{/);
    assert.match(
        css,
        /@property --tw-ring-offset-color \{[^}]*initial-value: #fff/,
    );
});

test('the :host defaults do not depend on Tailwind @layer properties', () => {
    const properties = css.indexOf('@layer properties {');
    const hostDefault = css.search(/:host\s*\{[^}]*--tw-shadow: 0 0 #0000/);
    assert.ok(hostDefault >= 0, ':host has the --tw-shadow default');
    // Tailwind's block sits behind @supports; the :host rule is a separate rule outside it.
    if (properties >= 0) {
        const supports = css.indexOf('@supports', properties);
        const close = css.indexOf('\n}\n', supports);
        assert.ok(
            hostDefault < properties || hostDefault > close,
            ':host default is outside the @supports block',
        );
    }
});

test('the marker rules of the sheet exist', () => {
    // Layer order of Tailwind: unlayered rules win over layered ones.
    assert.match(css, /@layer theme, base, components, utilities;/);
    // Design tokens on :root and :host (the Shadow DOM host) and the dark theme.
    assert.match(css, /:root,\s*:host\s*\{[^}]*--font-size: 16px;/);
    assert.match(css, /\.dark\s*\{[^}]*--background: 240 10% 10%;/);
    assert.match(css, /html\s*\{\s*font-size: var\(--font-size\);/);
    // Preflight (base layer) and a utility that a live component uses.
    assert.match(css, /@layer base \{[\s\S]*?box-sizing: border-box;/);
    assert.match(css, /\.flex\s*\{\s*display: flex;/);
    // The hand-written block (src/styles/future-control.css) is in the output.
    assert.match(css, /\.uda-future-control\s*\{[^}]*position: relative;/);
    assert.match(css, /\.uda-future-control__hint--end\s*\{/);
});

test('the hand-written rules come after the layers and outside any @layer', () => {
    const layersEnd = css.lastIndexOf('@layer utilities {');
    const handWritten = css.indexOf('.uda-future-control {');
    assert.ok(handWritten > layersEnd, 'hand-written rules come last');
    // Top-level rule: the text between `html {` and the rule holds no open @layer.
    const before = css.slice(0, handWritten);
    const opened = (before.match(/\{/g) ?? []).length;
    const closed = (before.match(/\}/g) ?? []).length;
    assert.equal(opened, closed, 'the rule is not inside a block');
});

test('a class that had no rule in the old sheet has a rule now', () => {
    // These live classes had no rule before the build ran from the components (error colours, disabled).
    for (const rule of [
        /\.bg-red-50\s*\{/,
        /\.text-red-700\s*\{/,
        /\.border-red-300\s*\{/,
        /\.disabled\\:opacity-50:disabled\s*\{/,
        /\.p-2\\\.5\s*\{/,
    ]) {
        assert.match(css, rule);
    }
});

test('the font class of the large buttons (Button.tsx) sets the family, not the weight', () => {
    assert.match(
        css,
        /\.font-\\\[family-name[^{]*Raleway[^{]*\{\s*font-family: 'Raleway',\s*sans-serif;/,
    );
});

test('no class that only parked/ uses is in the output', () => {
    const live = fs
        .readdirSync(path.join(ROOT, 'src'), { recursive: true })
        .map(String)
        .filter((file) => /\.(tsx?|css)$/.test(file))
        .map((file) => fs.readFileSync(path.join(ROOT, 'src', file), 'utf8'))
        .join('\n');
    // Tailwind reads any word of a live file as a candidate, also a CSS property name in a style object
    // (`transition: '...'`), so a word counts whole and split at its colons.
    const liveWords = new Set<string>();
    for (const word of live.split(/[\s'"`<>{}(),;=]+/)) {
        liveWords.add(word);
        for (const piece of word.split(':')) liveWords.add(piece);
    }

    const parkedClasses = new Set<string>();
    for (const file of filesOf('parked', /\.(tsx|jsx)$/)) {
        const text = fs.readFileSync(file, 'utf8');
        // Group 1 is the quote, group 2 the text of the string.
        for (const [, , body] of text.matchAll(
            /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
        )) {
            for (const word of (body ?? '').split(/\s+/)) {
                if (/^[a-z!][\w:/.[\]#%!-]*$/.test(word)) {
                    parkedClasses.add(word);
                }
            }
        }
    }
    const parkedOnly = [...parkedClasses].filter(
        (word) => !liveWords.has(word),
    );
    // The check must have something to check: parked/ holds many classes that no live file writes.
    assert.ok(parkedOnly.length > 20, 'parked/ has classes that src/ lacks');

    const built = classNames(css);
    const leaked = parkedOnly.filter((word) => built.has(word));
    assert.deepEqual(leaked, []);
});
