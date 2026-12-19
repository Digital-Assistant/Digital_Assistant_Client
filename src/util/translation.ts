/**
 * translation
 *
 * Wraps the core SDK's translate function (i18next-backed)
 * with safeExecute so translation errors fall back safely.
 */
import { translate as sdkTranslate } from '@udan/digital-assistant-sdk';
import { safeExecute } from './safeExecute';

export const translate = (
    ...args: Parameters<typeof sdkTranslate>
): ReturnType<typeof sdkTranslate> => {
    const fallback = typeof args[0] === 'string' ? args[0] : '';
    return safeExecute(
        () => sdkTranslate(...args),
        fallback,
        `translation.translate(${String(args[0])})`,
    );
};
