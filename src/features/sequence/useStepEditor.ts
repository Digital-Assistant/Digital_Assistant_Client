/**
 * The state and the actions of the step form, for one step of a recording: its name, type, tooltip,
 * replay delay, skip and personal-data marks and AI inputs. `StepForm` gives it its props and shows
 * the result in the recording view or the editing view.
 *
 * The fields belong to one step, named by its key (place and id). Another key loads the fields from
 * that step; new content under the same key leaves them as they are. A change is kept only for the
 * step it was made for. In editing mode, each change of a field writes the draft of the step to the
 * SDK; loading a step does not.
 *
 * A name check answers late. Its result is written to the steps as they are then. The form can be
 * gone by then, closed or only hidden with the panel: the stored steps and the SDK's editing state
 * tell which.
 */
import {
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import {
    getObjData,
    CONFIG,
    setSelectedRecordingDetails,
    StorageUtil,
    toggleSkipDuringPlay,
    togglePersonalInfo,
    updateTooltipMetadata,
    updateStepType,
    saveStepChanges,
    updateStepNameService,
    updateCustomMetadataService,
    isHighlightNode,
    fetchHtmlFormElements,
    validateStepNameWithProfanity,
    startValidation,
    updateDraftChanges,
} from '@udan/digital-assistant-sdk';
import type { RecordedElementSelection } from '@udan/digital-assistant-sdk';
import type {
    AdditionalParams,
    PanelConfig,
    RecordedStep,
    SequenceLabel,
    StepEditData,
    StepMeta,
} from './recording';
import { readSelectedRecording, storeSelectedRecording } from './selection';
import { coreSDK as DigitalAssistantCoreSDK } from '../../services/coreSDK';
import { addNotification } from '../../util/addNotification';
import { trigger } from '../../util/events';

export interface StepEditorOptions {
    mode: 'recording' | 'editing';
    stepNumber: number;
    title?: string;
    delay?: string | number;
    type?: string;
    tooltip?: string;
    recordData: RecordedStep[];
    stepIndex: number;
    storeRecording?: (data: RecordedStep[]) => void;
    config: PanelConfig;

    // Editing mode
    onSave?: (stepData: StepEditData) => void;
    onValidate?: (stepData: StepEditData) => void;

    // Recording mode
    onSaveStep?: (stepData: StepEditData) => void; // alias for onSave in recording
    onFinalSave?: (data: {
        name: string;
        labels: string[];
        additionalParams: AdditionalParams;
    }) => void;
    sequenceName: string;
    sequenceLabels: SequenceLabel[];
    tmpPermissions: AdditionalParams;
}

/** What the user can change of a step. */
interface StepFields {
    homeValue: string;
    selectedType: string;
    tooltipValue: string;
    enableSlowReplay: boolean;
    delaySeconds: string;
    skipDuringPlay: boolean;
    personalInformation: boolean;
    inputTypeValue: string;
    inputTypeDescription: string;
}

/** An entry of the step type list. */
interface TypeOption {
    value: string;
    text?: string;
}

interface StepState {
    /** The step that the fields belong to. */
    key: string;
    fields: StepFields;
    typeOptions: TypeOption[];
    /** A field changed since the step was loaded. */
    edited: boolean;
}

/** The props that a step is loaded with, besides its own content. */
type StepDefaults = Pick<
    StepEditorOptions,
    'mode' | 'title' | 'delay' | 'type' | 'tooltip'
>;

const noElement = (): RecordedElementSelection => ({
    inputElement: '',
    inputType: '',
    displayName: 'Please Select',
    systemTag: '',
});

/** The fields before any step is there. */
function emptyState({ title, delay, type, tooltip }: StepDefaults): StepState {
    return {
        key: '',
        fields: {
            homeValue: title || '',
            selectedType: type || 'Link',
            tooltipValue: tooltip || '',
            enableSlowReplay: !!delay,
            delaySeconds: delay?.toString() || '3',
            skipDuringPlay: false,
            personalInformation: false,
            inputTypeValue: '',
            inputTypeDescription: '',
        },
        typeOptions: [],
        edited: false,
    };
}

/**
 * The state for the step under `key`. With no step there, the fields stay as they are. A step with no
 * delay turns slow replay off and keeps the seconds that the field shows.
 */
function loadStep(
    key: string,
    step: RecordedStep | undefined,
    { mode, title, delay, type, tooltip }: StepDefaults,
    previous: StepState,
): StepState {
    if (!step) return { ...previous, key, edited: false };

    const node = getObjData(step.objectdata);
    const meta: StepMeta = node?.meta ?? {};
    const delayValue = String(meta.slowPlaybackTime || delay || '');

    const selectedElement = meta.selectedElement || noElement();
    const typeOptions: TypeOption[] = [];
    if (selectedElement.inputElement === '') {
        typeOptions.push({
            value: JSON.stringify(selectedElement),
            text: selectedElement.displayName,
        });
    }
    for (const htmlFormElement of fetchHtmlFormElements()) {
        typeOptions.push({
            value: JSON.stringify(htmlFormElement),
            text: htmlFormElement.displayName,
        });
    }
    if (mode === 'editing' && typeOptions.length <= 1) {
        if (!typeOptions.find((o) => o.text === 'Link'))
            typeOptions.push({ value: 'Link', text: 'Link' });
        if (!typeOptions.find((o) => o.text === 'High Light'))
            typeOptions.push({ value: 'Highlight', text: 'High Light' });
    }

    const isHighlight = isHighlightNode(node);
    const matchedOption = typeOptions.find((option) => {
        try {
            const value = JSON.parse(option.value);
            if (isHighlight && value.systemTag === 'highlight') return true;
            if (
                selectedElement.systemTag &&
                value.systemTag === selectedElement.systemTag
            )
                return true;
            return selectedElement.displayName === value.displayName;
        } catch {
            return option.value === type;
        }
    });
    let selectedType = type || 'Link';
    if (matchedOption) selectedType = matchedOption.value;
    else if (isHighlight || type === 'Highlight') selectedType = 'Highlight';

    return {
        key,
        fields: {
            homeValue: meta.displayText || step.clickednodename || title || '',
            selectedType,
            tooltipValue: meta.tooltipInfo || tooltip || '',
            enableSlowReplay: !!delayValue,
            delaySeconds: delayValue || previous.fields.delaySeconds,
            skipDuringPlay: !!meta.skipDuringPlay,
            personalInformation: !!meta.isPersonal,
            inputTypeValue: meta.inputType || '',
            inputTypeDescription: meta.inputTypeDescription || '',
        },
        typeOptions,
        edited: false,
    };
}

/** The step with the fields of the form in it, as the SDK keeps it while the step is edited. */
function buildDraft(step: RecordedStep, fields: StepFields) {
    const currentObjData = getObjData(step.objectdata);
    const currentMeta: StepMeta = currentObjData?.meta || {};
    const { selectedType } = fields;

    let selectedElement: RecordedElementSelection | undefined =
        currentMeta.selectedElement
            ? { ...currentMeta.selectedElement }
            : noElement();

    if (selectedType === 'Highlight') {
        selectedElement.systemTag = 'highlight';
    } else if (selectedType === 'Link') {
        delete selectedElement.systemTag;
        if (Object.keys(selectedElement).length === 0) {
            selectedElement = undefined;
        }
    } else if (selectedType.startsWith('{') && selectedType.endsWith('}')) {
        try {
            const parsed = JSON.parse(selectedType);
            if (parsed.inputElement !== '') {
                selectedElement = parsed;
            }
        } catch (e) {
            console.error('Error parsing selectedType JSON:', e);
        }
    }

    return {
        ...step,
        clickednodename: fields.homeValue,
        objectdata: JSON.stringify({
            ...currentObjData,
            meta: {
                ...currentMeta,
                displayText: fields.homeValue,
                tooltipInfo: fields.tooltipValue,
                slowPlaybackTime: fields.enableSlowReplay
                    ? parseFloat(fields.delaySeconds)
                    : undefined,
                skipDuringPlay: fields.skipDuringPlay,
                isPersonal: fields.personalInformation,
                type: selectedType,
                selectedElement,
                // A cleared AI input is stored as an empty value, as the SDK stores it.
                ...((fields.inputTypeValue || 'inputType' in currentMeta) && {
                    inputType: fields.inputTypeValue,
                }),
                ...((fields.inputTypeDescription ||
                    'inputTypeDescription' in currentMeta) && {
                    inputTypeDescription: fields.inputTypeDescription,
                }),
            },
        }),
    };
}

/**
 * Whether two entries of a step list are the same step. A step has an id once the Server stored it;
 * before that, it is known by the page and the element that were clicked.
 */
function isSameStep(a: RecordedStep, b: RecordedStep): boolean {
    if (a.id !== undefined || b.id !== undefined) return a.id === b.id;
    const element = (step: RecordedStep) =>
        JSON.stringify(getObjData(step.objectdata)?.node);
    return a.urlpath === b.urlpath && element(a) === element(b);
}

/** The steps as they are stored, and how to store them, for a form that is gone. */
function openStoredSteps(mode: StepEditorOptions['mode']) {
    const isRecording = mode === 'recording';
    const stored = isRecording
        ? StorageUtil.getFromStore(CONFIG.RECORDING_SEQUENCE, false)
        : readSelectedRecording();
    const list = isRecording ? stored : stored?.userclicknodesSet;
    const steps: RecordedStep[] = Array.isArray(list) ? list : [];
    const store = (data: RecordedStep[]) => {
        if (isRecording) {
            StorageUtil.setToStore(data, CONFIG.RECORDING_SEQUENCE, false);
            // A recording screen that is open again reads the steps from the storage.
            trigger('updateRecordedData', {});
            return;
        }
        const updated = { ...stored, userclicknodesSet: data };
        storeSelectedRecording(updated);
        DigitalAssistantCoreSDK.dispatch(setSelectedRecordingDetails(updated));
    };
    return { steps, store };
}

/** Whether a picked entry of the type list is the highlight type. */
function isHighlightType(value: string): boolean {
    try {
        return JSON.parse(value).systemTag === 'highlight';
    } catch {
        return value === 'Highlight';
    }
}

export function useStepEditor({
    mode,
    stepNumber,
    title,
    delay,
    type,
    tooltip,
    recordData,
    stepIndex,
    storeRecording,
    config,
    onSave,
    onValidate,
    onSaveStep,
    onFinalSave,
    sequenceName,
    sequenceLabels,
    tmpPermissions,
}: StepEditorOptions) {
    const currentStep = recordData[stepIndex];
    const key = `${stepIndex}:${currentStep?.id}`;
    const defaults: StepDefaults = { mode, title, delay, type, tooltip };

    const [state, setState] = useState(() =>
        loadStep(key, currentStep, defaults, emptyState(defaults)),
    );
    // Reset during the render, so the fields of another step are never shown or written.
    if (state.key !== key)
        setState(loadStep(key, currentStep, defaults, state));

    // View flags. They stay as they are when the form moves to another step.
    const [isEditingName, setIsEditingName] = useState(false);
    const [isEditingTooltip, setIsEditingTooltip] = useState(false);

    const { fields } = state;

    // What this hook was last rendered with, for what runs after a name check.
    const latestRef = useRef({ key, recordData, storeRecording });
    useLayoutEffect(() => {
        latestRef.current = { key, recordData, storeRecording };
    });
    // Whether the form is on the page. It is removed when it is closed, and also while the panel is
    // only hidden. The effect sets it again for React StrictMode, which runs it twice.
    const isOpenRef = useRef(true);
    useEffect(() => {
        isOpenRef.current = true;
        return () => {
            isOpenRef.current = false;
        };
    }, []);

    /**
     * Whether the step of this render is still the one in work. A form on the page tells by what it
     * shows. For a form that is gone, the SDK's state tells: hiding the panel keeps the edit of the
     * step, Cancel and leaving the recording end it.
     */
    const isStillInWork = () => {
        if (isOpenRef.current) return latestRef.current.key === key;
        const form = DigitalAssistantCoreSDK.getState().editableStepForm;
        if (mode !== 'editing' || !form?.editingWorkflow?.isEditing)
            return false;
        const step = openStoredSteps(mode).steps[stepIndex];
        return (
            form.currentEditingIndex === stepIndex &&
            !!step &&
            !!currentStep &&
            isSameStep(step, currentStep)
        );
    };

    /**
     * The latest step list, the place of this render's step in it and how to store the list, or
     * `null` when there is nothing to write to: the step is gone, its edit is over or nothing stores
     * steps. A form that is gone works on the stored steps: a cancelled or saved recording has none.
     */
    const findLatestStep = () => {
        const { recordData: shown, storeRecording: show } = latestRef.current;
        if (!show || !currentStep) return null;
        const isOpen = isOpenRef.current;
        if (!isOpen && mode === 'editing' && !isStillInWork()) return null;
        const { steps, store } = isOpen
            ? { steps: shown, store: show }
            : openStoredSteps(mode);
        const atSamePlace = steps[stepIndex];
        const index =
            atSamePlace && isSameStep(atSamePlace, currentStep)
                ? stepIndex
                : steps.findIndex((step) => isSameStep(step, currentStep));
        return index < 0 ? null : { steps, index, store };
    };

    /** Changes fields of the step that this render shows; a late change for another step is dropped. */
    const change = (patch: Partial<StepFields>) => {
        setState((previous) => {
            if (previous.key !== key) return previous;
            const next = { ...previous.fields, ...patch };
            const names = Object.keys(patch) as (keyof StepFields)[];
            if (names.every((name) => next[name] === previous.fields[name]))
                return previous;
            return { ...previous, fields: next, edited: true };
        });
    };

    const writeDraft = useEffectEvent(() => {
        if (mode !== 'editing' || !currentStep || !state.edited) return;
        DigitalAssistantCoreSDK.dispatch(
            updateDraftChanges(buildDraft(currentStep, state.fields)),
        );
    });
    useEffect(() => {
        writeDraft();
    }, [mode, state]);

    /** Whether there are recorded steps to write to. */
    const canStore = () => !!storeRecording && recordData.length > 0;

    /** In editing mode the SDK has to validate a stored change. */
    const askForValidation = () => {
        if (mode === 'editing')
            DigitalAssistantCoreSDK.dispatch(startValidation());
    };

    // Name check 1 of 3: a failed check stops the save of the name.
    const saveName = async () => {
        const result = await validateStepNameWithProfanity(
            fields.homeValue,
            config?.enableProfanity,
        );
        if (!result.success) {
            addNotification(
                'Validation Error',
                result.error || 'Invalid name',
                'error',
            );
            return;
        }

        let processedValue = fields.homeValue;
        if (result.data?.hasProfanity) {
            processedValue = result.data.cleanedValue;
            change({ homeValue: processedValue });
            addNotification(
                'Profanity Detected',
                'Profanity has been removed from your step name.',
                'warning',
            );
        }

        const isInWork = isStillInWork();
        if (isInWork) setIsEditingName(false);
        const latest = findLatestStep();
        if (latest) {
            latest.store(
                updateStepNameService(
                    latest.steps,
                    latest.index,
                    processedValue,
                ),
            );
            if (isInWork) askForValidation();
        }
    };

    const saveTooltip = () => {
        setIsEditingTooltip(false);
        if (storeRecording && canStore()) {
            const result = updateTooltipMetadata(
                recordData,
                stepIndex,
                fields.tooltipValue,
            );
            if (result.success && result.data) {
                storeRecording(result.data);
                askForValidation();
            }
        }
    };

    // Name check 2 of 3: Validate goes on after a failed check.
    const validate = async () => {
        const result = await validateStepNameWithProfanity(
            fields.homeValue,
            config?.enableProfanity,
        );
        let finalTitle = fields.homeValue;
        if (result.success && result.data?.hasProfanity) {
            finalTitle = result.data.cleanedValue;
            change({ homeValue: finalTitle });
        }

        if (onValidate && isStillInWork()) {
            onValidate({
                title: finalTitle,
                delay: fields.enableSlowReplay
                    ? parseFloat(fields.delaySeconds)
                    : undefined,
                type: fields.selectedType,
                tooltip: fields.tooltipValue,
            });
        }
    };

    const saveStep = async () => {
        const slowPlaybackTime = fields.enableSlowReplay
            ? parseFloat(fields.delaySeconds)
            : undefined;
        const finalData = {
            number: stepNumber,
            title: fields.homeValue,
            type: fields.selectedType,
            tooltip: fields.tooltipValue,
            delay: slowPlaybackTime,
            enableSlowReplay: fields.enableSlowReplay,
            delaySeconds: fields.delaySeconds,
            skipDuringPlay: fields.skipDuringPlay,
            personalInformation: fields.personalInformation,
        };

        if (mode === 'editing' && onSave) {
            onSave(finalData);
        } else if (mode === 'recording' && onSaveStep) {
            onSaveStep(finalData);
        }

        // In recording mode, we still need to save changes to the local draft
        if (mode === 'recording' && canStore()) {
            // Name check 3 of 3: the save of the step goes on after a failed check.
            const profResult = await validateStepNameWithProfanity(
                fields.homeValue,
                config?.enableProfanity,
            );
            let finalHomeValue = fields.homeValue;
            if (profResult.success && profResult.data?.hasProfanity) {
                finalHomeValue = profResult.data.cleanedValue;
                change({ homeValue: finalHomeValue });
            }

            const latest = findLatestStep();
            if (!latest) return;
            const result = await saveStepChanges({
                recordData: latest.steps,
                index: latest.index,
                stepEditValue: finalHomeValue,
                isUpdateMode: false,
                tooltipInfo: fields.tooltipValue,
                slowPlaybackTime,
                skipDuringPlay: fields.skipDuringPlay,
                isPersonal: fields.personalInformation,
            });
            if (result.success && result.data) {
                latest.store(result.data);
            }
        }
    };

    const finishRecording = () => {
        if (onFinalSave) {
            onFinalSave({
                name: sequenceName,
                labels: sequenceLabels
                    .map((l) => l.label)
                    .filter((l) => l.trim() !== ''),
                additionalParams: tmpPermissions,
            });
        }
    };

    const changeType = (value: string) => {
        change({ selectedType: value });
        if (isHighlightType(value)) setIsEditingTooltip(true);
        if (storeRecording && canStore()) {
            storeRecording(updateStepType(recordData, stepIndex, value));
            askForValidation();
        }
    };

    const changeDelay = (value: string) => {
        change({ delaySeconds: value, enableSlowReplay: !!value });
        askForValidation();
    };

    // The label of the skip and personal-data controls asks for a validation; the box does not.
    const toggleSkip = (from: 'box' | 'label') => {
        change({ skipDuringPlay: !fields.skipDuringPlay });
        if (storeRecording && canStore()) {
            storeRecording(toggleSkipDuringPlay(recordData, stepIndex));
            if (from === 'label') askForValidation();
        }
    };

    const togglePersonal = (from: 'box' | 'label') => {
        change({ personalInformation: !fields.personalInformation });
        if (storeRecording && canStore()) {
            storeRecording(togglePersonalInfo(recordData, stepIndex));
            if (from === 'label') askForValidation();
        }
    };

    const saveAiInput = (name: 'inputType' | 'inputTypeDescription') => {
        if (storeRecording && canStore()) {
            storeRecording(
                updateCustomMetadataService(
                    recordData,
                    stepIndex,
                    name,
                    name === 'inputType'
                        ? fields.inputTypeValue
                        : fields.inputTypeDescription,
                ),
            );
            askForValidation();
        }
    };

    return {
        fields,
        typeOptions: state.typeOptions,
        isEditingName,
        isEditingTooltip,
        editName: () => setIsEditingName(true),
        editTooltip: () => setIsEditingTooltip(true),
        setName: (homeValue: string) => change({ homeValue }),
        setTooltip: (tooltipValue: string) => change({ tooltipValue }),
        setInputType: (inputTypeValue: string) => change({ inputTypeValue }),
        setInputTypeDescription: (inputTypeDescription: string) =>
            change({ inputTypeDescription }),
        changeType,
        changeDelay,
        toggleSkip,
        togglePersonal,
        saveName,
        saveTooltip,
        saveAiInput,
        validate,
        saveStep,
        finishRecording,
    };
}

export type StepEditor = ReturnType<typeof useStepEditor>;
