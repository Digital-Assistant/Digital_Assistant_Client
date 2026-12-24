/**
 * The one queue of the background worker. TEST and PROD share it and one task runs at a time:
 * the SDK holds one token and one config for the whole worker.
 *
 * It imports no other worker file, and only `router.ts` puts work in it. A function that a task
 * calls never does: it would wait for its own task to end.
 */

import { nextInOrder } from '../util/sharedAttempt';

/** The longest time that a task holds the queue. */
const TASK_TIME_LIMIT_MS = 30_000;

export interface QueueTask {
    /** Its place in the order of `sharedAttempt`: when it was put in the queue. */
    readonly queuedAt: number;
    /** Aborts when the task is given up: check it before each write and each new SDK call. */
    readonly signal: AbortSignal;
    /**
     * Runs one SDK call that calls the Server and writes storage on its own. The task is not given
     * up inside it (each SDK request has its own limit).
     */
    hold<T>(work: () => Promise<T>): Promise<T>;
}

let last: Promise<unknown> = Promise.resolve();

function runLimited<T>(
    queuedAt: number,
    work: (task: QueueTask) => Promise<T>,
): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const controller = new AbortController();
        const reason = new Error(
            'the worker task was given up: it took too long',
        );
        let held = 0;
        let expired = false;
        const giveUp = () => {
            controller.abort(reason);
            reject(reason);
        };
        let timer = setTimeout(() => {
            if (held) expired = true;
            else giveUp();
        }, TASK_TIME_LIMIT_MS);
        const hold = async <R>(call: () => Promise<R>): Promise<R> => {
            controller.signal.throwIfAborted();
            held++;
            try {
                return await call();
            } finally {
                held--;
                if (expired && !held) {
                    // the time is over: nothing new starts; a task that only returns still answers
                    controller.abort(reason);
                    timer = setTimeout(giveUp, 0);
                }
            }
        };
        work({ queuedAt, signal: controller.signal, hold })
            .then(resolve, reject)
            .finally(() => clearTimeout(timer));
    });
}

/** Runs `work` after every earlier task has ended or was given up. */
export function enqueue<T>(work: (task: QueueTask) => Promise<T>): Promise<T> {
    const queuedAt = nextInOrder();
    const result = last.then(() => runLimited(queuedAt, work));
    last = result.catch(() => {});
    return result;
}
