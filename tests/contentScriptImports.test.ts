// The content script (src/ExtensionSDK.ts) runs on every page, so it stays small: in itself and in
// each file it reaches at run time, the only package it imports is the SDK entry `browser-env`
// (no store, translation or Keycloak code). This reads the sources; `npm run size` measures the
// built bundle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const SMALL_ENTRY = '@udan/digital-assistant-sdk/browser-env';
const entry = path.resolve(import.meta.dirname, '../src/ExtensionSDK.ts');

/** The module names that a source file loads at run time (type-only imports load nothing). */
function runtimeImports(file: string): string[] {
    const source = ts.createSourceFile(
        file,
        fs.readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
    );
    const names: string[] = [];
    const visit = (node: ts.Node) => {
        let specifier: ts.Node | undefined;
        if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
            specifier = node.moduleSpecifier;
        } else if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
            specifier = node.moduleSpecifier;
        } else if (
            ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
                (ts.isIdentifier(node.expression) &&
                    node.expression.text === 'require'))
        ) {
            specifier = node.arguments[0];
            assert.ok(
                specifier && ts.isStringLiteralLike(specifier),
                `${file}: import() and require() need a fixed module name here`,
            );
        }
        if (specifier && ts.isStringLiteralLike(specifier))
            names.push(specifier.text);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return names;
}

function sourceFile(from: string, specifier: string): string {
    const base = path.resolve(path.dirname(from), specifier);
    const found = ['.ts', '.tsx', '/index.ts', '/index.tsx', '']
        .map((ending) => base + ending)
        .find((file) => fs.existsSync(file) && fs.statSync(file).isFile());
    assert.ok(found, `${from}: cannot find ${specifier}`);
    return found;
}

test('the content script reaches only the small SDK entry', () => {
    const seen = new Set([entry]);
    const packages = new Set<string>();
    for (const file of seen) {
        for (const specifier of runtimeImports(file)) {
            if (specifier.startsWith('.'))
                seen.add(sourceFile(file, specifier));
            else packages.add(specifier);
        }
    }
    assert.ok(seen.size > 1, 'the walk follows the relative imports');
    assert.deepEqual([...packages], [SMALL_ENTRY]);
});
