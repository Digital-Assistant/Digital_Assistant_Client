import { safeExecute } from './safeExecute';

/**
 *
 * @param data
 * @param key
 * @param isRaw - is raw data or json
 */
export const setToStore = (data: any, key: string, isRaw: boolean) => {
    safeExecute(
        () => {
            localStorage.setItem(key, !isRaw ? JSON.stringify(data) : data);
        },
        undefined,
        `store.setToStore(${key})`,
    );
};

/**
 *
 * @param key
 * @param isRaw - is raw data or json
 * @returns
 */
export const getFromStore = (key: string, isRaw: boolean) => {
    return safeExecute(
        () => {
            const data = localStorage.getItem(key);
            if (data) return !isRaw ? JSON.parse(data) : data;
            return undefined;
        },
        undefined,
        `store.getFromStore(${key})`,
    );
};

/**
 *
 * @param key
 * @returns
 */
export const removeFromStore = (key: string) => {
    safeExecute(
        () => {
            localStorage.removeItem(key);
        },
        undefined,
        `store.removeFromStore(${key})`,
    );
};
