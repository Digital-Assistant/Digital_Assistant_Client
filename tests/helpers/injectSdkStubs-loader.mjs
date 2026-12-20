// Module hook for `tests/ui/injectSdkLoad.test.ts`: when `src/InjectSDK.ts` imports `./AuthService`
// or `./main`, the import resolves to a small recording module instead of the real file, so the test
// sees whether and in which order they load. Nothing else is redirected.
//
// Each stub is a virtual module whose URL carries the query of the importing `InjectSDK.ts` URL
// (`?run=N`), so every run of the test evaluates a fresh copy. The stubs write to
// `globalThis.__udaInjectSdkLog`, which the test replaces before each run.
//
// `AuthService` waits one macrotask before it finishes (top-level await): a `main` that did not wait
// for it would log before `AuthService:end`.
const PREFIX = 'udan-test-stub:';

const SOURCES = {
    AuthService: `
        globalThis.__udaInjectSdkLog.push('AuthService:start');
        await new Promise((resolve) => setImmediate(resolve));
        globalThis.__udaInjectSdkLog.push('AuthService:end');
    `,
    main: `
        globalThis.__udaInjectSdkLog.push('main');
    `,
};

export async function resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? '';
    const [parentPath, query = ''] = parent.split('?');
    if (parentPath.endsWith('/src/InjectSDK.ts')) {
        const name = specifier.replace(/^\.\//, '');
        if (Object.hasOwn(SOURCES, name)) {
            return {
                url: `${PREFIX}${name}?${query}`,
                format: 'module',
                shortCircuit: true,
            };
        }
    }
    return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
    if (url.startsWith(PREFIX)) {
        const name = url.slice(PREFIX.length).split('?')[0];
        return {
            format: 'module',
            source: SOURCES[name],
            shortCircuit: true,
        };
    }
    return nextLoad(url, context);
}
