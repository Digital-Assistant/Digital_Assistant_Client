/**
 * The step form while a step of an opened recording is edited: the card of the step with all its
 * properties, and the buttons that cancel, validate and save the change.
 */
import { Button } from '../../components/Button';
import { cn } from '../../lib/cn';
import type { PanelConfig } from './recording';
import { StepCard } from './StepCard';
import type { StepEditor } from './useStepEditor';

interface EditingStepViewProps {
    editor: StepEditor;
    stepNumber: number;
    config: PanelConfig;
    /** The form has a Validate button, and Save step waits for the validation. */
    canValidate: boolean;
    validationCompleted?: boolean;
    validationRequired?: boolean;
    onCancel: () => void;
    onClose: () => void;
}

export function EditingStepView({
    editor,
    stepNumber,
    config,
    canValidate,
    validationCompleted,
    validationRequired,
    onCancel,
    onClose,
}: EditingStepViewProps) {
    // Save step is grey and disabled until the validation ran, yellow once it passed, black otherwise.
    const saveWaitsForValidation = canValidate && !validationCompleted;

    return (
        <div className="rounded-[8px] w-full max-h-[90vh] overflow-y-auto">
            <StepCard
                editor={editor}
                mode="editing"
                stepNumber={stepNumber}
                onClose={onClose}
                namePlaceholder="Step Title"
                canEditName
                showSkip
                showType
                showTooltip
                previewTooltip
                showDelay
                showAiInputs={!!config.enableAISearch}
            >
                <div className="flex gap-[10px] mb-3">
                    <Button
                        onClick={onCancel}
                        className="flex-1 bg-[#969696] cursor-pointer transition-opacity duration-200 ease-[ease]"
                    >
                        Cancel
                    </Button>
                    {canValidate && (
                        <Button
                            onClick={editor.validate}
                            disabled={!validationRequired}
                            className={cn(
                                'flex-1 transition-all duration-200 ease-[ease]',
                                validationRequired
                                    ? 'bg-[#2563eb] cursor-pointer opacity-100'
                                    : 'bg-[#9ca3af] cursor-not-allowed opacity-60',
                            )}
                        >
                            Validate
                        </Button>
                    )}
                    <Button
                        onClick={editor.saveStep}
                        disabled={saveWaitsForValidation}
                        className={cn(
                            'flex-1 cursor-pointer font-normal transition-all duration-300 ease-[ease]',
                            saveWaitsForValidation &&
                                'bg-[#9ca3af] cursor-not-allowed opacity-50',
                            validationCompleted &&
                                'bg-[#eab308] text-black font-bold shadow-[0_0_15px_rgba(234,179,8,0.6)]',
                            !saveWaitsForValidation &&
                                !validationCompleted &&
                                'bg-black',
                        )}
                    >
                        Save step
                    </Button>
                </div>
            </StepCard>
        </div>
    );
}
