/**
 * Registry of unfinished features. Nothing in it is deleted: each entry is kept on purpose and
 * marked in the code with a tag comment that names its id (see docs/adr/0004-preserve-and-mark-unfinished-features.md).
 *
 * - planned: a control or a part is wanted but not built; a visible control says "Coming soon".
 * - dormant: finished code that nothing renders or calls today; it stays in the tree.
 * - compat: kept for older installs until the end date in the summary.
 *
 * tests/futureFeatures.test.ts checks that every tag in `src` names an id of this registry and
 * that every id of this registry has a tag.
 */
export type FutureStatus = 'planned' | 'dormant' | 'compat';

export const FUTURE_FEATURES = {
    skipStep: {
        status: 'planned',
        summary:
            'Skip to the previous or the next step of a recording during playback.',
    },
    reportIssue: {
        status: 'planned',
        summary:
            'Send a report about a recording; it needs a backend to receive the report.',
    },
    resultTabs: {
        status: 'planned',
        summary:
            'The Trending, Popular and Latest tabs above the list of recordings.',
    },
    translate: {
        status: 'planned',
        summary:
            'Language selection and translated search; off until it is redesigned.',
    },
    inlineTitleEdit: {
        status: 'planned',
        summary: 'Change the name of a recording in place, from the title bar.',
    },
    permissionsPanel: {
        status: 'dormant',
        summary: 'PermissionsPanel component; no screen renders it today.',
    },
    savingProgress: {
        status: 'dormant',
        summary: 'SavingProgress component; no screen renders it today.',
    },
    stepsList: {
        status: 'dormant',
        summary: 'StepsList component; no screen renders it today.',
    },
    labelEditor: {
        status: 'dormant',
        summary: 'LabelEditor component; no screen renders it today.',
    },
    instantStatusSave: {
        status: 'dormant',
        summary:
            'Send a picked status to the Server at once (`saveAtOnce`); no screen reaches it today.',
    },
    legacySession: {
        status: 'compat',
        summary:
            'Chrome identity session of the old sign-in flow; needed until PK15, then it is removed.',
    },
    loginWithBrowser: {
        status: 'compat',
        summary:
            'Chrome identity sign-in adapter of the old flow; needed until PK15, then it is removed.',
    },
} as const satisfies Record<string, { status: FutureStatus; summary: string }>;

export type FutureId = keyof typeof FUTURE_FEATURES;
