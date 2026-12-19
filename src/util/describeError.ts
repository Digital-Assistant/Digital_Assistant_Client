/**
 * A short, safe text for a log line. An error from an HTTP client holds the whole request
 * (headers with the bearer token, the body), so a log line prints only the message and the
 * HTTP status, never the error object.
 */
export const describeError = (error: unknown): string => {
    if (typeof error === 'string') return error;
    if (error === null || typeof error !== 'object') return String(error);
    const { message, status, response } = error as {
        message?: unknown;
        status?: unknown;
        response?: { status?: unknown } | null;
    };
    const code = response?.status ?? status;
    const text = typeof message === 'string' ? message : 'unknown error';
    return typeof code === 'number' ? `${text} (HTTP ${code})` : text;
};
