// Module resolve hook for the UI behaviour tests: the SDK is mocked at its boundary.
//
//  - "@udan/digital-assistant-sdk" imported by the extension code (`src/`) and by the tests resolves
//    to `sdkBoundary.ts`: the real SDK, with the functions that reach the backend replaced by
//    recording doubles. The entry "@udan/digital-assistant-sdk/browser-env" resolves there too,
//    so the content script gets the doubles of `checkBrowser` and `checkScreenSize`.
//  - `src/services/coreSDK.ts` resolves to `coreSdkMock.ts`: a state container that records the
//    actions the UI dispatches and lets a test push a new state.
//
// `sdkBoundary.ts` itself imports the real package (its parent URL is exempt from the redirect).
// `node:test` has no `mock.module` without an extra flag, so the redirect is done here.
const SDK_BOUNDARY = new URL('./sdkBoundary.ts', import.meta.url).href;
const CORE_SDK_MOCK = new URL('./coreSdkMock.ts', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? '';
    const fromPackage = parent.includes('/node_modules/');

    if (
        (specifier === '@udan/digital-assistant-sdk' ||
            specifier === '@udan/digital-assistant-sdk/browser-env') &&
        parent !== SDK_BOUNDARY &&
        !fromPackage
    ) {
        return { url: SDK_BOUNDARY, shortCircuit: true };
    }
    if (/(^|\/)services\/coreSDK(\.ts)?$/.test(specifier) && !fromPackage) {
        return { url: CORE_SDK_MOCK, shortCircuit: true };
    }
    return nextResolve(specifier, context);
}
