/**
 * One attempt for the callers that wait together. A caller that was already waiting when an
 * attempt ended takes its outcome; a caller that came later tries again. No time plays a part:
 * a counter gives the order in which callers are queued and attempts end.
 */
let count = 0;
/** The next number of that order. */
export const nextInOrder = () => ++count;

export interface Waiting {
    /** `nextInOrder()` of when the caller started to wait; none: it came after every attempt. */
    queuedAt?: number;
    /** Aborts when the caller is given up: an attempt that it runs has then failed. */
    signal?: AbortSignal;
}

interface Attempt {
    answer: Promise<unknown>;
    endedAt?: number;
    success?: { value: unknown };
}

/** The running or last attempt of each key. A key starts with its environment and a space. */
const attempts = new Map<string, Attempt>();

/**
 * The answer of the running attempt of `key`, or of the last one if it ended while the caller was
 * waiting; else runs `work`. A success that `reusable` refuses at that moment is not taken. A caller
 * that is already given up starts nothing.
 */
export function sharedAttempt<T>(
    key: string,
    { queuedAt = nextInOrder(), signal }: Waiting,
    work: () => Promise<T>,
    reusable: (value: T) => boolean = () => true,
): Promise<T> {
    // its `abort` event is over: an attempt that it starts would never end by it
    if (signal?.aborted) return Promise.reject(signal.reason);
    const last = attempts.get(key);
    if (
        last &&
        (last.endedAt === undefined ||
            (queuedAt < last.endedAt &&
                (!last.success || reusable(last.success.value as T))))
    )
        return last.answer as Promise<T>;
    const attempt = {} as Attempt;
    const answer = new Promise<T>((resolve, reject) => {
        const end = () => {
            attempt.endedAt ??= nextInOrder();
            signal?.removeEventListener('abort', giveUp);
        };
        const fail = (error: unknown) => {
            end();
            reject(error);
        };
        const giveUp = () => fail(signal?.reason);
        signal?.addEventListener('abort', giveUp);
        work().then((value) => {
            // no success of an attempt that had already failed as given up
            if (attempt.endedAt === undefined) attempt.success = { value };
            end();
            resolve(value);
        }, fail);
    });
    attempt.answer = answer;
    attempts.set(key, attempt);
    return answer;
}

/** After a sign-in or sign-out of an environment: no earlier outcome of it counts. */
export function forgetAttempts(environment: string) {
    for (const key of attempts.keys()) {
        if (key.startsWith(`${environment} `)) attempts.delete(key);
    }
}
