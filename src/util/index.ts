export * from './store';
export { buildShareUrl } from './shareUrl';

import { CONFIG } from '@udan/digital-assistant-sdk';
import { safeExecute } from './safeExecute';
import { buildShareUrl } from './shareUrl';

/** An id that is not a string gives an empty URL (`buildShareUrl`). */
export const generateShareUrl = (recordingId: string | number): string => {
    return safeExecute(
        () =>
            buildShareUrl(
                recordingId,
                window?.location?.href ?? '',
                CONFIG.UDA_URL_Param,
            ),
        '',
        'util.generateShareUrl',
    );
};
