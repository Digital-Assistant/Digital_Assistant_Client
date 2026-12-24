// Voice search: the browser's speech recognition in the chosen language. A recognised phrase is
// searched once, in English when the language is another one.
import { useEffect, useRef, useState } from 'react';
import { coreSDK } from '../../services/coreSDK';
import { describeError } from '../../util/describeError';

// Read once, when the module loads; a browser without speech recognition has none.
const UDAVoiceRecognition = window.webkitSpeechRecognition;

export interface VoiceSearch {
    isMicActive: boolean;
    /** Starts listening, or stops it. */
    toggleMic: () => void;
    selectedLanguage: string;
    setSelectedLanguage: (code: string) => void;
}

/**
 * `onTranscript` gets the text as heard, before the translation. A new `onTranscript`,
 * `onSearchChange` or language replaces the recogniser, so pass functions that keep their identity.
 */
export function useVoiceSearch(
    onTranscript: (transcript: string) => void,
    onSearchChange?: (display: string, query: string) => void,
): VoiceSearch {
    const [isMicActive, setIsMicActive] = useState(false);
    const [selectedLanguage, setSelectedLanguage] = useState('en-US'); // Default to English US
    const recognition = useRef<UDASpeechRecognition | null>(null);

    useEffect(() => {
        if (UDAVoiceRecognition) {
            const instance = new UDAVoiceRecognition();
            recognition.current = instance;
            instance.lang = selectedLanguage; // Use selected language
            instance.continuous = false; // Ensure single results
            instance.interimResults = false;

            let hasProcessedResult = false;

            instance.onstart = function () {
                setIsMicActive(true);
                hasProcessedResult = false;
            };

            instance.onerror = function (event) {
                if (event.error === 'no-speech') {
                    // alert("No speech was detected. Try again.");
                }
                setIsMicActive(false);
                instance.stop();
            };

            instance.onresult = async function (event) {
                if (event.results.length > 0 && !hasProcessedResult) {
                    hasProcessedResult = true; // Prevent double firing
                    const current = event.resultIndex;
                    const transcript = event.results[current][0].transcript;
                    setIsMicActive(false);
                    instance.stop();

                    // Show the spoken text at once
                    onTranscript(transcript);

                    // Translation Logic
                    let queryText = transcript;

                    if (selectedLanguage !== 'en-US') {
                        try {
                            // Translate to English for search
                            queryText = await coreSDK
                                .getTranslateService()
                                .translateText(
                                    transcript,
                                    selectedLanguage,
                                    'en',
                                );
                            console.log(
                                `Translated '${transcript}' (${selectedLanguage}) to '${queryText}' (en)`,
                            );
                        } catch (error) {
                            console.error(
                                'Translation failed, searching with original text',
                                describeError(error),
                            );
                        }
                    }

                    if (onSearchChange) {
                        onSearchChange(transcript, queryText);
                    }
                }
            };
        }

        // Cleanup function to stop recognition if component unmounts or updates
        return () => {
            if (recognition.current) {
                recognition.current.onstart = null;
                recognition.current.onerror = null;
                recognition.current.onresult = null;
                recognition.current.abort();
            }
        };
    }, [onTranscript, onSearchChange, selectedLanguage]);

    const toggleMic = () => {
        if (isMicActive) {
            recognition.current?.stop();
            setIsMicActive(false);
        } else {
            recognition.current?.start();
        }
    };

    return { isMicActive, toggleMic, selectedLanguage, setSelectedLanguage };
}
