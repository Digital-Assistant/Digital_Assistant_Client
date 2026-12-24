// The SDK's real Redux store and reducers behind the mock of `coreSDK`, as `DigitalAssistantCore`
// uses them. The mock runs no reducer and keeps no dispatched value, so it cannot show what the store
// still holds when a screen is mounted again. `DigitalAssistantCore` itself is not built here: its
// constructor also starts the SDK's sign-in and playback services.
import * as sdk from '@udan/digital-assistant-sdk';
import { coreSDK } from './coreSdkMock.ts';

/** For the rest of the test file. The dispatched actions are still recorded. */
export function installRealStore(): void {
    const record = coreSDK.dispatch;
    coreSDK.getState = () => sdk.store.getState();
    coreSDK.subscribe = (listener) =>
        sdk.store.subscribe(() => listener(sdk.store.getState()));
    coreSDK.dispatch = (action) => {
        record(action);
        return sdk.store.dispatch(action);
    };
}
