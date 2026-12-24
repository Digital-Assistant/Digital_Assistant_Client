// Playback of one opened recording: the play state, the SDK events that change it and the actions
// of the player and the steps.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
    CONFIG,
    matchNode,
    recordUserClickData,
    setSelectedRecordingDetails,
    StorageUtil,
} from '@udan/digital-assistant-sdk';
import {
    sdkRecordId,
    type PanelConfig,
    type Recording,
} from '../sequence/recording';
import { coreSDK as DigitalAssistantCoreSDK } from '../../services/coreSDK';
import { off, on, trigger } from '../../util/events';
import { PANEL_EVENT } from '../../messaging/contract';

export type PlayStatus = '' | 'playing' | 'paused' | 'completed';

// Counts the starts of the player, to tell whether one came while a single step was looked for. It
// is outside the hook: the panel closes for the look, and the player is then started from another
// instance of it or from a card of the list. Each start sends `ContinuePlay`; the module adds this
// one listener when it loads.
let playerStarts = 0;
on('ContinuePlay', () => {
    playerStarts += 1;
});

/**
 * The stored recording if it is the open one of this id, else `null`: leaving a recording stores an
 * empty object. The component cannot tell: it is also removed while the panel is only hidden.
 */
function readOpenRecording(id: Recording['id']): Recording | null {
    const stored = StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false);
    return stored?.userclicknodesSet && stored.id === id ? stored : null;
}

interface PlaybackOptions {
    recording: Recording;
    setRecording: (recording: Recording) => void;
    config?: PanelConfig;
    /** Receives 'on' or 'off' in place of the stored playing flag. */
    playHandler?: (status: string) => void;
    /** Leaves the recording: for the `BackToSearchResults` event and a completed playback. */
    backNav: (forceRefresh?: boolean, openPanel?: boolean) => Promise<void>;
    /** Called when the step statuses are reset and the recording does not play. */
    onReset: () => void;
}

export function usePlayback({
    recording,
    setRecording,
    config,
    playHandler,
    backNav,
    onReset,
}: PlaybackOptions) {
    const [playStatus, setPlayStatus] = useState<PlayStatus>('');
    // The latest recording, for what runs after an await and holds the functions of an older render.
    const recordingRef = useRef(recording);
    useLayoutEffect(() => {
        recordingRef.current = recording;
    }, [recording]);

    /**
     * Reflects the playing state if RECORDING_IS_PLAYING was set for this specific recording. On open,
     * call it before `checkStatus`: completed steps win over the stored flag.
     */
    const restorePlayStatus = () => {
        const storedPlayStatus = StorageUtil.getFromStore(
            CONFIG.RECORDING_IS_PLAYING,
            true,
        );
        const storedRecording = StorageUtil.getFromStore(
            CONFIG.SELECTED_RECORDING,
            false,
        );
        if (storedPlayStatus === 'on' && storedRecording?.id === recording.id) {
            setPlayStatus('playing');
        }
    };

    // The listeners below are registered once; they read the latest config and `backNav` through refs,
    // so a config change or a new recording after the first render is not ignored.
    const configRef = useRef(config);
    configRef.current = config;
    const backNavRef = useRef(backNav);
    backNavRef.current = backNav;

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

    /** Shows the recording as completed when each of its steps is. */
    const checkStatus = () => {
        const latest = recordingRef.current;
        let count = 0;
        if (latest?.userclicknodesSet) {
            for (let i = 0; i < latest.userclicknodesSet.length; i++) {
                if (latest.userclicknodesSet[i].status === 'completed') {
                    count++;
                }
            }
            if (count === latest.userclicknodesSet.length) {
                setPlayStatus('completed');
            }
        }
    };

    /** Marks a step of the stored recording as completed, if that recording is still open. */
    const updateStatus = (index: number) => {
        const latest = readOpenRecording(recording.id);
        if (!latest) return;
        const updatedNodes = latest.userclicknodesSet.map((node, i) => {
            if (i === index) {
                return { ...node, status: 'completed' };
            }
            return node;
        });

        const updatedDetails = {
            ...latest,
            userclicknodesSet: updatedNodes,
        };
        recordingRef.current = updatedDetails;

        StorageUtil.setToStore(
            updatedDetails,
            CONFIG.SELECTED_RECORDING,
            false,
        );
        setRecording(updatedDetails);
        // The SDK's store holds the selected recording too; a panel that opens again reads it.
        DigitalAssistantCoreSDK.dispatch(
            setSelectedRecordingDetails(updatedDetails),
        );
    };

    const resetStatus = () => {
        if (!recording?.userclicknodesSet) return true;

        const updatedNodes = recording.userclicknodesSet.map((node) => {
            if (node.status) {
                // Use destructuring to create a new object without 'status'
                // This is safer than 'delete' when working with potentially frozen objects
                const { status, ...nodeWithoutStatus } = node;
                return nodeWithoutStatus;
            }
            return node;
        });

        const updatedRecordingDetails = {
            ...recording,
            userclicknodesSet: updatedNodes,
        };

        StorageUtil.setToStore(
            updatedRecordingDetails,
            CONFIG.SELECTED_RECORDING,
            false,
        );
        setRecording(updatedRecordingDetails);

        if (playStatus !== 'playing') {
            onReset();
        }
        return true;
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

    const play = () => {
        trigger('closePanel', { action: 'closePanel' });
        handlePlayStatusChange('on');
        // Trigger SDK orchestration
        trigger('ContinuePlay', { action: 'ContinuePlay' });
    };

    const pause = async () => {
        handlePlayStatusChange('off');
        setPlayStatus('paused');
        trigger('PausePlay', { recordingId: recording.id });
    };

    const replay = async () => {
        recordUserClickData('replay', '', sdkRecordId(recording.id));
        setPlayStatus('playing');
        if (resetStatus()) {
            play();
        }
    };

    const playStep = async (index: number) => {
        if (playStatus === 'playing') return;

        const node = recording.userclicknodesSet[index];
        if (!node) return;

        const playItem = {
            index,
            node: node,
            selectedRecordingDetails: recording,
        };

        const startsBefore = playerStarts;
        trigger('closePanel', { action: 'closePanel' });
        if (await matchNode(playItem)) {
            updateStatus(index);
        } else {
            recordUserClickData('playBackError', '', sdkRecordId(recording.id));
            // The panel stays closed if the recording was left or the player started meanwhile.
            if (
                readOpenRecording(recording.id) &&
                startsBefore === playerStarts
            ) {
                trigger('openPanel', { action: 'openPanel' });
            }
        }
    };

    return {
        playStatus,
        play,
        pause,
        replay,
        playStep,
        resetStatus,
        checkStatus,
        restorePlayStatus,
    };
}
