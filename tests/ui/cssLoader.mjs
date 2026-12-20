// Module load hook for `panelMount.test.ts`: `src/App.tsx` imports a style sheet (`./styles/globals.css`),
// which webpack handles in the build (PostCSS and Tailwind) and Node cannot load. It loads here as an empty module.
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
