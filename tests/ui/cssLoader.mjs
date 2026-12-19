// Module load hook for `panelMount.test.ts`: `src/App.tsx` imports style sheets (`./index.css`),
// which webpack handles in the build and Node cannot load. They load here as empty modules.
export async function load(url, context, nextLoad) {
    if (/\.css(\?.*)?$/.test(url)) {
        return {
            format: 'module',
            source: 'export default {};',
            shortCircuit: true,
        };
    }
    return nextLoad(url, context);
}
