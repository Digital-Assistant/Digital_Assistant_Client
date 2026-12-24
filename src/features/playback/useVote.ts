// The user's vote on one recording: the stored vote that is read on open, and Like and Dislike.
import { useRef, useState } from 'react';
import {
    getVoteRecord,
    recordUserClickData,
    vote,
} from '@udan/digital-assistant-sdk';
import type {
    ApiResponse,
    SequenceList,
    SequenceVote,
} from '@udan/digital-assistant-sdk';
import { sdkRecordId, type Recording } from '../sequence/recording';
import { addNotification } from '../../util/addNotification';
import { describeError } from '../../util/describeError';

export function useVote(
    recording: Recording,
    setRecording: (recording: Recording) => void,
) {
    const [userVote, setUserVote] = useState<SequenceVote>({
        upvote: 0,
        downvote: 0,
    });
    // Set when a vote succeeds: a stored vote that answers after it is out of date.
    const hasVotedRef = useRef(false);

    /** Reads the stored vote. A failed read is logged and does not throw. */
    const loadVote = async () => {
        try {
            const userRecord = await getVoteRecord({ id: recording.id });
            if (userRecord && !hasVotedRef.current) {
                setUserVote(userRecord);
            }
        } catch (e) {
            console.error('Error reading the vote record:', describeError(e));
        }
    };

    const clearVote = () => setUserVote({ upvote: 0, downvote: 0 });

    const handleVote = async (type: 'up' | 'down') => {
        if (!recording?.id) return;
        let response: ApiResponse<SequenceList> | undefined;
        try {
            response = await vote({ id: recording.id }, type);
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
        const newDetails = { ...recording };
        newDetails.upVoteCount = counts?.upVoteCount ?? newDetails.upVoteCount;
        newDetails.downVoteCount =
            counts?.downVoteCount ?? newDetails.downVoteCount;
        setRecording(newDetails);

        if (type === 'up') {
            setUserVote({ upvote: 1, downvote: 0 });
            recordUserClickData('upVote', '', sdkRecordId(recording.id));
        } else {
            setUserVote({ upvote: 0, downvote: 1 });
            recordUserClickData('downVote', '', sdkRecordId(recording.id));
        }
    };

    return { userVote, loadVote, clearVote, handleVote };
}
