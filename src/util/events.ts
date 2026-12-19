/**
 * events
 *
 * Wraps the core SDK's event utilities (on, off, once, trigger)
 * from @udan/digital-assistant-sdk with safeExecute so event bus
 * errors never crash UI callers.
 */
import {
    on as sdkOn,
    off as sdkOff,
    once as sdkOnce,
    trigger as sdkTrigger,
} from '@udan/digital-assistant-sdk';
import { safeExecute } from './safeExecute';

export const on = (
    ...args: Parameters<typeof sdkOn>
): ReturnType<typeof sdkOn> =>
    safeExecute(
        () => sdkOn(...args),
        undefined,
        `events.on(${String(args[0])})`,
    );

export const off = (
    ...args: Parameters<typeof sdkOff>
): ReturnType<typeof sdkOff> =>
    safeExecute(
        () => sdkOff(...args),
        undefined,
        `events.off(${String(args[0])})`,
    );

export const once = (
    ...args: Parameters<typeof sdkOnce>
): ReturnType<typeof sdkOnce> =>
    safeExecute(
        () => sdkOnce(...args),
        undefined,
        `events.once(${String(args[0])})`,
    );

export const trigger = (
    ...args: Parameters<typeof sdkTrigger>
): ReturnType<typeof sdkTrigger> =>
    safeExecute(
        () => sdkTrigger(...args),
        undefined,
        `events.trigger(${String(args[0])})`,
    );
