import {
    DigitalAssistantCore,
    DigitalAssistantConfiguration,
    AppConfig,
    CustomConfig,
    CONFIG,
    UDAErrorLogger,
    UDAConsoleLogger,
} from '@udan/digital-assistant-sdk';
import { setDefaultErrorReporter } from '../util/safeExecute';

setDefaultErrorReporter((error, context) => {
    try {
        Promise.resolve(UDAErrorLogger.error(context, error)).catch(() => {
            // Swallow async logger errors so error reporting never causes unhandled rejections.
        });
    } catch {
        // Swallow synchronous logger errors so error reporting never throws.
    }
});

// Fix for circular structure error in Core package's matchNode/searchNodes
// The Core implementation uses JSON.stringify for logging, which fails on DOM elements
UDAConsoleLogger.info = (mes: unknown, level: number = 0) => {
    // Use console.log directly which handles circular references in browser devtools
    // or suppress if needed. Using console.log mimics the safe local behavior.
    if (process.env.NODE_ENV === 'development') {
        console.log(mes);
    }
};

// Initialize Core SDK
const config = new DigitalAssistantConfiguration(CONFIG);
/** @future translate - switched off until it is redesigned (the Google Translate key was removed); see src/features/futureFeatures.ts */
// Remove this line when the redesigned translate lands.
CustomConfig.enableMultilingual = false;
// Apply default CustomConfig configuration
AppConfig(CustomConfig);

export const coreSDK = new DigitalAssistantCore(config);
