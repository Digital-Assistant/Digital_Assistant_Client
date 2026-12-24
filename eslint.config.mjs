import { readdirSync } from 'node:fs';
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Start levels (docs/adr/0005-lint-format-and-type-rules.md): the rules that
// guard behaviour are errors, every other rule is a warning. The warning limit
// in `npm run lint` only goes down.

// Turn each rule of a rule map into a warning and keep its options.
function asWarnings(rules) {
    return Object.fromEntries(
        Object.entries(rules).map(([name, entry]) => {
            const level = Array.isArray(entry) ? entry[0] : entry;
            if (level === 'off' || level === 0) return [name, 'off'];
            return [
                name,
                Array.isArray(entry) ? ['warn', ...entry.slice(1)] : 'warn',
            ];
        }),
    );
}

// Rules of eslint-plugin-react-hooks 7 that come from the React Compiler.
// Each one that reports is a warning. None is "off".
const compilerRules = Object.fromEntries(
    Object.keys(reactHooks.rules)
        .filter(
            (name) => name !== 'rules-of-hooks' && name !== 'exhaustive-deps',
        )
        .map((name) => [`react-hooks/${name}`, 'warn']),
);

const buttonTypeSelector =
    "JSXOpeningElement[name.name='button']:not(:has(JSXAttribute[name.name='type']))";

// Tests: `assert.equal(<element>, null)` and `assert.equal(<element>, <element>)` are cheap when they
// pass. When they fail, node diffs the DOM element with its React fiber tree (more than 12 GB) and the
// message is lost. Use `assertAbsent` / `assertSameElement` from tests/helpers/domAssert.ts.
const elementCall =
    '/^(queryBy|queryAllBy|querySelector|getElementById|closest)/';
const elementProperty =
    '/^(activeElement|parentElement|parentNode|firstChild|lastChild|firstElementChild|lastElementChild|nextSibling|previousSibling|nextElementSibling|previousElementSibling)$/';
const domElementAssertSelector = [
    "CallExpression[callee.object.name='assert'][callee.property.name=/^(equal|strictEqual|notEqual|notStrictEqual|deepEqual|deepStrictEqual)$/]",
    ':matches(',
    [0, 1]
        .flatMap((n) => [
            `[arguments.${n}.callee.property.name=${elementCall}]`,
            `[arguments.${n}.property.name=${elementProperty}]`,
        ])
        .join(', '),
    ')',
].join('');

// Import rules of the panel code (docs/adr/0008-panel-module-structure.md). They
// match the import path as written: a relative path or the `@/` alias of tsconfig.
// `import()` is not checked by `no-restricted-imports`.
const fromSrc = '^((\\./)?(\\.\\./)+|@/)';

function restrict(files, ...patterns) {
    return {
        files,
        rules: { 'no-restricted-imports': ['error', { patterns }] },
    };
}

// A feature imports from itself and from these two features.
const sharedFeatures = ['sequence', 'auth'];
// The one exception: the result list of the search opens a recording.
const featureExceptions = { search: ['playback'] };

function featureRules(feature) {
    const allowed = [
        feature,
        ...sharedFeatures,
        ...(featureExceptions[feature] ?? []),
    ].join('|');
    // `../x` from a feature folder is a sibling feature; `futureFeatures.ts` is
    // the registry file beside the folders.
    const notAllowed = `(?!\\.\\./|(?:${allowed})(?:/|$)|futureFeatures$)`;
    return restrict(
        [`src/features/${feature}/**/*.{ts,tsx}`],
        {
            regex: `^\\.\\./${notAllowed}|(?:${fromSrc}|/)features/${notAllowed}`,
            message: `The "${feature}" feature may import only these features: ${allowed.replaceAll('|', ', ')}.`,
        },
        {
            regex: `${fromSrc}app(/|$)`,
            message: 'A feature does not import from src/app.',
        },
    );
}

const features = readdirSync(new URL('./src/features', import.meta.url), {
    withFileTypes: true,
})
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

// src/ui holds building blocks that know nothing about a feature, the app shell,
// the services or the SDK.
const uiMessage =
    'src/ui does not import from src/features, src/app, src/services or the SDK.';
const uiFolders = {
    regex: `${fromSrc}(features|app|services)(/|$)`,
    message: uiMessage,
};
const uiSdk = {
    regex: '^@udan/digital-assistant-sdk(/|$)',
    message: uiMessage,
};

const importRules = [
    ...features.map(featureRules),
    restrict(['src/ui/**/*.{ts,tsx}'], uiFolders, uiSdk),
    // Exception: the ids and labels of the "Coming soon" controls come from the
    // registry src/features/futureFeatures.ts, which is data and imports nothing.
    restrict(
        ['src/ui/FutureControl.tsx'],
        {
            regex: `${fromSrc}(app|services|features(?!/futureFeatures$))(/|$)`,
            message: uiMessage,
        },
        uiSdk,
    ),
];

export default defineConfig([
    {
        ignores: [
            'parked/**',
            'dist/**',
            'build/**',
            'out/**',
            'node_modules/**',
        ],
    },
    {
        files: [
            'src/**/*.{js,jsx,ts,tsx,mjs}',
            'tests/**/*.{js,jsx,ts,tsx,mjs}',
            'scripts/**/*.{js,jsx,ts,tsx,mjs}',
        ],
        extends: [tseslint.configs.base],
        plugins: {
            'react-hooks': reactHooks,
            'jsx-a11y': jsxA11y,
        },
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.node,
                ...globals.webextensions,
            },
            parserOptions: {
                ecmaFeatures: { jsx: true },
            },
        },
        rules: {
            ...asWarnings(js.configs.recommended.rules),
            ...asWarnings(tseslint.configs.eslintRecommended.rules),
            ...asWarnings(tseslint.configs.recommended.at(-1).rules),
            ...asWarnings(jsxA11y.flatConfigs.recommended.rules),
            ...compilerRules,
            'react-hooks/rules-of-hooks': 'error',
            'react-hooks/exhaustive-deps': 'warn',
            'no-self-assign': 'error',
            // The TypeScript rule replaces the base rule, so one unused name reports once.
            'no-unused-vars': 'off',
            '@typescript-eslint/no-unused-vars': 'warn',
            '@typescript-eslint/no-explicit-any': 'warn',
            'no-restricted-syntax': [
                'error',
                {
                    selector: buttonTypeSelector,
                    message:
                        'A button needs an explicit type: type="button" or type="submit".',
                },
            ],
        },
    },
    {
        // Flat config replaces the options of a rule, so the button rule is repeated here.
        files: ['tests/**/*.{js,jsx,ts,tsx,mjs}'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: buttonTypeSelector,
                    message:
                        'A button needs an explicit type: type="button" or type="submit".',
                },
                {
                    selector: domElementAssertSelector,
                    message:
                        'Do not compare a DOM element with assert.equal or assert.deepEqual: when it fails, node diffs the element with its React fibers (over 12 GB). Use assertAbsent(element) or assertSameElement(actual, expected) from tests/helpers/domAssert.ts.',
                },
            ],
        },
    },
    ...importRules,
]);
