/**
 * RecordingScreen.tsx
 *
 * Handles the full recording-capture experience:
 *   - Phase "recording": live list of recorded steps from core SDK storage
 *   - Phase "naming"  : sequence name input, alias labels, permissions, submit
 *   - Phase "saving"  : real upload progress via core SDK API calls
 *
 * All data persistence is delegated entirely to @udan/digital-assistant-sdk.
 * No custom save logic is written here.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import {
    getObjData,
    StorageUtil,
    CONFIG,
    recordClicks,
    postRecordSequenceData,
    profanityCheck,
    hasValidScreenInfo,
    UDAErrorLogger,
    fetchDomain,
    finalSaveSequence,
} from '@udan/digital-assistant-sdk';
import {
    getStepLabel,
    type AdditionalParams,
    type PanelConfig,
    type RecordedStep,
    type SequencePayload,
} from '../sequence/recording';
import { useSequenceForm } from '../sequence/useSequenceForm';
import { on, off, trigger } from '../../util/events';
import { translate } from '../../util/translation';
import { addNotification } from '../../util/addNotification';
import { SavingProgress } from './SavingProgress';
import { StepForm } from '../sequence/StepForm';
import { FinalSaveScreen } from '../sequence/FinalSaveScreen';

type RecordPhase = 'recording' | 'naming' | 'saving';

interface RecordingScreenProps {
    /** Kept for backward-compat; no longer triggers stepEditor mode */
    onContainerClick?: () => void;
    /** Called when user cancels — navigates HomePageUser back to idle */
    onCancel: () => void;
    /** Called with "cancel" on cancel, or after successful save */
    recordHandler?: (action: string) => void;
    /** Called after successful save so search results refresh */
    refetchSearch?: (trigger?: string) => void;
    /** Show/hide a loader in the parent */
    showLoader?: (show: boolean) => void;
    /** Global UDA config (enablePermissions, enableSlowReplay, enableProfanity, permissions…) */
    config?: PanelConfig;
}

export function RecordingScreen({
    onCancel,
    recordHandler,
    refetchSearch,
    showLoader,
    config,
}: RecordingScreenProps) {
    // ── Phase ──────────────────────────────────────────────────────────────────
    const [phase, setPhase] = useState<RecordPhase>('recording');

    // ── Recorded data (from core SDK storage) ─────────────────────────────────
    const [recordData, setRecordData] = useState<RecordedStep[]>([]);

    // ── Name, aliases, permissions, status and slow replay ────────────────────
    const form = useSequenceForm({
        config,
        startParams: config?.permissions as AdditionalParams | undefined,
        typingCheck: 'nameRule',
        saveCheck: 'mustPass',
        waitForProfanityCheck: true,
        showCleanedName: true,
        addNewRecordingParams: true,
        overwriteStoredDelay: false,
        canSetStatus: true,
    });

    // ── Saving-phase state ────────────────────────────────────────────────────
    const [savedClickedDataPercent, setSavedClickedDataPercent] = useState(0);

    // ── Screen info validation ────────────────────────────────────────────────
    const [screenInfoNotAvailable, setScreenInfoNotAvailable] = useState(false);

    // ── Load recorded data from core SDK storage ──────────────────────────────
    const loadRecordData = useCallback(() => {
        const stored = StorageUtil.getFromStore(
            CONFIG.RECORDING_SEQUENCE,
            false,
        );
        setRecordData(Array.isArray(stored) ? [...stored] : []);
    }, []);

    useEffect(() => {
        loadRecordData();
    }, [loadRecordData]);

    // Listen for "updateRecordedData" — fired by core SDK on every captured click
    useEffect(() => {
        const handler = () => {
            console.log('UI: Received updateRecordedData event');
            loadRecordData();
        };
        on('updateRecordedData', handler);
        return () => off('updateRecordedData', handler);
    }, [loadRecordData]);

    // Validate screen info on last recorded step
    useEffect(() => {
        if (recordData && recordData.length > 0) {
            const lastNode = getObjData(
                recordData[recordData.length - 1]?.objectdata,
            );
            if (
                lastNode?.node?.nodeInfo &&
                !hasValidScreenInfo(lastNode.node.nodeInfo)
            ) {
                setScreenInfoNotAvailable(true);
            } else {
                setScreenInfoNotAvailable(false);
            }
        }
    }, [recordData]);

    // ── Core SDK storage helper ────────────────────────────────────────────────
    const storeRecording = (data: RecordedStep[]) => {
        setRecordData([...data]);
        StorageUtil.setToStore(data, CONFIG.RECORDING_SEQUENCE, false);
    };

    // ── Cancel ─────────────────────────────────────────────────────────────────
    const cancelRecording = async () => {
        form.reset();
        setSavedClickedDataPercent(0);
        StorageUtil.add([], CONFIG.RECORDING_SEQUENCE, false);
        trigger('updateRecordedData', {});
        if (recordHandler) recordHandler('cancel');
        onCancel();
    };

    // ── Submit recording (core SDK calls only) ─────────────────────────────────
    // Save stays clickable while the name is checked; a second click must not save twice.
    const isSubmittingRef = useRef(false);
    const submitRecording = async () => {
        if (isSubmittingRef.current) return;
        isSubmittingRef.current = true;
        await saveRecording().finally(() => {
            isSubmittingRef.current = false;
        });
    };

    const saveRecording = async () => {
        const savedName = await form.checkNameForSave();
        if (savedName === null) return;

        form.setDisableForm(true);
        setPhase('saving');

        const _payload: SequencePayload = {
            name: form.serializeNames(savedName),
            // The SDK types `domain` as a string; `fetchDomain` types a `null`.
            domain: fetchDomain() as string,
            userclicknodesSet: recordData, // Fix visibility: ensure backend sees all nodes
        };
        const additionalParams = form.buildParams();
        if (Object.keys(additionalParams).length > 0) {
            _payload.additionalParams = additionalParams;
        }

        // ── Per-click save loop and Final save (SDK: finalSaveSequence) ──────────
        try {
            const { response: instance } = await finalSaveSequence(
                _payload,
                recordData,
                (percent) => setSavedClickedDataPercent(percent),
            );

            if (instance) {
                form.setSavingError(false);
                setSavedClickedDataPercent(100);
                addNotification(
                    translate('savedSequence'),
                    translate('savedSequenceDescription'),
                    'success',
                );

                // Wait for indexing interval to ensure search results are updated before redirection.
                // The calls below also run when the panel closes during the wait.
                await new Promise((resolve) =>
                    setTimeout(resolve, CONFIG.indexInterval),
                );

                if (refetchSearch) refetchSearch('on');

                StorageUtil.add(false, CONFIG.RECORDING_SWITCH_KEY, true);
                StorageUtil.add([], CONFIG.RECORDING_SEQUENCE, false);
                trigger('updateRecordedData', {});

                if (recordHandler) recordHandler('cancel');
                onCancel();
            } else {
                throw new Error('Failed to save sequence');
            }
        } catch (error) {
            const message = (error as { message?: string } | null | undefined)
                ?.message;
            UDAErrorLogger.error('Save Sequence Error: ' + message);
            addNotification(
                translate('savedSequenceError'),
                translate('savedSequenceErrorDescription'),
                'error',
            );
            form.setDisableForm(false);
            setPhase('naming');
            form.setSavingError(true);
        }
    };

    // ══════════════════════════════════════════════════════════════════════════
    // PHASE: saving
    // ══════════════════════════════════════════════════════════════════════════
    if (phase === 'saving') {
        return (
            <div className="content-stretch flex flex-col gap-[20px] items-start w-full">
                {/* Header */}
                <div className="content-stretch flex gap-[10px] items-center relative shrink-0 w-full">
                    <div className="relative shrink-0 size-[16px]">
                        <svg
                            className="block size-full"
                            fill="none"
                            viewBox="0 0 16 16"
                        >
                            <circle cx="8" cy="8" fill="#FB2C36" r="8" />
                        </svg>
                    </div>
                    <div className="flex flex-col font-['Raleway',sans-serif] font-semibold justify-center leading-[0] relative shrink-0 text-[#1c1c1e] text-[16px] text-center text-nowrap">
                        <p className="leading-[normal] whitespace-pre">
                            Saving Recording…
                        </p>
                    </div>
                </div>

                {form.fields.savingError && (
                    <div className="w-full bg-red-50 border border-red-300 text-red-700 rounded-[8px] px-4 py-3 text-sm">
                        Some steps failed to save. Please try again.
                    </div>
                )}

                {/* Progress — driven by real API progress, not a timer */}
                <div className="w-full flex flex-col items-center justify-center py-8">
                    <div className="relative w-[200px] h-[200px]">
                        <svg
                            className="absolute inset-0 w-full h-full"
                            fill="none"
                            viewBox="0 0 200 200"
                        >
                            <circle cx="100" cy="100" r="80" fill="#D9D9D9" />
                        </svg>
                        <svg
                            className="absolute inset-0 w-full h-full -rotate-90"
                            fill="none"
                            viewBox="0 0 200 200"
                        >
                            <circle
                                cx="100"
                                cy="100"
                                r="80"
                                fill="none"
                                stroke="black"
                                strokeWidth="20"
                                strokeDasharray={`${(2 * Math.PI * 80 * savedClickedDataPercent) / 100} ${2 * Math.PI * 80}`}
                                strokeLinecap="round"
                                style={{
                                    transition: 'stroke-dasharray 0.3s ease',
                                }}
                            />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center">
                            <p className="font-['Roboto',sans-serif] font-semibold text-[40px] text-black">
                                {Math.round(savedClickedDataPercent)}%
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ══════════════════════════════════════════════════════════════════════════
    // PHASE: naming — sequence name + labels + permissions + submit
    // ══════════════════════════════════════════════════════════════════════════
    if (phase === 'naming') {
        return (
            <FinalSaveScreen
                {...form.fields}
                config={config}
                onCancel={cancelRecording}
                onSubmit={submitRecording}
                screenInfoNotAvailable={screenInfoNotAvailable}
                recordData={recordData}
                getStepLabel={getStepLabel}
            />
        );
    }

    // ══════════════════════════════════════════════════════════════════════════
    // PHASE: recording — live step list + last-step editor
    // ══════════════════════════════════════════════════════════════════════════
    return (
        <div className="content-stretch flex flex-col gap-[20px] items-start w-full">
            {/* Recording Started Header */}
            <div className="content-stretch flex gap-[10px] items-center relative shrink-0 w-full">
                <div className="relative shrink-0 size-[16px]">
                    <svg
                        className="block size-full"
                        fill="none"
                        viewBox="0 0 16 16"
                    >
                        <circle cx="8" cy="8" fill="#FB2C36" r="8" />
                    </svg>
                </div>
                <div className="flex flex-col font-['Raleway',sans-serif] font-semibold justify-center leading-[0] relative shrink-0 text-[#1c1c1e] text-[16px] text-center text-nowrap">
                    <p className="leading-[normal] whitespace-pre">
                        Recording Sequence
                    </p>
                </div>
            </div>

            {/* Steps captured so far */}
            {recordData.length === 0 ? (
                /* Placeholder — SDK will populate this as user clicks around */
                <div className="basis-0 bg-[#f2f2f2] content-stretch flex grow items-center justify-center min-h-[300px] relative rounded-[8px] shrink-0 w-full">
                    <div
                        aria-hidden="true"
                        className="absolute border border-[#cccccc] border-solid inset-0 pointer-events-none rounded-[8px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)]"
                    />
                    <div className="flex flex-col font-['Raleway',sans-serif] font-semibold justify-center leading-[0] relative shrink-0 text-[#1c1c1e] text-[16px] text-center max-w-[296px]">
                        <p className="leading-[normal]">
                            Navigate and click through the website to capture
                            steps here
                        </p>
                    </div>
                </div>
            ) : (
                <div className="w-full flex flex-col gap-3">
                    {/* Completed steps (all except last) — read-only */}
                    {/* {recordData.slice(0, -1).map((item, index) => (
            <div
              key={`step-completed-${index}`}
              className="bg-white content-stretch flex gap-[10px] h-[44px] items-center px-[10px] rounded-[8px] border border-[#e0e0e0]"
            >
              <span className="font-['Raleway',sans-serif] text-[14px] text-[#1c1c1e]">
                {index + 1}. {getStepLabel(item)}
              </span>
            </div>
          ))} */}

                    {/* Last step — shown in StepEditor for properties editing */}
                    <StepForm
                        mode="recording"
                        onClose={() => {
                            /* staying in recording phase */
                        }}
                        stepNumber={recordData.length}
                        completedSteps={recordData
                            .slice(0, -1)
                            .map((item, i) => ({
                                number: i + 1,
                                title: getStepLabel(item),
                            }))}
                        recordData={recordData}
                        stepIndex={recordData.length - 1}
                        storeRecording={storeRecording}
                        sequenceName={form.fields.name}
                        sequenceLabels={form.fields.labels}
                        permissionsConfig={config?.permissions}
                        tmpPermissions={form.fields.tmpPermissionsObj}
                        onPermissionsChange={form.fields.handlePermissions}
                        config={config}
                        onFinalSave={(data) => {
                            setPhase('naming');
                        }}
                        onCancel={cancelRecording}
                    />
                </div>
            )}
            <br />
        </div>
    );
}
