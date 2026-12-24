import { safeExecute } from './safeExecute';

export const buildShareUrl = (
    recordingId: string | number,
    href: string,
    paramName: string,
): string => {
    return safeExecute(
        () => {
            const id = String(recordingId ?? '').trim();
            if (
                !id ||
                typeof href !== 'string' ||
                !href ||
                typeof paramName !== 'string' ||
                !paramName
            ) {
                return '';
            }
            const url = new URL(href);
            url.searchParams.set(paramName, id);
            return url.toString();
        },
        '',
        'util.buildShareUrl',
    );
};
