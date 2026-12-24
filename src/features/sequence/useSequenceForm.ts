/**
 * The form of a recording's name, aliases, permissions, status and replay delay. The recording screen
 * (a new recording) and the label editor (an opened recording) share it; `FinalSaveScreen` shows it.
 * Where the two screens differ, the difference is an option below.
 */
import { useEffect, useRef, useState } from 'react';
import {
    fetchStatuses,
    UDAConsoleLogger,
    validateStepName,
    validateStepNameWithProfanity,
} from '@udan/digital-assistant-sdk';
import type { SequenceList, StatusRecord } from '@udan/digital-assistant-sdk';
import { addNotification } from '../../util/addNotification';
import { describeError } from '../../util/describeError';
import {
    readAdditionalParams,
    type AdditionalParams,
    type PanelConfig,
    type SequenceFormAlerts,
    type SequenceFormErrors,
    type SequenceLabel,
} from './recording';

const MAX_NAME_LENGTH = 100;

/** What a picked status changes besides the form: the opened recording. */
interface StatusTarget {
    /**
     * Also send the status to the Server at once. The label editor sends it with its save, so this is
     * for a status control outside the editor; no screen shows one today.
     */
    saveAtOnce: boolean;
    save: (params: AdditionalParams) => Promise<unknown>;
    /** Keeps the parameters in the opened recording and in the storage. */
    keep: (params: AdditionalParams) => void;
    showLoader?: (show: boolean) => void;
}

interface SequenceFormOptions {
    config?: PanelConfig;
    /** Where the permissions start: those of the config, or the parameters of the opened recording. */
    startParams: SequenceList['additionalParams'];
    /** The check while the user types a name or an alias: the SDK's name rule, or only "not empty". */
    typingCheck: 'nameRule' | 'notEmpty';
    /**
     * The check of the name on save. `mustPass`: any failed check of the SDK stops the save.
     * `emptyOrChangedLong`: only an empty name, or a name above 100 characters that the user changed
     * since `openWith`, stops it; a profanity service that is down does not.
     */
    saveCheck: 'mustPass' | 'emptyOrChangedLong';
    /** Refuse to save while the profanity check of a left field runs. */
    waitForProfanityCheck: boolean;
    /** Put the name that the profanity check cleaned on save back into the field. */
    showCleanedName: boolean;
    /** Add `enableStatus`, and `enableForAllDomains` with `recordedDomain`, for a new recording. */
    addNewRecordingParams: boolean;
    /**
     * When slow replay is off, save 0 over a delay that `startParams` holds (the Server never removes a
     * key), or the stored delay when the host does not show the control. If not set, nothing is added.
     */
    overwriteStoredDelay: boolean;
    /** The user may set a status, so the list is loaded when the host shows the status selection. */
    canSetStatus: boolean;
    /** The opened recording that follows a picked status. If not set, the status stays in the form. */
    statusTarget?: StatusTarget;
}

export function useSequenceForm({
    config,
    startParams,
    typingCheck,
    saveCheck,
    waitForProfanityCheck,
    showCleanedName,
    addNewRecordingParams,
    overwriteStoredDelay,
    canSetStatus,
    statusTarget,
}: SequenceFormOptions) {
    const [name, setName] = useState('');
    const [labels, setLabels] = useState<SequenceLabel[]>([]);
    const [inputError, setInputError] = useState<SequenceFormErrors>({});
    const [inputAlert, setInputAlert] = useState<SequenceFormAlerts>({});
    const [checkingProfanity, setCheckingProfanity] = useState(false);
    const [disableForm, setDisableForm] = useState(false);
    const [savingError, setSavingError] = useState(false);
    const [advBtnShow, setAdvBtnShow] = useState(false);
    const [params, setParams] = useState<AdditionalParams>({});
    const [statusOptions, setStatusOptions] = useState<StatusRecord[]>([]);
    const [slowPlayback, setSlowPlayback] = useState(false);
    const [delayPlaybackTime, setDelayPlaybackTime] = useState<number | string>(
        1,
    );
    // The name that `openWith` set, to tell whether the user changed it.
    const startNameRef = useRef('');

    useEffect(() => {
        if (startParams) setParams({ ...readAdditionalParams(startParams) });
    }, [startParams]);

    const loadStatuses = !!config?.enableStatusSelection && canSetStatus;
    useEffect(() => {
        if (loadStatuses) fetchStatuses().then(setStatusOptions);
    }, [loadStatuses]);

    // ── Open and reset ─────────────────────────────────────────────────────────

    /** Fills the form with the names and `startParams` of an opened recording. */
    const openWith = (
        startName: string,
        aliases: SequenceLabel[],
        { showPermissions }: { showPermissions: boolean },
    ) => {
        startNameRef.current = startName;
        setName(startName);
        setLabels(aliases);
        setInputError((e) => ({ ...e, name: false }));
        const stored = readAdditionalParams(startParams);
        if (startParams) setParams({ ...stored });
        // The switch follows the recording on each opening: a delay of 0, or none, opens it off.
        setSlowPlayback(!!stored.slowPlaybackTime);
        if (stored.slowPlaybackTime) {
            setDelayPlaybackTime(stored.slowPlaybackTime);
        }
        setAdvBtnShow(showPermissions);
    };

    /** Empties the names and the messages; the permissions and the delay stay. */
    const reset = () => {
        setName('');
        setLabels([]);
        setDisableForm(false);
        setInputAlert({});
        setInputError({});
        setSavingError(false);
    };

    // ── Name and aliases ───────────────────────────────────────────────────────

    const isTypedNameValid = (value: string) =>
        typingCheck === 'nameRule'
            ? validateStepName(value).isValid
            : !!value.trim();

    const validateChange = async (value: string) => {
        setName(value);
        if (!isTypedNameValid(value)) {
            setInputError((e) => ({ ...e, name: true }));
            return false;
        }
        setInputAlert((a) => ({ ...a, name: false }));
        setInputError((e) => ({ ...e, name: false }));
        return true;
    };

    const checkProfanity = async (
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
        const { cleaned, hasProfanity } = await checkProfanity(value);
        setInputAlert((a) => ({ ...a, mainLabelProfanity: hasProfanity }));
        return validateChange(cleaned);
    };

    const onExtraLabelChange = async (index: number, value: string) => {
        const updatedLabels = [...labels];
        updatedLabels[index] = { ...updatedLabels[index], label: value };
        setLabels(updatedLabels);
        const isValid = isTypedNameValid(value);
        setInputError((e) => ({
            ...e,
            [`label${index}`]: { error: !isValid },
        }));
        return isValid;
    };

    const checkLabelProfanity = async (index: number, value: string) => {
        if (!value.trim()) return;
        const { cleaned, hasProfanity } = await checkProfanity(value);
        const updatedLabels = [...labels];
        updatedLabels[index] = { label: cleaned, profanity: hasProfanity };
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

    // ── Permissions, delay and status ──────────────────────────────────────────

    const handlePermissions = (key: string, value: unknown) => {
        setParams((prev) => {
            const updated = { ...prev };
            // A permission that is turned off is saved as `false`: the Server merges `additionalParams`
            // and never removes a key, and it cannot store `null`.
            updated[key] = updated[key] ? false : value || true;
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

    const onStatusChange = async (status: number) => {
        if (!statusTarget) {
            setParams((prev) => ({ ...prev, status }));
            return;
        }
        const { saveAtOnce, save, keep, showLoader } = statusTarget;
        if (showLoader) showLoader(true);
        try {
            const updated = { ...params, status };
            setParams(updated);
            if (saveAtOnce) await save(updated);
            keep(updated);
        } catch (e) {
            console.error('Error updating status:', describeError(e));
            addNotification('Error', 'Failed to update status.', 'error');
        } finally {
            if (showLoader) showLoader(false);
        }
    };

    // ── Save ───────────────────────────────────────────────────────────────────

    const isRefusedOnSave = (isCheckPassed: boolean) => {
        if (saveCheck === 'mustPass') return !isCheckPassed;
        // The profanity check on blur trims the name, which is not a change by the user. A recording with
        // a long name stays editable as long as the name is the same.
        const startName = startNameRef.current;
        const isChanged = name !== startName && name !== startName.trim();
        return !name.trim() || (name.length > MAX_NAME_LENGTH && isChanged);
    };

    /** Checks the name for a save. Returns the name to save, or `null` when the save has to stop. */
    const checkNameForSave = async (): Promise<string | null> => {
        if (waitForProfanityCheck && checkingProfanity) {
            addNotification(
                'Wait',
                'Please wait for profanity check to complete',
                'warning',
            );
            return null;
        }
        const result = await validateStepNameWithProfanity(
            name,
            config?.enableProfanity,
        );
        if (isRefusedOnSave(result.success)) {
            setInputError((e) => ({ ...e, name: true }));
            if (saveCheck === 'mustPass') {
                UDAConsoleLogger.info(
                    'Submission blocked: Name validation failed - ' +
                        result.error,
                    1,
                );
            }
            addNotification(
                'Validation Error',
                result.error || 'Sequence name is invalid.',
                'error',
            );
            return null;
        }
        if (!result.success || !result.data?.hasProfanity) return name;
        if (showCleanedName) setName(result.data.cleanedValue);
        addNotification(
            'Profanity Detected',
            'Profanity has been removed from sequence name.',
            'warning',
        );
        return result.data.cleanedValue;
    };

    /** The `name` of a recording as the Server stores it: a JSON list of the name and the aliases. */
    const serializeNames = (mainName: string) =>
        JSON.stringify([mainName, ...labels.map((l) => l.label)]);

    /** The parameters to save: the permissions, the status and the replay delay. */
    const buildParams = (): AdditionalParams => {
        let merged = { ...params };
        if (addNewRecordingParams) {
            if (config?.enableStatusSelection && !('status' in merged)) {
                merged.enableStatus = 1;
            }
            if (window.UDAGlobalConfig?.enableForAllDomains) {
                merged = {
                    enableForAllDomains: true,
                    recordedDomain: window.location.host,
                    ...merged,
                };
            }
        }
        if (config?.enableSlowReplay && slowPlayback) {
            merged.slowPlaybackTime = delayPlaybackTime;
        } else if (overwriteStoredDelay) {
            const storedDelay =
                readAdditionalParams(startParams).slowPlaybackTime;
            if (storedDelay !== undefined && storedDelay !== null) {
                merged.slowPlaybackTime = config?.enableSlowReplay
                    ? 0
                    : storedDelay;
            } else {
                delete merged.slowPlaybackTime;
            }
        }
        return merged;
    };

    return {
        /** The props of `FinalSaveScreen` that the form owns. */
        fields: {
            name,
            setName,
            labels,
            setLabels,
            inputError,
            inputAlert,
            validateChange,
            checkMainLabelProfanity,
            onExtraLabelChange,
            checkLabelProfanity,
            addLabel,
            removeLabel,
            advBtnShow,
            setAdvBtnShow,
            tmpPermissionsObj: params,
            handlePermissions,
            slowPlayback,
            setSlowPlayback,
            delayPlaybackTime,
            validateDelayTime,
            disableForm,
            savingError,
            statusOptions,
            onStatusChange,
        },
        openWith,
        reset,
        checkNameForSave,
        serializeNames,
        buildParams,
        setDisableForm,
        setSavingError,
    };
}
