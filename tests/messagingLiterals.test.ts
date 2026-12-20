// Run: npm test   (node --test, Node 22.18+ strips the types; see scripts/test/register-ts.mjs)
// Message names (DOM events, worker actions, tab actions, alert codes) are defined only in
// src/messaging/contract.ts. This test parses each `.ts` and `.tsx` file of `src` and fails when a
// string literal equals a contract value anywhere else. Comments are not literals, so prose may
// name a message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
    ALERT_CODE,
    CONTENT_EVENT,
    PAGE_EVENT,
    PANEL_EVENT,
    TAB_ACTION,
    WORKER_ACTION,
} from '../src/messaging/contract.ts';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

/**
 * The content-script files that PR 4.3 converts to TypeScript. They keep plain strings until then;
 * 4.3 removes this list. Matched by path (without extension) below `src/`.
 */
const EXEMPT_UNTIL_4_3 = new Set([
    'ExtensionSDK',
    'InjectSDK',
    'Headers',
    'InjectHeaders',
    'util/headers/clickTracking',
]);

const CONTRACT_FILE = 'messaging/contract';

const contractValues = new Set<string>(
    [
        PAGE_EVENT,
        CONTENT_EVENT,
        PANEL_EVENT,
        WORKER_ACTION,
        TAB_ACTION,
        ALERT_CODE,
    ].flatMap((group) => Object.values(group)),
);

function sourceFiles(dir: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...sourceFiles(path));
        else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
            files.push(path);
    }
    return files;
}

/** The string literals of a file whose text is a contract value, with their line numbers. */
function messageLiterals(path: string): string[] {
    const text = readFileSync(path, 'utf8');
    const source = ts.createSourceFile(
        path,
        text,
        ts.ScriptTarget.Latest,
        true,
        path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const found: string[] = [];
    const visit = (node: ts.Node) => {
        if (
            (ts.isStringLiteral(node) ||
                ts.isNoSubstitutionTemplateLiteral(node)) &&
            contractValues.has(node.text)
        ) {
            const { line } = source.getLineAndCharacterOfPosition(
                node.getStart(source),
            );
            found.push(`line ${line + 1}: '${node.text}'`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

test('src: no message name is a plain string outside the contract', () => {
    const files = sourceFiles(srcDir);
    assert.ok(files.length > 20, 'the scan finds the source files');
    const problems: string[] = [];
    for (const file of files) {
        const name = relative(srcDir, file)
            .split(sep)
            .join('/')
            .replace(/\.tsx?$/, '');
        if (name === CONTRACT_FILE || EXEMPT_UNTIL_4_3.has(name)) continue;
        for (const found of messageLiterals(file))
            problems.push(`${name}: ${found}`);
    }
    assert.deepEqual(
        problems,
        [],
        'import the name from src/messaging/contract.ts',
    );
});

test('src scan: the scanner finds every contract value in the contract file', () => {
    const inContract = messageLiterals(
        join(srcDir, `${CONTRACT_FILE}.ts`),
    ).length;
    assert.ok(inContract >= contractValues.size);
});
