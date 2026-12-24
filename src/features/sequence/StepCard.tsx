/**
 * The card of one step, the part that the recording view and the editing view share: the number and
 * the close button, the step name, the properties and, below them, the buttons of the view. The view
 * says which properties the card shows.
 */
import { useState, type ReactNode } from 'react';
import svgPaths from '../../imports/svg-ckbrelabtn';
import svgPathsNew from '../../imports/svg-k4wo7ducks';
import { Field } from '../../components/Field';
import type { StepEditor } from './useStepEditor';

// The classes of the visible field labels.
const FIELD_LABEL =
    "font-['Montserrat',sans-serif] font-medium text-[16px] text-black mb-2 block";
const AI_FIELD_LABEL =
    "font-['Montserrat',sans-serif] font-medium text-[16px] text-black block";

interface StepCardProps {
    editor: StepEditor;
    mode: 'recording' | 'editing';
    stepNumber: number;
    onClose: () => void;
    /** Shown when the step has no name. */
    namePlaceholder: string;
    canEditName: boolean;
    showSkip: boolean;
    showType: boolean;
    showTooltip: boolean;
    /** Show a stored tooltip as text that opens for editing on a click. */
    previewTooltip: boolean;
    showDelay: boolean;
    showAiInputs: boolean;
    /** The buttons below the properties. */
    children: ReactNode;
}

export function StepCard({
    editor,
    mode,
    stepNumber,
    onClose,
    namePlaceholder,
    canEditName,
    showSkip,
    showType,
    showTooltip,
    previewTooltip,
    showDelay,
    showAiInputs,
    children,
}: StepCardProps) {
    const [showSkipTooltip, setShowSkipTooltip] = useState(false);
    const [showPersonalTooltip, setShowPersonalTooltip] = useState(false);
    const {
        homeValue,
        selectedType,
        tooltipValue,
        delaySeconds,
        skipDuringPlay,
        personalInformation,
        inputTypeValue,
        inputTypeDescription,
    } = editor.fields;

    return (
        <div className="bg-[#d5d5d5] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2">
                <p className="font-['Roboto',sans-serif] text-[20px] text-[#1c1c1e] leading-[normal]">
                    Step {stepNumber}
                </p>
                <button
                    type="button"
                    onClick={onClose}
                    className="w-6 h-6 flex items-center justify-center hover:opacity-80 transition-opacity"
                    aria-label="Close"
                >
                    <svg
                        className="block size-full"
                        fill="none"
                        preserveAspectRatio="none"
                        viewBox="0 0 24 24"
                    >
                        <path d={svgPaths.p3f2c8580} fill="black" />
                    </svg>
                </button>
            </div>

            <div className="px-4 mt-2">
                {!editor.isEditingName ? (
                    <div className="relative bg-[#969696] h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center px-5">
                        <p className="font-['Roboto',sans-serif] text-[20px] text-white tracking-[0.25px] leading-[20px]">
                            {homeValue || namePlaceholder}
                        </p>
                        {canEditName && (
                            <button
                                type="button"
                                onClick={editor.editName}
                                className="absolute right-3 w-6 h-6 hover:opacity-80 transition-opacity"
                                aria-label="Edit"
                            >
                                <svg
                                    className="block size-full"
                                    fill="none"
                                    preserveAspectRatio="none"
                                    viewBox="0 0 24 24"
                                >
                                    <path d={svgPaths.p157c33f0} fill="white" />
                                </svg>
                            </button>
                        )}
                    </div>
                ) : (
                    <div className="relative bg-white h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center pl-3 pr-14">
                        <Field label="Step name" hideLabel>
                            {(id) => (
                                <input
                                    id={id}
                                    type="text"
                                    value={homeValue}
                                    onChange={(e) =>
                                        editor.setName(e.target.value)
                                    }
                                    className="flex-1 bg-transparent border-none outline-none font-['Roboto',sans-serif] text-[20px] text-black tracking-[0.25px] leading-[20px]"
                                    autoFocus
                                />
                            )}
                        </Field>
                        <button
                            type="button"
                            onClick={editor.saveName}
                            className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-[30px]"
                            aria-label="Save"
                        >
                            <svg
                                className="block w-9 h-[42px]"
                                fill="none"
                                preserveAspectRatio="none"
                                viewBox="0 0 36 42"
                            >
                                <g filter="url(`#filter0_dd_${mode}`)">
                                    <rect
                                        fill="black"
                                        height="30"
                                        rx="4"
                                        width="28"
                                        x="4"
                                        y="4"
                                    />
                                    <path
                                        d="M10 19L15.25 24.25L25.75 13"
                                        stroke="white"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth="2.25"
                                    />
                                </g>
                                <defs>
                                    <filter
                                        colorInterpolationFilters="sRGB"
                                        filterUnits="userSpaceOnUse"
                                        height="42"
                                        id={`filter0_dd_${mode}`}
                                        width="36"
                                        x="0"
                                        y="0"
                                    >
                                        <feFlood
                                            floodOpacity="0"
                                            result="BackgroundImageFix"
                                        />
                                        <feColorMatrix
                                            in="SourceAlpha"
                                            result="hardAlpha"
                                            type="matrix"
                                            values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"
                                        />
                                        <feOffset dy="4" />
                                        <feGaussianBlur stdDeviation="2" />
                                        <feComposite
                                            in2="hardAlpha"
                                            operator="out"
                                        />
                                        <feColorMatrix
                                            type="matrix"
                                            values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"
                                        />
                                        <feBlend
                                            in2="BackgroundImageFix"
                                            mode="normal"
                                            result="effect1_dropShadow"
                                        />
                                        <feBlend
                                            in="SourceGraphic"
                                            in2="effect1_dropShadow"
                                            mode="normal"
                                            result="shape"
                                        />
                                    </filter>
                                </defs>
                            </svg>
                        </button>
                    </div>
                )}
            </div>

            <div className="px-4 mt-3">
                <h3 className="font-['Raleway',sans-serif] font-semibold text-[20px] text-[#1c1c1e] mb-2.5 leading-[normal]">
                    Properties
                </h3>

                <div className="flex items-center gap-6 mb-5">
                    {showSkip && (
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => editor.toggleSkip('box')}
                                className="w-[22px] h-[22px] border-2 border-black rounded bg-white flex items-center justify-center shrink-0 cursor-pointer"
                                aria-label="Skip during play"
                            >
                                {skipDuringPlay && (
                                    <svg
                                        className="w-3 h-3"
                                        fill="none"
                                        viewBox="0 0 12 12"
                                    >
                                        <path
                                            d="M2 6L4.5 8.5L10 3"
                                            stroke="black"
                                            strokeWidth="2"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    </svg>
                                )}
                            </button>
                            <label
                                className="font-['Jost',sans-serif] text-[14px] text-black cursor-pointer"
                                onClick={() => editor.toggleSkip('label')}
                            >
                                Skip during play
                            </label>
                            <div className="relative">
                                <button
                                    type="button"
                                    onMouseEnter={() =>
                                        setShowSkipTooltip(true)
                                    }
                                    onMouseLeave={() =>
                                        setShowSkipTooltip(false)
                                    }
                                    className="w-[18px] h-[18px]"
                                    aria-label="Skip step help"
                                >
                                    <svg
                                        className="block size-full"
                                        fill="none"
                                        viewBox="0 0 17 17"
                                    >
                                        <circle
                                            cx="8.5"
                                            cy="8.5"
                                            fill="black"
                                            r="8.5"
                                        />
                                        <path
                                            d={svgPathsNew.p1e8c400}
                                            fill="white"
                                        />
                                    </svg>
                                </button>
                                {showSkipTooltip && (
                                    <div className="absolute top-full left-0 mt-2 bg-black text-white text-[12px] px-3 py-2 rounded-md z-50 w-[200px]">
                                        Skip this step during playback
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    <div className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => editor.togglePersonal('box')}
                            className="w-[22px] h-[22px] border-2 border-black rounded bg-white flex items-center justify-center shrink-0 cursor-pointer"
                            aria-label="Personal information"
                        >
                            {personalInformation && (
                                <svg
                                    className="w-3 h-3"
                                    fill="none"
                                    viewBox="0 0 12 12"
                                >
                                    <path
                                        d="M2 6L4.5 8.5L10 3"
                                        stroke="black"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            )}
                        </button>
                        <label
                            className="font-['Jost',sans-serif] text-[14px] text-black cursor-pointer"
                            onClick={() => editor.togglePersonal('label')}
                        >
                            Personal information
                        </label>
                        <div className="relative">
                            <button
                                type="button"
                                onMouseEnter={() =>
                                    setShowPersonalTooltip(true)
                                }
                                onMouseLeave={() =>
                                    setShowPersonalTooltip(false)
                                }
                                className="w-[18px] h-[18px]"
                                aria-label="Personal data help"
                            >
                                <svg
                                    className="block size-full"
                                    fill="none"
                                    viewBox="0 0 17 17"
                                >
                                    <circle
                                        cx="8.5"
                                        cy="8.5"
                                        fill="black"
                                        r="8.5"
                                    />
                                    <path
                                        d={svgPathsNew.p1e8c400}
                                        fill="white"
                                    />
                                </svg>
                            </button>
                            {showPersonalTooltip && (
                                <div className="absolute top-full right-0 mt-2 bg-black text-white text-[12px] px-3 py-2 rounded-md z-50 w-[200px]">
                                    This field contains personal information
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {showType && (
                    <div className="mb-5">
                        <Field label="Type" labelClassName={FIELD_LABEL}>
                            {(id) => (
                                <div className="relative bg-white border border-[#c8c8c8] h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center px-3">
                                    <select
                                        id={id}
                                        value={selectedType}
                                        onChange={(e) =>
                                            editor.changeType(e.target.value)
                                        }
                                        className="flex-1 bg-transparent border-none outline-none font-['Raleway',sans-serif] text-[14px] text-black appearance-none cursor-pointer"
                                    >
                                        {editor.typeOptions.map(
                                            (eachOption) => (
                                                <option
                                                    key={eachOption.text}
                                                    value={eachOption.value}
                                                >
                                                    {eachOption.text}
                                                </option>
                                            ),
                                        )}
                                    </select>
                                    <div className="absolute right-3 w-6 h-6 pointer-events-none">
                                        <svg
                                            className="block size-full"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                        >
                                            <path
                                                d={svgPathsNew.p37cfbaf0}
                                                fill="black"
                                            />
                                        </svg>
                                    </div>
                                </div>
                            )}
                        </Field>
                    </div>
                )}

                {showTooltip &&
                    (selectedType === 'Highlight' ||
                        selectedType.includes('"systemTag":"highlight"')) && (
                        <div className="mb-5">
                            {!editor.isEditingTooltip &&
                            tooltipValue &&
                            previewTooltip ? (
                                <div
                                    className="relative bg-white h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center px-3 cursor-pointer"
                                    onClick={editor.editTooltip}
                                >
                                    <p className="font-['Roboto',sans-serif] text-[14px] text-black">
                                        {tooltipValue}
                                    </p>
                                </div>
                            ) : (
                                <div className="relative bg-white h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center pl-3 pr-14">
                                    <Field label="Custom tool tip" hideLabel>
                                        {(id) => (
                                            <input
                                                id={id}
                                                type="text"
                                                value={tooltipValue}
                                                onChange={(e) =>
                                                    editor.setTooltip(
                                                        e.target.value,
                                                    )
                                                }
                                                placeholder="Custom Tool Tip (optional)"
                                                className="flex-1 bg-transparent border-none outline-none font-['Roboto',sans-serif] text-[14px] text-black"
                                            />
                                        )}
                                    </Field>
                                    <button
                                        type="button"
                                        onClick={editor.saveTooltip}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-[30px] flex items-center justify-center bg-black rounded"
                                        aria-label="Save tool tip"
                                    >
                                        <svg
                                            className="w-4 h-4"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                            stroke="white"
                                        >
                                            <path
                                                d="M5 13l4 4L19 7"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                {showDelay && (
                    <div className="mb-5">
                        <Field label="Delay" labelClassName={FIELD_LABEL}>
                            {(id) => (
                                <input
                                    id={id}
                                    type="number"
                                    placeholder="Delay in seconds (optional)"
                                    value={delaySeconds}
                                    onChange={(e) =>
                                        editor.changeDelay(e.target.value)
                                    }
                                    className="w-full bg-white border border-[#c8c8c8] h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] px-3 font-['Raleway',sans-serif] text-[14px] text-black outline-none"
                                />
                            )}
                        </Field>
                    </div>
                )}

                {showAiInputs && (
                    <div className="mb-5 space-y-3">
                        <Field label="AI Input" labelClassName={AI_FIELD_LABEL}>
                            {(id) => (
                                <div className="relative bg-white h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center pl-3 pr-14">
                                    <input
                                        id={id}
                                        type="text"
                                        value={inputTypeValue}
                                        onChange={(e) =>
                                            editor.setInputType(e.target.value)
                                        }
                                        placeholder="Input label (e.g. First Name)"
                                        className="flex-1 bg-transparent border-none outline-none font-['Roboto',sans-serif] text-[14px] text-black"
                                    />
                                    <button
                                        type="button"
                                        onClick={() =>
                                            editor.saveAiInput('inputType')
                                        }
                                        className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-[30px] flex items-center justify-center bg-black rounded"
                                        aria-label="Save input label"
                                    >
                                        <svg
                                            className="w-4 h-4"
                                            fill="none"
                                            viewBox="0 0 24 24"
                                            stroke="white"
                                        >
                                            <path
                                                d="M5 13l4 4L19 7"
                                                strokeWidth="2"
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                    </button>
                                </div>
                            )}
                        </Field>
                        <div className="relative bg-white h-[46px] rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] flex items-center pl-3 pr-14">
                            <Field label="AI input description" hideLabel>
                                {(id) => (
                                    <input
                                        id={id}
                                        type="text"
                                        value={inputTypeDescription}
                                        onChange={(e) =>
                                            editor.setInputTypeDescription(
                                                e.target.value,
                                            )
                                        }
                                        placeholder="Input description (e.g. Enter the user's first name)"
                                        className="flex-1 bg-transparent border-none outline-none font-['Roboto',sans-serif] text-[14px] text-black"
                                    />
                                )}
                            </Field>
                            <button
                                type="button"
                                onClick={() =>
                                    editor.saveAiInput('inputTypeDescription')
                                }
                                className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-[30px] flex items-center justify-center bg-black rounded"
                                aria-label="Save input description"
                            >
                                <svg
                                    className="w-4 h-4"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="white"
                                >
                                    <path
                                        d="M5 13l4 4L19 7"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                            </button>
                        </div>
                    </div>
                )}

                {children}
            </div>
        </div>
    );
}
