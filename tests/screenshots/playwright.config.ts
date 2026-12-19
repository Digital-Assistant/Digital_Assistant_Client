// Playwright config of the screenshot specs of the panel (tests/screenshots/*.spec.ts).
//
//   npm run test:screenshots          compare each screen with its baseline image
//   npm run test:screenshots:update   write the images (see below; the baselines come from CI only)
//
// Baselines live in tests/screenshots/baseline/ (one folder, no per-platform suffix) and are made on
// the CI runner (ubuntu-24.04): fonts of another machine give other pixels. A compare run never
// creates a missing baseline: `updateSnapshots: "none"` makes a missing or a different image fail
// (and Playwright writes no actual image for a missing baseline). So when the compare step fails,
// CI runs the specs once more with `--update-snapshots=all` and SCREENSHOT_DIR=out/screenshots-actual:
// that writes the complete set of actual images into a folder of its own, which the job uploads.
// Diffs of changed images go to out/screenshots/ (git-ignored; CI uploads them too).
import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';
import { LOCALE, TIMEZONE, VIEWPORT } from './helpers/settings';

/** Where the images are read from (compare) or written to (update). Default: the tracked baseline folder. */
const imageDir = process.env.SCREENSHOT_DIR
    ? resolve(process.env.SCREENSHOT_DIR)
    : resolve(__dirname, 'baseline');

export default defineConfig({
    testDir: '.',
    testMatch: '**/*.spec.ts',
    // The update run (SCREENSHOT_DIR set) has its own output folder: Playwright empties it at the start,
    // and the diffs of the compare run must survive.
    outputDir: process.env.SCREENSHOT_DIR
        ? '../../out/screenshots-update'
        : '../../out/screenshots',
    snapshotPathTemplate: `${imageDir}/{arg}{ext}`,
    updateSnapshots: 'none',
    retries: 0,
    workers: 1,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    timeout: 120_000,
    reporter: [['list']],
    expect: {
        timeout: 20_000,
        toHaveScreenshot: {
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
            maxDiffPixels: 0,
        },
    },
    projects: [
        {
            name: 'chromium',
            use: {
                browserName: 'chromium',
                viewport: { ...VIEWPORT },
                deviceScaleFactor: 1,
                locale: LOCALE,
                timezoneId: TIMEZONE,
                reducedMotion: 'reduce',
                colorScheme: 'light',
            },
        },
    ],
});
