// Stand-in for `src/services/coreSDK.ts` in the UI behaviour tests (see `ui-mocks-loader.mjs`).
//
// The real module builds a `DigitalAssistantCore` (a Redux store with the editing workflow). The
// UI only needs `getState()`, `subscribe()` and `dispatch()`. Here `dispatch` records the action
// and does nothing else; a test plays the part of the SDK by calling `setCoreState()` with the
// state the SDK would produce (for example `validationRequired: true` after a step edit).

type Listener = (state: any) => void;

const initialState = () => ({
    editableStepForm: undefined as any,
    recording: { selectedRecordingDetails: null as any },
    user: {} as any,
});

let state: any = initialState();
const listeners = new Set<Listener>();

/** Every action the UI dispatched to the SDK, oldest first. */
export const dispatched: Array<{ type: string; payload?: any }> = [];

export const coreSDK = {
    getState: () => state,
    subscribe(listener: Listener) {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
    dispatch(action: any) {
        dispatched.push(action);
        return action;
    },
};

/** Merges a new state in and tells the subscribers, as the store does after a reducer ran. */
export function setCoreState(patch: Record<string, any>): void {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener(state);
}

export function resetCoreSdk(): void {
    state = initialState();
    dispatched.length = 0;
    listeners.clear();
}

/** The action types dispatched so far. */
export const dispatchedTypes = (): string[] => dispatched.map((a) => a.type);
