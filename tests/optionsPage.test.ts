// Run: npm test   (node --test). Reads public/options.html: `src/Options.ts` writes into `#effective` and
// `#status` after the page is shown, so both are live regions that a screen reader announces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const html = fs.readFileSync(
    path.resolve(import.meta.dirname, '../public/options.html'),
    'utf8',
);

test('the texts that the options script changes are polite live regions', () => {
    const { document } = new JSDOM(html).window;
    for (const id of ['effective', 'status']) {
        assert.equal(
            document.getElementById(id)?.getAttribute('aria-live'),
            'polite',
            `#${id}`,
        );
    }
});
