import { TitleBar } from './TitleBar';
import { PlayerControls } from './PlayerControls';
import { FeedbackButtons } from './FeedbackButtons';
import { StepsList, StepData } from './StepsList';
import { StepForm } from './StepForm';
import { PermissionsPanel } from './PermissionsPanel';
import { Step } from './Step';
import { FinalSaveScreen } from './FinalSaveScreen';
import { useState, useEffect, useRef } from 'react';
import {
    deleteRecording,
    vote,
    startStepEditing,
    cancelStepEditing,
    startValidation,
    markValidationCompleted,
    addNotificationAction,
    StorageUtil,
    recordUserClickData,
    matchNode,
    getCurrentPlayItem,
    updateRecording as updateRecordingService,
    updateRecordClicks,
    updateSequnceIndex as updateSequenceIndexService,
    getObjData,
    getVoteRecord,
    fetchStatuses,
    getClickedNodeLabel,
    isHighlightNode,
    saveStepChanges,
    validateStepNameWithProfanity,
    setSelectedRecordingDetails as setReduxSelectedRecordingDetails,
    CONFIG,
} from '@udan/digital-assistant-sdk';
import type {
    ApiResponse,
    SequenceList,
    SequenceVote,
    StatusRecord,
} from '@udan/digital-assistant-sdk';
import { getUserId } from '@udan/digital-assistant-sdk';
import {
    readAdditionalParams,
    sdkRecordId,
    type AdditionalParams,
    type PanelConfig,
    type Recording,
    type RecordedStep,
    type SequenceFormAlerts,
    type SequenceFormErrors,
    type SequenceLabel,
    type StepEditData,
    type StepMeta,
} from '../features/sequence/recording';
import { off, on, trigger } from '../util/events';
import { translate } from '../util/translation';
import { generateShareUrl } from '../util';
import { removeToolTip } from '../util/addToolTip';
import { addNotification } from '../util/addNotification';
import { coreSDK as DigitalAssistantCoreSDK } from '../services/coreSDK';
import { describeError } from '../util/describeError';
import { PANEL_EVENT } from '../messaging/contract';

interface RecordingDetailProps {
    title?: string;
    onBack?: () => void;
    onShare?: () => void;
    onDelete?: () => void;
    data?: Recording;
    showLoader?: (show: boolean) => void;
    config?: PanelConfig;
    playHandler?: (status: string) => void;
    isPlaying?: string;
    cancelHandler?: (forceRefresh?: boolean) => void;
    refetchSearch?: (trigger?: string) => void;
    visible?: boolean;
}

type PlayStatus = '' | 'playing' | 'paused' | 'completed';

// The early returns live in this thin wrapper, so the hooks of `RecordingDetailBody` run in the same
// order on each render (a hook after a conditional return breaks the rules of hooks). The body is keyed by
// the recording id: another recording in the same place starts fresh (its vote and other state stay apart).
export function RecordingDetail(props: RecordingDetailProps) {
    if (!props.data) return null;
    if (props.visible === false) return null;
    return (
        <RecordingDetailBody key={props.data.id} {...props} data={props.data} />
    );
}

function RecordingDetailBody(
    props: RecordingDetailProps & { data: Recording },
) {
    const {
        title,
        onBack,
        onShare,
        onDelete,
        data,
        showLoader,
        config,
        playHandler,
        isPlaying,
        cancelHandler,
        refetchSearch,
        visible,
    } = props;

    const [selectedRecordingDetails, setSelectedRecordingDetails] =
        useState<Recording>(data);
    const [userId, setUserId] = useState<string | null>(null);
    const [playStatus, setPlayStatus] = useState<PlayStatus>('');
    const [userVote, setUserVote] = useState<SequenceVote>({
        upvote: 0,
        downvote: 0,
    });

    // Missing Feature State
    const [isEditingLabels, setIsEditingLabels] = useState(false);
    const [labels, setLabels] = useState<SequenceLabel[]>([]);
    const [name, setName] = useState('');
    const [inputError, setInputError] = useState<SequenceFormErrors>({});
    const [inputAlert, setInputAlert] = useState<SequenceFormAlerts>({});
    const [checkingProfanity, setCheckingProfanity] = useState(false);
    const [slowPlayback, setSlowPlayback] = useState(false);
    const [delayPlaybackTime, setDelayPlaybackTime] = useState<number | string>(
        1,
    );
    const [savingError, setSavingError] = useState(false);
    const [disableForm, setDisableForm] = useState(false);
    const [advBtnShow, setAdvBtnShow] = useState(false);
    const [tmpPermissionsObj, setTmpPermissionsObj] =
        useState<AdditionalParams>({});
    const [statusOptions, setStatusOptions] = useState<StatusRecord[]>([]);
    // The name the label editor opened with, to tell whether the user changed it.
    const editorStartNameRef = useRef('');
    // Set when a vote succeeds: a stored vote that answers after it is out of date.
    const hasVotedRef = useRef(false);

    // SDK State
    const [sdkState, setSdkState] = useState(
        DigitalAssistantCoreSDK.getState(),
    );
    const [editRecording, setEditRecording] = useState(false);
    const [editingStepIndex, setEditingStepIndex] = useState<number | null>(
        null,
    );
    const [steps, setSteps] = useState<StepData[]>([]);

    // Initialize data and user
    useEffect(() => {
        (async () => {
            setUserId(await getUserId());
            if (selectedRecordingDetails) {
                try {
                    const userRecord = await getVoteRecord({
                        id: selectedRecordingDetails.id,
                    });
                    if (userRecord && !hasVotedRef.current) {
                        setUserVote(userRecord);
                    }
                } catch (e) {
                    console.error(
                        'Error reading the vote record:',
                        describeError(e),
                    );
                }
                checkStatus();
            }
        })();

        // Reflect playing state in UI if RECORDING_IS_PLAYING was set for this specific recording
        const storedPlayStatus = StorageUtil.getFromStore(
            CONFIG.RECORDING_IS_PLAYING,
            true,
        );
        const storedRecording = StorageUtil.getFromStore(
            CONFIG.SELECTED_RECORDING,
            false,
        );
        if (storedPlayStatus === 'on' && storedRecording?.id === data?.id) {
            setPlayStatus('playing');
        }
    }, []);

    useEffect(() => {
        if (data && data.id !== selectedRecordingDetails?.id) {
            setSelectedRecordingDetails(data);
        }
    }, [data, selectedRecordingDetails?.id]);

    // SDK Subscription
    useEffect(() => {
        const unsubscribe = DigitalAssistantCoreSDK.subscribe((newState) => {
            setSdkState(newState);
        });
        return unsubscribe;
    }, []);

    const editableStepFormState = sdkState.editableStepForm;
    const editingWorkflow = editableStepFormState?.editingWorkflow;

    useEffect(() => {
        if (
            editingWorkflow?.isEditing &&
            editableStepFormState?.currentEditingIndex != null
        ) {
            setEditRecording(true);
            setEditingStepIndex(editableStepFormState.currentEditingIndex);
        } else if (!editingWorkflow?.isEditing) {
            setEditingStepIndex(null);
        }
    }, [
        editingWorkflow?.isEditing,
        editableStepFormState?.currentEditingIndex,
    ]);

    // Sync selectedRecordingDetails from SDK Redux store (Source of Truth during Playback)
    useEffect(() => {
        if (
            sdkState.recording?.selectedRecordingDetails &&
            sdkState.recording.selectedRecordingDetails.id === data?.id
        ) {
            setSelectedRecordingDetails(
                sdkState.recording.selectedRecordingDetails as Recording,
            );
        }
    }, [sdkState.recording?.selectedRecordingDetails]);

    // No longer needed: initialization is handled by PlaybackService in SDK

    // The listeners below are registered once; they read the latest config and `backNav` through refs,
    // so a config change or a new recording after the first render is not ignored.
    const configRef = useRef(config);
    configRef.current = config;
    const backNavRef = useRef<
        (forceRefresh?: boolean, openPanel?: boolean) => Promise<void>
    >(async () => {});

    useEffect(() => {
        const handleBackNavEvent = () => backNavRef.current();
        const handlePauseEvent = () => setPlayStatus('paused');
        const handlePlayStartedEvent = () => setPlayStatus('playing');
        const handlePlayCompletedEvent = () => {
            setPlayStatus('completed');
            // If enableHidePanelAfterCompletion is true, navigate back without opening the panel
            if (configRef.current?.enableHidePanelAfterCompletion) {
                backNavRef.current(false, false);
            } else {
                trigger('openPanel', { action: 'openPanel' });
            }
        };

        on('BackToSearchResults', handleBackNavEvent);
        on('PausePlay', handlePauseEvent);
        on('ContinuePlay', handlePlayStartedEvent);
        on(PANEL_EVENT.PLAYBACK_COMPLETED, handlePlayCompletedEvent);

        return () => {
            off('BackToSearchResults', handleBackNavEvent);
            off('PausePlay', handlePauseEvent);
            off('ContinuePlay', handlePlayStartedEvent);
            off(PANEL_EVENT.PLAYBACK_COMPLETED, handlePlayCompletedEvent);
        };
    }, []);

    // Update steps when data changes
    useEffect(() => {
        console.log(
            'RecordingDetail: Updating steps based on selectedRecordingDetails',
            selectedRecordingDetails.userclicknodesSet.map((n) => n.status),
        );
        const newSteps = selectedRecordingDetails.userclicknodesSet.map(
            (node) => {
                const objData = getObjData(node.objectdata);
                const meta: StepMeta = objData?.meta ?? {};
                return {
                    title:
                        getClickedNodeLabel(node) ||
                        meta.label ||
                        node.label ||
                        'Step',
                    delay: meta.slowPlaybackTime,
                    type: isHighlightNode(objData) ? 'Highlight' : 'Link',
                    tooltip: meta.tooltipInfo,
                    completed: node.status === 'completed',
                    failed: false,
                };
            },
        );
        setSteps(newSteps);
        checkStatus();
    }, [selectedRecordingDetails]);

    // -- LOGIC HELPER FUNCTIONS --

    const checkStatus = () => {
        let count = 0;
        if (selectedRecordingDetails?.userclicknodesSet) {
            for (
                let i = 0;
                i < selectedRecordingDetails.userclicknodesSet.length;
                i++
            ) {
                if (
                    selectedRecordingDetails.userclicknodesSet[i].status ===
                    'completed'
                ) {
                    count++;
                }
            }
            if (count === selectedRecordingDetails.userclicknodesSet.length) {
                setPlayStatus('completed');
            }
        }
    };

    const updateStatus = async (index: number) => {
        const updatedNodes = selectedRecordingDetails.userclicknodesSet.map(
            (node, i) => {
                if (i === index) {
                    return { ...node, status: 'completed' };
                }
                return node;
            },
        );

        const updatedDetails = {
            ...selectedRecordingDetails,
            userclicknodesSet: updatedNodes,
        };

        StorageUtil.setToStore(
            updatedDetails,
            CONFIG.SELECTED_RECORDING,
            false,
        );
        setSelectedRecordingDetails(updatedDetails);
    };

    const resetStatus = () => {
        if (!selectedRecordingDetails?.userclicknodesSet) return true;

        const updatedNodes = selectedRecordingDetails.userclicknodesSet.map(
            (node) => {
                if (node.status) {
                    // Use destructuring to create a new object without 'status'
                    // This is safer than 'delete' when working with potentially frozen objects
                    const { status, ...nodeWithoutStatus } = node;
                    return nodeWithoutStatus;
                }
                return node;
            },
        );

        const updatedRecordingDetails = {
            ...selectedRecordingDetails,
            userclicknodesSet: updatedNodes,
        };

        StorageUtil.setToStore(
            updatedRecordingDetails,
            CONFIG.SELECTED_RECORDING,
            false,
        );
        setSelectedRecordingDetails(updatedRecordingDetails);

        if (playStatus !== 'playing') {
            setUserVote({ upvote: 0, downvote: 0 });
        }
        return true;
    };

    // -- HANDLERS --

    const backNav = async (forceRefresh = false, openPanel = true) => {
        recordUserClickData(
            'backToSearchResults',
            '',
            sdkRecordId(selectedRecordingDetails?.id),
        );
        if (openPanel) {
            trigger('openPanel', { action: 'openPanel' });
        }
        StorageUtil.setToStore('off', CONFIG.RECORDING_IS_PLAYING, true);
        // Clear Redux store so next RecordingDetail mount doesn't inherit completed state
        DigitalAssistantCoreSDK.dispatch(
            setReduxSelectedRecordingDetails(null),
        );
        resetStatus();
        removeToolTip();
        setEditRecording(false);
        DigitalAssistantCoreSDK.dispatch(cancelStepEditing());
        if (cancelHandler) cancelHandler(forceRefresh);
        if (onBack) onBack();
    };
    backNavRef.current = backNav;

    const shareUrl = selectedRecordingDetails?.id
        ? generateShareUrl(selectedRecordingDetails.id)
        : window.location.href;

    const handleDeleteClick = async () => {
        if (selectedRecordingDetails?.id) {
            recordUserClickData(
                'delete',
                '',
                sdkRecordId(selectedRecordingDetails.id),
            );
            if (showLoader) showLoader(true);
            await deleteRecording({ id: selectedRecordingDetails.id });
            setTimeout(() => {
                backNav(true);
                if (showLoader) showLoader(false);
                if (refetchSearch) refetchSearch('on'); // refresh list so deleted item disappears
            }, CONFIG.indexInterval);
        }
    };

    // Internal Play Handler to replace missing prop
    const internalPlayHandler = async (status: string) => {
        StorageUtil.setToStore(status, CONFIG.RECORDING_IS_PLAYING, true);
    };

    // Use prop or internal handler
    const handlePlayStatusChange = (status: string) => {
        if (playHandler) {
            playHandler(status);
        } else {
            internalPlayHandler(status);
        }
    };

    const pause = async () => {
        handlePlayStatusChange('off');
        setPlayStatus('paused');
        trigger('PausePlay', { recordingId: selectedRecordingDetails.id });
    };

    const replay = async () => {
        recordUserClickData(
            'replay',
            '',
            sdkRecordId(selectedRecordingDetails.id),
        );
        setPlayStatus('playing');
        if (resetStatus()) {
            trigger('closePanel', { action: 'closePanel' });
            handlePlayStatusChange('on');
            // Trigger SDK orchestration
            trigger('ContinuePlay', { action: 'ContinuePlay' });
        }
    };

    const handleVote = async (type: 'up' | 'down') => {
        if (!selectedRecordingDetails?.id) return;
        let response: ApiResponse<SequenceList> | undefined;
        try {
            response = await vote({ id: selectedRecordingDetails.id }, type);
        } catch (e) {
            // Keep the counts and the user's vote as they were, and tell the user.
            console.error('Error sending vote:', describeError(e));
            addNotification(
                'Error',
                'Failed to record your vote. Please try again.',
                'error',
            );
            return;
        }
        hasVotedRef.current = true;

        // The counts are in `data`; an answer without it leaves them as they are.
        const counts = response?.data;
        const newDetails = { ...selectedRecordingDetails };
        newDetails.upVoteCount = counts?.upVoteCount ?? newDetails.upVoteCount;
        newDetails.downVoteCount =
            counts?.downVoteCount ?? newDetails.downVoteCount;
        setSelectedRecordingDetails(newDetails);

        if (type === 'up') {
            setUserVote({ upvote: 1, downvote: 0 });
            recordUserClickData(
                'upVote',
                '',
                sdkRecordId(selectedRecordingDetails.id),
            );
        } else {
            setUserVote({ upvote: 0, downvote: 1 });
            recordUserClickData(
                'downVote',
                '',
                sdkRecordId(selectedRecordingDetails.id),
            );
        }
    };

    /**
     * @future inlineTitleEdit - changing the name in place is not built; this handler only logs.
     * Names can already be changed through label editing ("Edit labels"); confirm whether inline
     * title edit is still wanted before building it.
     */
    const handleTitleChange = (newTitle: string) => {
        console.log('Title changed to:', newTitle);
        // TODO: Implement title update logic (API call) if needed, similar to updateStatusChange or simple update
    };

    // -- EDITING STEPS --

    // The SDK types `startValidation` without an argument; its reducer takes the recording id.
    const startRecordingValidation = startValidation as (
        recordingId?: SequenceList['id'],
    ) => ReturnType<typeof startValidation>;

    const storeRecording = async (
        data: RecordedStep[],
        enableValidation: boolean = true,
    ) => {
        const updatedRecordingDetails = {
            ...selectedRecordingDetails,
            userclicknodesSet: data,
        };
        setSelectedRecordingDetails(updatedRecordingDetails);
        StorageUtil.setToStore(
            updatedRecordingDetails,
            CONFIG.SELECTED_RECORDING,
            false,
        );
        if (enableValidation) {
            DigitalAssistantCoreSDK.dispatch(
                startRecordingValidation(selectedRecordingDetails.id),
            );
        }
    };

    // -- EDITING STEPS --

    const handleEditStep = (index: number) => {
        if (
            selectedRecordingDetails?.userclicknodesSet &&
            index >= 0 &&
            index < selectedRecordingDetails.userclicknodesSet.length
        ) {
            const item = selectedRecordingDetails.userclicknodesSet[index];
            resetStatus();
            setEditingStepIndex(index);
            DigitalAssistantCoreSDK.dispatch(
                startStepEditing({
                    recordingId: sdkRecordId(selectedRecordingDetails.id),
                    index: index,
                    stepData: JSON.parse(JSON.stringify(item)), // Deep copy for robust backup
                }),
            );
        }
    };

    const handleValidateStep = (_stepData: StepEditData) => {
        if (editingStepIndex !== null && selectedRecordingDetails?.id) {
            resetStatus(); // Clear all step statuses before starting validation playback
            DigitalAssistantCoreSDK.dispatch(
                startRecordingValidation(selectedRecordingDetails.id),
            );
            trigger('closePanel', { action: 'closePanel' });
            handlePlayStatusChange('on');
            // Trigger SDK orchestration
            trigger('ContinuePlay', { action: 'ContinuePlay' });
        }
    };

    const handleSaveEditedStep = async (stepData: StepEditData) => {
        if (
            editingStepIndex !== null &&
            selectedRecordingDetails?.userclicknodesSet
        ) {
            if (showLoader) showLoader(true);
            try {
                const profResult = await validateStepNameWithProfanity(
                    stepData.title,
                    config?.enableProfanity,
                );
                let finalTitle = stepData.title;
                if (profResult.success && profResult.data?.hasProfanity) {
                    finalTitle = profResult.data.cleanedValue;
                    addNotification(
                        'Profanity Detected',
                        'Profanity has been removed from your step name.',
                        'warning',
                    );
                }

                const result = await saveStepChanges({
                    recordData: selectedRecordingDetails.userclicknodesSet,
                    index: editingStepIndex,
                    stepEditValue: finalTitle,
                    isUpdateMode: true, // This is an update to an existing recording
                    tooltipInfo: stepData.tooltip,
                    slowPlaybackTime: stepData.delay,
                    skipDuringPlay: stepData.skipDuringPlay,
                    isPersonal: stepData.personalInformation,
                });

                if (result.success && result.data) {
                    const updatedRecording = {
                        ...selectedRecordingDetails,
                        userclicknodesSet: result.data,
                    };

                    // Synchronize with backend using legacy API sequence
                    const editingStep = result.data[editingStepIndex];
                    if (editingStep) {
                        // Send only essential fields to avoid API failures with large payloads.
                        // Ensure both sessionid and usersessionid are passed for API compatibility.
                        const modifiedData = {
                            id: editingStep.id,
                            clickednodename: editingStep.clickednodename,
                            objectdata: editingStep.objectdata,
                            domain: editingStep.domain,
                            urlpath: editingStep.urlpath,
                            html5: editingStep.html5,
                            clickedpath: editingStep.clickedpath,
                        };
                        await updateRecordClicks(modifiedData);
                        await updateSequenceIndexService(
                            sdkRecordId(selectedRecordingDetails.id),
                        );
                    }

                    // Send full update to API to ensure backend compatibility
                    await updateRecordingService(updatedRecording);

                    setSelectedRecordingDetails(updatedRecording);
                    StorageUtil.setToStore(
                        updatedRecording,
                        CONFIG.SELECTED_RECORDING,
                        false,
                    );

                    // Record this action for analytics
                    recordUserClickData(
                        'editStep',
                        '',
                        sdkRecordId(selectedRecordingDetails.id),
                    );

                    if (refetchSearch) refetchSearch('on');
                    DigitalAssistantCoreSDK.dispatch(
                        addNotificationAction({
                            title: 'Step Saved',
                            description:
                                'Step changes have been saved successfully.',
                            status: 'success',
                        }),
                    );
                }
            } catch (e) {
                console.error('Error saving step:', describeError(e));
                addNotification(
                    'Error',
                    'Failed to save step changes.',
                    'error',
                );
            } finally {
                if (showLoader) showLoader(false);
            }

            setEditingStepIndex(null);
            DigitalAssistantCoreSDK.dispatch(cancelStepEditing());
        }
    };

    const handleCancelEdit = () => {
        // Revert local data if we have original data
        if (
            editingWorkflow?.originalStepData &&
            editableStepFormState?.currentEditingIndex !== null
        ) {
            const originalData = [
                ...selectedRecordingDetails.userclicknodesSet,
            ];
            originalData[editableStepFormState.currentEditingIndex] = {
                ...editingWorkflow.originalStepData,
            };
            storeRecording(originalData, false);
        }
        setEditingStepIndex(null);
        DigitalAssistantCoreSDK.dispatch(cancelStepEditing());
    };

    const handlePlayNode = async (index: number) => {
        if (playStatus === 'playing') return;

        const node = selectedRecordingDetails.userclicknodesSet[index];
        if (!node) return;

        const playItem = {
            index,
            node: node,
            selectedRecordingDetails: selectedRecordingDetails,
        };

        trigger('closePanel', { action: 'closePanel' });
        if (await matchNode(playItem)) {
            updateStatus(index);
        } else {
            recordUserClickData(
                'playBackError',
                '',
                sdkRecordId(selectedRecordingDetails.id),
            );
            trigger('openPanel', { action: 'openPanel' });
        }
    };

    /** @future reportIssue - the Report control is shown as "Coming soon"; this handler is never called until a backend receives reports */
    const handleReport = (issueType: string, description: string) => {
        console.log('Report submitted:', { issueType, description });
        // Add report submission logic
    };

    const getDisplayName = () => {
        if (!selectedRecordingDetails?.name) return title || 'Recording';
        try {
            let names = JSON.parse(selectedRecordingDetails.name);
            if (typeof names[0] === 'object' && 'label' in names[0]) {
                return names[0].label;
            } else {
                return names[0] ? names[0] : 'NA';
            }
        } catch (e) {
            return title || 'Recording';
        }
    };

    // -- MISSING FEATURES IMPLEMENTATION --

    const getAllLabels = (): SequenceLabel[] => {
        try {
            const names = JSON.parse(selectedRecordingDetails?.name || '[]');
            return Array.isArray(names)
                ? names.map((item) => {
                      if (typeof item === 'object' && 'label' in item) {
                          return item;
                      }
                      return { label: String(item), profanity: false };
                  })
                : [];
        } catch (e) {
            return [];
        }
    };

    const startEditing = () => {
        const allLabels = getAllLabels();
        const startName =
            allLabels.length > 0 ? allLabels[0].label : getDisplayName();
        editorStartNameRef.current = startName;
        setName(startName);
        setLabels(allLabels.slice(1));
        setInputError((e) => ({ ...e, name: false }));

        if (selectedRecordingDetails?.additionalParams) {
            setTmpPermissionsObj({
                ...readAdditionalParams(
                    selectedRecordingDetails.additionalParams,
                ),
            });
        }
        // The switch follows the recording on each opening: a delay of 0, or none, opens it off.
        const storedDelay = readAdditionalParams(
            selectedRecordingDetails?.additionalParams,
        ).slowPlaybackTime;
        setSlowPlayback(!!storedDelay);
        if (storedDelay) setDelayPlaybackTime(storedDelay);

        setIsEditingLabels(true);
        setEditRecording(true);
        setAdvBtnShow(true); // default to expanded permissions
    };

    const validateChange = async (value: string) => {
        setName(value);
        if (!value.trim()) {
            setInputError((e) => ({ ...e, name: true }));
            return false;
        }
        setInputAlert((a) => ({ ...a, name: false }));
        setInputError((e) => ({ ...e, name: false }));
        return true;
    };

    const checkProfanityImproved = async (
        keyword: string,
    ): Promise<{ cleaned: string; hasProfanity: boolean }> => {
        if (!config?.enableProfanity)
            return { cleaned: keyword.trim(), hasProfanity: false };
        setCheckingProfanity(true);
        try {
            const result = await validateStepNameWithProfanity(keyword, true);
            if (result.success) {
                return {
                    cleaned: result.data?.cleanedValue || keyword.trim(),
                    hasProfanity: !!result.data?.hasProfanity,
                };
            }
            return { cleaned: keyword.trim(), hasProfanity: false };
        } finally {
            setCheckingProfanity(false);
        }
    };

    const checkMainLabelProfanity = async (value: string) => {
        if (!value.trim()) return;
        const { cleaned, hasProfanity } = await checkProfanityImproved(value);
        if (hasProfanity) {
            setInputAlert((a) => ({ ...a, mainLabelProfanity: true }));
        } else {
            setInputAlert((a) => ({ ...a, mainLabelProfanity: false }));
        }
        setName(cleaned);
        return validateChange(cleaned);
    };

    const onExtraLabelChange = async (index: number, value: string) => {
        const updatedLabels = [...labels];
        updatedLabels[index] = { ...updatedLabels[index], label: value };
        setLabels(updatedLabels);
        if (!value.trim()) {
            setInputError((e) => ({
                ...e,
                [`label${index}`]: { error: true },
            }));
            return false;
        }
        setInputError((e) => ({
            ...e,
            [`label${index}`]: { error: false },
        }));
        return true;
    };

    const checkLabelProfanity = async (index: number, value: string) => {
        if (!value.trim()) return;
        const { cleaned, hasProfanity } = await checkProfanityImproved(value);
        const updatedLabels = [...labels];
        updatedLabels[index] = {
            label: cleaned,
            profanity: hasProfanity,
        };
        setLabels(updatedLabels);
        return onExtraLabelChange(index, cleaned);
    };

    const addLabel = () =>
        setLabels([...labels, { label: '', profanity: false }]);

    const removeLabel = (index: number) => {
        const updated = [...labels];
        updated.splice(index, 1);
        setLabels(updated);
    };

    const handlePermissions = (key: string, value: unknown) => {
        setTmpPermissionsObj((prev) => {
            const updated = { ...prev };
            // A permission that is turned off is saved as `false`: the Server merges `additionalParams`
            // and never removes a key, and it cannot store `null`.
            if (updated[key]) {
                updated[key] = false;
            } else {
                updated[key] = value || true;
            }
            return updated;
        });
    };

    const validateDelayTime = (value: number) => {
        if (!isNaN(value)) {
            setDelayPlaybackTime(value);
        } else {
            setInputError((e) => ({ ...e, slowPlayBackTime: true }));
        }
    };

    const getStepLabel = (item: RecordedStep): string => {
        const objData = getObjData(item?.objectdata);
        return objData?.meta?.displayText || item?.clickednodename || 'Step';
    };

    const handleFinalSave = async () => {
        if (showLoader) showLoader(true);
        setDisableForm(true);

        try {
            // 1. Final Profanity check for main name
            const result = await validateStepNameWithProfanity(
                name,
                config?.enableProfanity,
            );
            // An empty name stops the save. A name above 100 characters stops it only when the user
            // changed it here, so the permissions of a recording with a long name stay editable. The
            // profanity check on blur trims the name, which is not a change.
            const startName = editorStartNameRef.current;
            const isNameChanged =
                name !== startName && name !== startName.trim();
            if (!name.trim() || (name.length > 100 && isNameChanged)) {
                setInputError((e) => ({ ...e, name: true }));
                addNotification(
                    'Validation Error',
                    result.error || 'Sequence name is invalid.',
                    'error',
                );
                return;
            }

            let processedName = name;
            if (result.success && result.data?.hasProfanity) {
                processedName = result.data.cleanedValue;
                addNotification(
                    'Profanity Detected',
                    'Profanity has been removed from sequence name.',
                    'warning',
                );
            }

            // 2. Build label array: [mainName, ...aliases]
            // Fix: Backend expects JSON array of strings, not objects
            const labelValues = [processedName, ...labels.map((l) => l.label)];

            // 3. Merge additional params (permissions + slow playback)
            const mergedParams = { ...tmpPermissionsObj };
            const storedDelay = readAdditionalParams(
                selectedRecordingDetails.additionalParams,
            ).slowPlaybackTime;
            if (config?.enableSlowReplay && slowPlayback) {
                mergedParams.slowPlaybackTime = delayPlaybackTime;
            } else if (storedDelay !== undefined && storedDelay !== null) {
                // The Server never removes a key, so switching the delay off saves 0. Without the
                // control the stored delay stays.
                mergedParams.slowPlaybackTime = config?.enableSlowReplay
                    ? 0
                    : storedDelay;
            } else {
                delete mergedParams.slowPlaybackTime;
            }

            const payload = {
                id: selectedRecordingDetails.id,
                name: JSON.stringify(labelValues),
                additionalParams: mergedParams,
            };

            await updateRecordingService(payload);

            const updatedDetails = {
                ...selectedRecordingDetails,
                ...payload,
            };

            // Update local state and storage
            setSelectedRecordingDetails(updatedDetails);
            StorageUtil.setToStore(
                updatedDetails,
                CONFIG.SELECTED_RECORDING,
                false,
            );
            setIsEditingLabels(false);
            setEditRecording(false);
            if (refetchSearch) refetchSearch('on');
            addNotification(
                translate('labelsUpdated'),
                translate('labelsUpdatedDescription'),
                'success',
            );
        } catch (error) {
            console.error(
                'Failed to save sequence metadata:',
                describeError(error),
            );
            addNotification(
                translate('labelsUpdateError'),
                translate('labelsUpdateDescription'),
                'error',
            );
            setSavingError(true);
        } finally {
            setDisableForm(false);
            if (showLoader) showLoader(false);
        }
    };

    const updateStatusChange = async (newStatus: number) => {
        if (showLoader) showLoader(true);
        try {
            const permissions = { ...tmpPermissionsObj };
            permissions.status = newStatus;
            setTmpPermissionsObj({ ...permissions });

            let currentDetails = selectedRecordingDetails;

            // If not in label-editing mode (where FinalSaveScreen handles final save),
            // we persist individual status changes immediately like the old UI.
            if (!isEditingLabels) {
                const payload = {
                    id: selectedRecordingDetails.id,
                    additionalParams: permissions,
                };
                await updateRecordingService(payload);

                // Update local state
                currentDetails = {
                    ...selectedRecordingDetails,
                    additionalParams: permissions,
                };
            } else {
                // Just update local state for editing session
                currentDetails = {
                    ...selectedRecordingDetails,
                    additionalParams: permissions,
                };
            }

            // Sync state and storage
            setSelectedRecordingDetails(currentDetails);
            StorageUtil.setToStore(
                currentDetails,
                CONFIG.SELECTED_RECORDING,
                false,
            );
        } catch (e) {
            console.error('Error updating status:', describeError(e));
            addNotification('Error', 'Failed to update status.', 'error');
        } finally {
            if (showLoader) showLoader(false);
        }
    };

    // Initialize permissions
    useEffect(() => {
        if (selectedRecordingDetails?.additionalParams) {
            setTmpPermissionsObj({
                ...readAdditionalParams(
                    selectedRecordingDetails.additionalParams,
                ),
            });
        }
    }, [
        selectedRecordingDetails?.id,
        selectedRecordingDetails?.additionalParams,
    ]);

    // Initialize status options
    useEffect(() => {
        if (
            config?.enableStatusSelection &&
            selectedRecordingDetails?.usersessionid === userId
        ) {
            fetchStatuses().then(setStatusOptions);
        }
    }, [
        config?.enableStatusSelection,
        selectedRecordingDetails?.usersessionid,
        userId,
    ]);

    const isOwner =
        !!userId && selectedRecordingDetails?.usersessionid === userId;

    const toggleEditMode = () => {
        if (editRecording) {
            // Done — exit edit mode, cancel any in-progress step edit
            setEditRecording(false);
            setIsEditingLabels(false);
            setEditingStepIndex(null);
            DigitalAssistantCoreSDK.dispatch(cancelStepEditing());
        } else {
            setEditRecording(true);
        }
    };

    return (
        <div className="w-full flex flex-col mt-4">
            {/* TitleBar & Label Editor */}
            {!isEditingLabels ? (
                <>
                    <div className="relative">
                        <TitleBar
                            title={getDisplayName()}
                            onBack={() => backNav(false)}
                            onTitleChange={handleTitleChange}
                            onShare={() =>
                                recordUserClickData(
                                    'shareLink',
                                    '',
                                    sdkRecordId(selectedRecordingDetails?.id),
                                )
                            }
                            onDelete={handleDeleteClick}
                            onEdit={
                                isOwner && config?.enableEditingOfRecordings
                                    ? toggleEditMode
                                    : undefined
                            }
                            onEditLabels={
                                isOwner && config?.enableEditingOfRecordings
                                    ? startEditing
                                    : undefined
                            }
                            isOwner={isOwner}
                            isEditing={editRecording}
                            shareUrl={shareUrl}
                        />
                    </div>

                    {/* Player Controls with Feedback Buttons */}
                    <div className="content-stretch flex gap-[10px] items-center px-0 py-[16px] rounded-[4px] w-full">
                        <PlayerControls
                            status={playStatus || 'idle'}
                            onPlay={() => {
                                trigger('closePanel', { action: 'closePanel' });
                                handlePlayStatusChange('on');
                                // Trigger SDK orchestration
                                trigger('ContinuePlay', {
                                    action: 'ContinuePlay',
                                });
                            }}
                            onPause={pause}
                            onReplay={replay}
                            /** @future skipStep - the skip controls are shown as "Coming soon"; this handler is never called until the feature is built */
                            onSkipNext={() => {
                                // trigger next?
                            }}
                        />

                        <div className="flex-1" />

                        <FeedbackButtons
                            isLiked={userVote?.upvote === 1}
                            isDisliked={userVote?.downvote === 1}
                            onLike={() => handleVote('up')}
                            onDislike={() => handleVote('down')}
                            onReport={handleReport}
                        />
                    </div>

                    {/* Steps Section */}
                    <div className="w-full flex flex-col">
                        <h3 className="flex flex-col font-['Raleway',sans-serif] font-semibold h-[33px] justify-center leading-[0] text-[20px] mb-4 text-black">
                            <p className="leading-[normal]">Steps</p>
                        </h3>

                        <div className="flex flex-col gap-3">
                            {steps.map((step, index) => (
                                <div key={index}>
                                    {editingStepIndex === index ? (
                                        <StepForm
                                            mode="editing"
                                            stepNumber={index + 1}
                                            title={step.title}
                                            delay={step.delay}
                                            type={step.type}
                                            tooltip={step.tooltip}
                                            recordData={
                                                selectedRecordingDetails.userclicknodesSet
                                            }
                                            stepIndex={index}
                                            storeRecording={(data) =>
                                                storeRecording(data, false)
                                            }
                                            onSave={handleSaveEditedStep}
                                            onValidate={handleValidateStep}
                                            onCancel={handleCancelEdit}
                                            validationCompleted={
                                                !!editableStepFormState
                                                    ?.editingWorkflow
                                                    ?.validationCompleted
                                            }
                                            validationRequired={
                                                !!editableStepFormState
                                                    ?.editingWorkflow
                                                    ?.validationRequired
                                            }
                                            config={config}
                                        />
                                    ) : (
                                        <Step
                                            title={step.title}
                                            delay={step.delay}
                                            completed={step.completed}
                                            failed={step.failed}
                                            showEditIcon={
                                                editRecording &&
                                                isOwner &&
                                                config?.enableEditingOfRecordings
                                            }
                                            onEdit={() => handleEditStep(index)}
                                            onPlay={() => handlePlayNode(index)}
                                        />
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            ) : (
                <FinalSaveScreen
                    name={name}
                    setName={setName}
                    labels={labels}
                    setLabels={setLabels}
                    inputError={inputError}
                    inputAlert={inputAlert}
                    validateChange={validateChange}
                    checkMainLabelProfanity={checkMainLabelProfanity}
                    onExtraLabelChange={onExtraLabelChange}
                    checkLabelProfanity={checkLabelProfanity}
                    addLabel={addLabel}
                    removeLabel={removeLabel}
                    config={config}
                    advBtnShow={advBtnShow}
                    setAdvBtnShow={setAdvBtnShow}
                    tmpPermissionsObj={tmpPermissionsObj}
                    handlePermissions={handlePermissions}
                    slowPlayback={slowPlayback}
                    setSlowPlayback={setSlowPlayback}
                    delayPlaybackTime={delayPlaybackTime}
                    validateDelayTime={validateDelayTime}
                    onCancel={() => setIsEditingLabels(false)}
                    onSubmit={handleFinalSave}
                    disableForm={disableForm}
                    screenInfoNotAvailable={false}
                    recordData={selectedRecordingDetails.userclicknodesSet}
                    getStepLabel={getStepLabel}
                    savingError={savingError}
                    statusOptions={statusOptions}
                    onStatusChange={updateStatusChange}
                />
            )}
        </div>
    );
}
