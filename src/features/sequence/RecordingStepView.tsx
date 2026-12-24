/**
 * The step form while a sequence is recorded: the steps so far, the card of the last step with what
 * the config turns on, and the buttons that save the step or finish the recording.
 */
import svgPathsMulti from '../../imports/svg-xxlbqiqnh7';
import { Button } from '../../components/Button';
import type { PanelConfig } from './recording';
import { StepCard } from './StepCard';
import type { StepEditor } from './useStepEditor';

interface RecordingStepViewProps {
    editor: StepEditor;
    stepNumber: number;
    config: PanelConfig;
    completedSteps: Array<{ number: number; title: string }>;
    onCancel: () => void;
    onClose: () => void;
}

export function RecordingStepView({
    editor,
    stepNumber,
    config,
    completedSteps,
    onCancel,
    onClose,
}: RecordingStepViewProps) {
    return (
        <div className="bg-[#f2f2f2] p-3 shadow-[0px_-2px_8px_0px_rgba(0,0,0,0.25),0px_4px_12px_0px_rgba(0,0,0,0.25)] rounded-[8px] w-full max-h-[90vh] overflow-y-auto">
            {completedSteps.length > 0 && (
                <div className="mb-3 space-y-2">
                    {completedSteps.map((step) => (
                        <div
                            key={step.number}
                            className="bg-white content-stretch flex gap-[10px] h-[44px] items-center p-[10px] rounded-[8px]"
                        >
                            <svg
                                className="w-6 h-6 shrink-0"
                                fill="none"
                                preserveAspectRatio="none"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    d={svgPathsMulti.p2de1ad00}
                                    fill="#969696"
                                />
                            </svg>
                            <div className="flex flex-col font-['Raleway',sans-serif] font-semibold justify-center leading-[0] relative shrink-0 text-[#1c1c1e] text-[20px]">
                                <p className="leading-[normal] whitespace-pre">
                                    {step.title}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <StepCard
                editor={editor}
                mode="recording"
                stepNumber={stepNumber}
                onClose={onClose}
                namePlaceholder={stepNumber === 1 ? 'Home' : 'Step Title'}
                canEditName={!!config.enableEditClickedName}
                showSkip={!!config.enableSkipDuringPlay}
                showType={!!config.enableNodeTypeSelection}
                showTooltip={!!config.enableTooltipAddition}
                previewTooltip={false}
                showDelay={!!config.enableSlowReplay}
                showAiInputs={!!config.enableAISearch}
            >
                <div className="flex gap-[10px] mb-3">
                    <Button
                        onClick={onCancel}
                        className="flex-1 bg-[#969696] cursor-pointer transition-opacity duration-200 ease-[ease]"
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={editor.saveStep}
                        className="flex-1 cursor-pointer font-normal transition-all duration-300 ease-[ease] bg-black"
                    >
                        Save step
                    </Button>
                </div>

                <div className="mt-4">
                    <Button
                        onClick={editor.finishRecording}
                        className="w-full bg-black hover:opacity-90 transition-opacity mb-3"
                    >
                        Finish Recording
                    </Button>
                </div>
            </StepCard>
        </div>
    );
}
