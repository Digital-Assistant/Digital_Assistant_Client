// Run: npm test   (node --test). Keeps the registry src/features/futureFeatures.ts and the
// `@future <id>` tags in src in step: a tag with an unknown id fails, a registry id without a tag fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FUTURE_FEATURES } from '../src/features/futureFeatures.ts';

const SRC = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'src',
);
const TAG = /@future\s+([A-Za-z][A-Za-z0-9]*)/g;
const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs)$/;

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return sourceFiles(full);
        return SOURCE_FILE.test(entry.name) ? [full] : [];
    });
}

/** Every tag in src: the id and the files that carry it. */
function findTags(): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const file of sourceFiles(SRC)) {
        const text = fs.readFileSync(file, 'utf8');
        for (const match of text.matchAll(TAG)) {
            const files = found.get(match[1]) ?? [];
            files.push(path.relative(SRC, file));
            found.set(match[1], files);
        }
    }
    return found;
}

test('future features: every @future tag in src names an id of the registry', () => {
    const unknown = [...findTags()].filter(([id]) => !(id in FUTURE_FEATURES));
    assert.deepEqual(
        unknown.map(([id, files]) => `${id} (${files.join(', ')})`),
        [],
        'a tag names an id that is not in src/features/futureFeatures.ts',
    );
});

test('future features: every id of the registry is used by a tag in src', () => {
    const tags = findTags();
    const unused = Object.keys(FUTURE_FEATURES).filter((id) => !tags.has(id));
    assert.deepEqual(unused, [], 'a registry id has no @future tag in src');
});

test('future features: every entry has a known status and a summary', () => {
    for (const [id, entry] of Object.entries(FUTURE_FEATURES)) {
        assert.ok(
            ['planned', 'dormant', 'compat'].includes(entry.status),
            `${id}: status`,
        );
        assert.ok(entry.summary.length > 0, `${id}: summary`);
    }
});

test('future features: the instant status save is listed as dormant', () => {
    assert.equal(FUTURE_FEATURES.instantStatusSave.status, 'dormant');
});

test('future features: the compat entries state their end date (PK15)', () => {
    for (const id of ['legacySession', 'loginWithBrowser'] as const) {
        assert.equal(FUTURE_FEATURES[id].status, 'compat');
        assert.match(FUTURE_FEATURES[id].summary, /PK15/);
    }
});
