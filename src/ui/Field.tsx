import { useId } from 'react';
import type { ReactNode } from 'react';

interface FieldProps {
    /** The text of the label. */
    label: ReactNode;
    /** Hides the label from the eye and keeps it for assistive technology (a control with a placeholder only). */
    hideLabel?: boolean;
    /** The classes of a visible label. */
    labelClassName?: string;
    /** Renders the control; put the `id` it gets on the control. */
    children: (id: string) => ReactNode;
}

/**
 * A form control with a real `<label>`: the label and the control share a generated id. It renders the
 * label and the control side by side (no wrapper), so the caller's layout stays as it is.
 */
export function Field({
    label,
    hideLabel = false,
    labelClassName,
    children,
}: FieldProps) {
    const id = useId();
    return (
        <>
            <label
                htmlFor={id}
                className={hideLabel ? 'sr-only' : labelClassName}
            >
                {label}
            </label>
            {children(id)}
        </>
    );
}
