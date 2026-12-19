export type ErrorReporter = (error: unknown, context: string) => void;

let defaultErrorReporter: ErrorReporter | null = null;

export const setDefaultErrorReporter = (
    reporter: ErrorReporter | null,
): void => {
    defaultErrorReporter = reporter;
};

export const getDefaultErrorReporter = (): ErrorReporter | null => {
    return defaultErrorReporter;
};

export const safeExecute = <T>(
    fn: () => T,
    fallback: T,
    context: string,
    onError?: ErrorReporter,
): T => {
    try {
        return fn();
    } catch (error) {
        const reporter = onError ?? defaultErrorReporter;
        if (reporter) {
            try {
                reporter(error, context);
            } catch {
                // Error reporting must never crash the caller.
            }
        }
        return fallback;
    }
};
