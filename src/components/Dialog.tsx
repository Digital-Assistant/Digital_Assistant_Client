import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { activeElementOf, trapTab } from '../lib/focus';

interface DialogProps {
    /** The accessible name of the dialog. */
    label: string;
    /** Called by a click on the backdrop and by Escape: pass what the Cancel button does. */
    onClose: () => void;
    /** Position and size of the dialog box (the backdrop is the same for every dialog). */
    className?: string;
    children: ReactNode;
}

/**
 * A modal popup of the panel: a backdrop that closes it and a box with `role="dialog"`.
 *
 * Focus moves into the box when it opens and goes back to the control that had it when the box closes
 * (read with `getRootNode()`, the panel is in a shadow root). Escape calls `onClose`, Tab stays inside the
 * box. The key handler is on the box, so it sees only keys pressed with focus inside the dialog: a key
 * pressed anywhere else on the host page is never touched.
 */
export function Dialog({ label, onClose, className, children }: DialogProps) {
    const boxRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        const opener = activeElementOf(box);
        box.focus();
        return () => {
            // The opener can be gone (the dialog deleted it); then there is nothing to give focus back to.
            if (opener?.isConnected) opener.focus();
        };
    }, []);

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
        } else if (event.key === 'Tab') {
            if (trapTab(event.currentTarget, event.shiftKey))
                event.preventDefault();
        }
    };

    return (
        <>
            {/* Backdrop: a click closes the dialog; the keyboard uses Escape, so it is hidden from assistive technology. */}
            <div
                className="fixed inset-0 bg-black/10 z-40"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* The dialog role makes the box interactive; its key handler sees only keys pressed inside it. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <div
                ref={boxRef}
                role="dialog"
                aria-modal="true"
                aria-label={label}
                tabIndex={-1}
                onKeyDown={handleKeyDown}
                className={cn('z-50 outline-none', className)}
                style={{
                    boxShadow:
                        '0px 4px 16px rgba(0, 0, 0, 0.25), 0px 2px 4px rgba(0, 0, 0, 0.15)',
                }}
            >
                {children}
            </div>
        </>
    );
}
