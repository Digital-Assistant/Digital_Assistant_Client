# Baseline images of the screenshot tests

This folder holds the reference images (`<name>.png`, one per screen, 14 in all) that `npm run test:screenshots`
compares with. The `screenshots` job of CI runs the same command on `ubuntu-24.04`; it fails when an image
differs (0 differing pixels allowed) or when its baseline is missing. No compare run creates a baseline.

Only images made on the CI runner belong here. Fonts of another machine give other pixels, so an image
made on a laptop is not a baseline. The 14 names: `login`, `error-sign-in`, `recordings-list`,
`recordings-empty`, `error-search`, `recording-detail`, `step-edit`, `dialog-delete`, `dialog-share`,
`report-issue-coming-soon`, `recording-in-progress`, `recording-naming`, `recording-saving`, `error-save`.

To create the baselines (the folder has only this file) or to approve a change on purpose:

1. Open the CI run of your PR. The job `screenshots` is red when an image is new, changed or missing.
2. When the compare step has failed, the job runs the specs again in update mode and uploads the complete
   set of 14 actual images as the artifact `screenshots-actual` (the diffs of a changed image are in
   `screenshots-diff`). Download and unzip `screenshots-actual`.
3. Look at every image you take: it becomes the reference. A half-loaded or wrong state is a defect, not a baseline.
4. Copy the accepted images into this folder under their names (all 14 the first time).
5. Commit them in the same PR and say in the PR description which screens changed on purpose.
6. The next CI run must pass.

`npm run test:screenshots:update` writes images locally (into this folder, or into `SCREENSHOT_DIR`). It needs
the built zip in `out/`, see the README. Do not commit those images: they do not come from the CI runner.
