import { cn } from '../lib/cn';
import type { ButtonHTMLAttributes } from 'react';

/**
 * The large action button of the panel forms (Cancel, Validate, Save step, Finish Recording, save): 50px high,
 * rounded, Raleway 20px, white text. The caller adds the colour, the width (`flex-1`, `w-full`) and the cursor.
 */
export function Button({
    className,
    ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button
            type="button"
            className={cn(
                // The `family-name:` label is needed: without it `cn` reads the family as a font weight,
                // and a `font-normal` or `font-bold` of the caller removes it.
                "h-[50px] rounded-[8px] border-none font-[family-name:'Raleway',sans-serif] text-[20px] text-white",
                className,
            )}
            {...props}
        />
    );
}
