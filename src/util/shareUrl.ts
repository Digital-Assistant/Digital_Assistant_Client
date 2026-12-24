import { safeExecute } from './safeExecute';

export const buildShareUrl = (
    recordingId: string | number,
    href: string,
    paramName: string,
): string => {
    return safeExecute(
        () => {
            if (
                typeof recordingId !== 'string' ||
                !recordingId.trim() ||
                typeof href !== 'string' ||
                !href ||
                typeof paramName !== 'string' ||
                !paramName
            ) {
                return '';
            }
            const url = new URL(href);
            url.searchParams.set(paramName, recordingId);
            return url.toString();
        },
        '',
        'util.buildShareUrl',
    );
};
