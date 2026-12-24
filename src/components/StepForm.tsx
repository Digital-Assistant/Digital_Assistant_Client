import { EditingStepView } from '../features/sequence/EditingStepView';
import { RecordingStepView } from '../features/sequence/RecordingStepView';
import {
    useStepEditor,
    type StepEditorOptions,
} from '../features/sequence/useStepEditor';

/** The props of the step editor, with their defaults here, and those of the views. */
interface StepFormProps extends Omit<
    StepEditorOptions,
    | 'recordData'
    | 'stepIndex'
    | 'config'
    | 'sequenceName'
    | 'sequenceLabels'
    | 'tmpPermissions'
> {
    recordData?: StepEditorOptions['recordData'];
    stepIndex?: number;
    config?: StepEditorOptions['config'];
    sequenceName?: string;
    sequenceLabels?: StepEditorOptions['sequenceLabels'];
    tmpPermissions?: StepEditorOptions['tmpPermissions'];

    onCancel: () => void;
    onClose?: () => void; // alias for onCancel or handled specifically

    // Editing mode props
    validationCompleted?: boolean;
    validationRequired?: boolean;

    // Recording mode props
    completedSteps?: Array<{ number: number; title: string }>;
    permissionsConfig?: object;
    onPermissionsChange?: (key: string, value: unknown) => void;
}

export function StepForm({
    recordData = [],
    stepIndex = 0,
    config = {},
    sequenceName = '',
    sequenceLabels = [],
    tmpPermissions = {},
    onCancel,
    onClose,
    validationCompleted,
    validationRequired,
    completedSteps = [],
    ...props
}: StepFormProps) {
    const editor = useStepEditor({
        ...props,
        recordData,
        stepIndex,
        config,
        sequenceName,
        sequenceLabels,
        tmpPermissions,
    });

    return props.mode === 'recording' ? (
        <RecordingStepView
            editor={editor}
            stepNumber={props.stepNumber}
            config={config}
            completedSteps={completedSteps}
            onCancel={onCancel}
            onClose={onClose || onCancel}
        />
    ) : (
        <EditingStepView
            editor={editor}
            stepNumber={props.stepNumber}
            config={config}
            canValidate={!!props.onValidate}
            validationCompleted={validationCompleted}
            validationRequired={validationRequired}
            onCancel={onCancel}
            onClose={onClose || onCancel}
        />
    );
}
