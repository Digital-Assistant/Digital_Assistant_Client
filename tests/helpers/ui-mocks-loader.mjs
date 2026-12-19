// Module resolve hook for the UI behaviour tests: the SDK is mocked at its boundary.
//
//  - "@udan/digital-assistant-sdk" imported by the extension code (`src/`) and by the tests resolves
//    to `sdkBoundary.ts`: the real SDK, with the functions that reach the backend replaced by
//    recording doubles.
//  - `src/services/coreSDK.ts` resolves to `coreSdkMock.ts`: a state container that records the
//    actions the UI dispatches and lets a test push a new state.
//
// `sdkBoundary.ts` itself imports the real package (its parent URL is exempt from the redirect).
// `node:test` has no `mock.module` without an extra flag, so the redirect is done here.
const SDK_BOUNDARY = new URL("./sdkBoundary.ts", import.meta.url).href;
const CORE_SDK_MOCK = new URL("./coreSdkMock.ts", import.meta.url).href;
const STEP_FORM_STABLE = new URL("./stepFormStableLabels.ts", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    const fromPackage = parent.includes("/node_modules/");

    if (specifier === "@udan/digital-assistant-sdk" && parent !== SDK_BOUNDARY && !fromPackage) {
        return { url: SDK_BOUNDARY, shortCircuit: true };
    }
    if (/(^|\/)services\/coreSDK(\.ts)?$/.test(specifier) && !fromPackage) {
        return { url: CORE_SDK_MOCK, shortCircuit: true };
    }
    // RecordingDetail's step form: the real StepForm behind a wrapper that passes a stable
    // `sequenceLabels` (see stepFormStableLabels.ts for why). Only that one importer is redirected.
    if (/^\.\/StepForm$/.test(specifier) && parent.endsWith("/src/components/RecordingDetail.tsx")) {
        return { url: STEP_FORM_STABLE, shortCircuit: true };
    }
    return nextResolve(specifier, context);
}
