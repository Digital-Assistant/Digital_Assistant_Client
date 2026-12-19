import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) {
        for (const ext of ['.ts', '.tsx', '.js', '/index.ts', '/index.tsx']) {
            try {
                return await nextResolve(`${specifier}${ext}`, context);
            } catch {
                // try next extension
            }
        }
    }
    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    if (
        url.startsWith('file://') &&
        !url.includes('/node_modules/') &&
        (url.endsWith('.tsx') || (url.includes('/src/') && url.endsWith('.ts')))
    ) {
        const filePath = fileURLToPath(url);
        const source = readFileSync(filePath, 'utf8');
        const transpiled = ts.transpileModule(source, {
            fileName: filePath,
            compilerOptions: {
                jsx: ts.JsxEmit.ReactJSX,
                module: ts.ModuleKind.ESNext,
                target: ts.ScriptTarget.ES2022,
                esModuleInterop: true,
                allowSyntheticDefaultImports: true,
            },
        });
        return {
            format: 'module',
            source: transpiled.outputText,
            shortCircuit: true,
        };
    }
    return nextLoad(url, context);
}
