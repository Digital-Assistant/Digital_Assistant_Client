import type { MouseEvent, ReactNode } from 'react';
import { IconButton } from '../components/IconButton';
import { cn } from '../lib/cn';
import { FUTURE_FEATURES, type FutureId } from './futureFeatures';

interface FutureControlProps {
    /** Id of the unfinished feature in the registry (futureFeatures.ts). */
    id: FutureId;
    /** Accessible name of the control, e.g. "Skip next". */
    label: string;
    /** The icon; it stays visible and in place. */
    children: ReactNode;
    size?: 'sm' | 'md' | 'lg';
    /**
     * The handler the control will have when the feature exists. It is kept so the wiring is not lost,
     * and it is never called: a click does nothing while the feature is unfinished.
     */
    onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
    /** Side of the control the "Coming soon" hint lines up with. */
    hintAlign?: 'start' | 'end';
    /** The icon is already drawn in the disabled colour: the control is not dimmed a second time. */
    iconDimmed?: boolean;
}

export const COMING_SOON = 'Coming soon';

/**
 * An icon control of a feature that is not built yet. The icon stays where it is, the control is
 * `aria-disabled="true"` (it stays focusable, so the hint is reachable from the keyboard), the hint
 * "Coming soon" shows on hover and focus, and a click is ignored.
 */
export function FutureControl({
    id,
    label,
    children,
    size = 'md',
    hintAlign = 'start',
    iconDimmed = false,
    onClick: _wrapped,
}: FutureControlProps) {
    const hintId = `future-${id}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const feature = FUTURE_FEATURES[id];

    const ignoreClick = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        // A click on an unfinished control must not reach a row or a card behind it.
        e.stopPropagation();
    };

    return (
        <span
            className={cn(
                'uda-future-control',
                iconDimmed && 'uda-future-control--icon-dimmed',
            )}
            data-future={id}
            data-future-status={feature.status}
        >
            <IconButton
                type="button"
                size={size}
                aria-label={label}
                aria-disabled="true"
                aria-describedby={hintId}
                onClick={ignoreClick}
                className="uda-future-control__button"
            >
                {children}
            </IconButton>
            <span
                id={hintId}
                role="tooltip"
                className={cn(
                    'uda-future-control__hint',
                    hintAlign === 'end' && 'uda-future-control__hint--end',
                )}
            >
                {COMING_SOON}
            </span>
        </span>
    );
}
