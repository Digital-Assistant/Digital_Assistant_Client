/**
 * The `UDA*` globals: the one place that types what the extension and the SDK
 * share on `window` / `globalThis`. Declaration only, nothing runs.
 */
import type {
    AppConfig,
    AuthConfig,
    CustomConfig,
} from '@udan/digital-assistant-sdk';

declare global {
    /** The SDK's `AppConfig` (set in `AuthService`, wrapped in `runtimeEnvironment`). */
    var UDAPluginSDK: typeof AppConfig;
    /** The SDK's live panel config; read per request. */
    var UDAGlobalConfig: typeof CustomConfig;
    /**
     * The signed-in host user. A host page or the SDK sets it before the session code
     * runs; `AuthService` also checks it with `typeof ... !== 'undefined'`.
     */
    var UDAAuthConfig: typeof AuthConfig;
    /** `true` once the SDK is configured (the `UDASdkReady` event fires with it). */
    var UDASdkIsReady: boolean | undefined;

    /**
     * `true` in the hosted `<script>` bundle (`InjectSDK.ts` sets it before its checks run);
     * the SDK reads it to tell that load from the extension's.
     */
    var isUDASdk: boolean | undefined;

    interface Window {
        /** Chrome's speech recognition constructor; absent in other browsers. */
        webkitSpeechRecognition?: unknown;
        /** Elements with a click listener: `util/headers/clickTracking.ts` fills it, the SDK reads it. */
        UDAClickObjects?: Array<{ element?: Element | null; id: number }>;
        UDARemovedClickObjects?: unknown[];
    }
}
