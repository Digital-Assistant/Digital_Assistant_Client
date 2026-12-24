// The SDK, mocked at its boundary, for the UI behaviour tests.
//
// `ui-mocks-loader.mjs` makes every `import ... from "@udan/digital-assistant-sdk"` of the
// extension code and of the tests resolve to this file. Everything the SDK exports is re-exported
// as it is (constants, `StorageUtil`, the event bus `on`/`off`/`trigger`, the action creators, the
// pure node helpers, `authManager`), EXCEPT the functions that reach the backend or the page:
// those are doubles that record their calls in `calls` and run a replaceable implementation
// in `impl`. A test sets `impl.x = ...` for the case it drives and reads `calls.x` to assert on
// what the UI sent; `resetBoundary()` puts the defaults back.
//
// The SDK's axios instance gets an adapter that rejects, so a request that the doubles miss fails
// the test instead of leaving the process.
import * as real from '@udan/digital-assistant-sdk';
export * from '@udan/digital-assistant-sdk';

type AnyFn = (...args: any[]) => any;

/** Calls of each boundary double, oldest first; each entry holds the call's arguments. */
export const calls: Record<string, any[][]> = {};

/** Requests that reached the SDK's HTTP client without a double; must stay empty. */
export const strayRequests: string[] = [];

/** The answer of the SDK's `vote()`: the recording with its new counts is in `data`. */
export const voteAnswer = (upVoteCount: number, downVoteCount: number) => ({
    data: { upVoteCount, downVoteCount },
    status: 200,
    statusText: 'OK',
});

export const defaults: Record<string, AnyFn> = {
    getUserId: async () => 'user-1',
    getVoteRecord: async () => null,
    vote: async () => voteAnswer(1, 0),
    deleteRecording: async () => ({}),
    recordUserClickData: () => undefined,
    matchNode: async () => true,
    updateRecording: async (recording: any) => recording,
    updateRecordClicks: async (click: any) => click,
    updateSequnceIndex: async () => ({}),
    fetchStatuses: async () => [
        { id: 1, name: 'Draft' },
        { id: 2, name: 'Published' },
    ],
    saveStepChanges: async ({ recordData, index, stepEditValue }: any) => {
        const data = recordData.map((node: any, i: number) =>
            i === index ? { ...node, clickednodename: stepEditValue } : node,
        );
        return { success: true, data };
    },
    validateStepNameWithProfanity: async (name: string) => {
        if (!String(name ?? '').trim()) {
            return { success: false, error: 'Step name is required' };
        }
        return {
            success: true,
            data: { hasProfanity: false, cleanedValue: name },
        };
    },
    finalSaveSequence: async (
        _payload: any,
        _recordData: any[],
        onProgress?: (percent: number) => void,
    ) => {
        onProgress?.(50);
        return { response: { id: 4242 } };
    },
    fetchSearchResults: async () => [],
    fetchRecord: async () => null,
    startRecording: async () => undefined,
    cancelRecording: () => undefined,
    // The element types of the step form: the SDK's own list, unless a test replaces it.
    fetchHtmlFormElements: () => real.fetchHtmlFormElements(),
    errorLog: () => undefined,
    // The content script (src/ExtensionSDK.ts) asks the SDK which browser and screen it runs on.
    checkBrowser: () => ({
        enableUDAPlugin: true,
        udaBrowserVar: (globalThis as any).chrome,
        udaIdentifiedBrowser: { name: 'Chrome' },
    }),
    checkScreenSize: () => ({ enablePluginForScreen: true }),
};

export const impl: Record<string, AnyFn> = { ...defaults };

export function resetBoundary(): void {
    for (const key of Object.keys(calls)) delete calls[key];
    strayRequests.length = 0;
    for (const key of Object.keys(impl)) delete impl[key];
    Object.assign(impl, defaults);
}

const double =
    (name: string): AnyFn =>
    (...args: any[]) => {
        (calls[name] ??= []).push(args);
        return impl[name](...args);
    };

export const getUserId = double('getUserId');
export const getVoteRecord = double('getVoteRecord');
export const vote = double('vote');
export const deleteRecording = double('deleteRecording');
export const recordUserClickData = double('recordUserClickData');
export const matchNode = double('matchNode');
export const updateRecording = double('updateRecording');
export const updateRecordClicks = double('updateRecordClicks');
export const updateSequnceIndex = double('updateSequnceIndex');
export const fetchStatuses = double('fetchStatuses');
export const saveStepChanges = double('saveStepChanges');
export const validateStepNameWithProfanity = double(
    'validateStepNameWithProfanity',
);
export const finalSaveSequence = double('finalSaveSequence');
export const fetchSearchResults = double('fetchSearchResults');
export const fetchRecord = double('fetchRecord');
export const startRecording = double('startRecording');
export const cancelRecording = double('cancelRecording');
export const checkBrowser = double('checkBrowser');
export const checkScreenSize = double('checkScreenSize');
export const fetchHtmlFormElements = double('fetchHtmlFormElements');

// The error logger posts to the backend; here it only records.
export const UDAErrorLogger = {
    error: double('errorLog'),
    info: double('errorLog'),
    warn: double('errorLog'),
    debug: double('errorLog'),
};

real.apiClient.getAxiosInstance().defaults.adapter = async (config: any) => {
    strayRequests.push(
        `${config.method ?? 'get'} ${config.baseURL ?? ''}${config.url ?? ''}`,
    );
    throw new Error('Network is disabled in the UI tests (axios)');
};
