// The search field of the header with its clear, voice and language controls. It holds no state:
// the header shows it in one of two places, and what the user did stays when it moves.
import svgPaths from '../../imports/svg-s04gq19zek';
import { LanguageSelector } from '../../components/LanguageSelector';
import type { PanelConfig } from '../sequence/recording';
import type { VoiceSearch } from './useVoiceSearch';

interface SearchBarProps {
    /** The space below the bar, the one difference between its two places. */
    spacing: 'mb-7' | 'mb-4';
    config?: PanelConfig;
    value: string;
    onValueChange: (value: string) => void;
    /** The Enter key. */
    onSubmit: () => void;
    showClear: boolean;
    onClear: () => void;
    voice: VoiceSearch;
    showLanguageSelector: boolean;
    onShowLanguageSelectorChange: (show: boolean) => void;
}

export function SearchBar({
    spacing,
    config,
    value,
    onValueChange,
    onSubmit,
    showClear,
    onClear,
    voice,
    showLanguageSelector,
    onShowLanguageSelectorChange,
}: SearchBarProps) {
    const { isMicActive, toggleMic, selectedLanguage, setSelectedLanguage } =
        voice;

    return (
        <div className={`w-full ${spacing} relative`}>
            <div className="relative bg-[#d9d9d9] rounded-[30px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] h-[42px] flex items-center px-5">
                <div className="size-6 shrink-0">
                    <svg
                        className="block size-full"
                        fill="none"
                        preserveAspectRatio="none"
                        viewBox="0 0 24 24"
                    >
                        <path d={svgPaths.pded2700} fill="black" />
                    </svg>
                </div>
                <input
                    type="text"
                    placeholder="Search"
                    aria-label="Search recordings"
                    value={value}
                    onChange={(e) => onValueChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') onSubmit();
                    }}
                    className="flex-1 bg-transparent border-none outline-none px-2 text-base font-['Roboto',sans-serif] text-black placeholder:text-black"
                />

                {/* Clear Button - Only shown when there is a stored keyword */}
                {showClear && (
                    <button
                        type="button"
                        onClick={onClear}
                        className="shrink-0 hover:opacity-80 transition-opacity mr-2"
                        aria-label="Clear search"
                    >
                        <div className="w-8 h-8 rounded-full bg-white hover:bg-black shadow-sm flex items-center justify-center transition-colors group">
                            <svg
                                className="w-4 h-4"
                                fill="none"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    d="M18 6L6 18M6 6L18 18"
                                    stroke="#1C1C1E"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="group-hover:stroke-white transition-colors"
                                />
                            </svg>
                        </div>
                    </button>
                )}

                {/* Mic button — only shown when enableSpeechToText is true */}
                {config?.enableSpeechToText && (
                    <button
                        type="button"
                        onClick={toggleMic}
                        className="shrink-0 hover:opacity-80 transition-opacity relative"
                        aria-label="Voice search"
                    >
                        <div
                            className={`w-8 h-8 rounded-full shadow-sm flex items-center justify-center transition-colors group ${
                                isMicActive
                                    ? 'bg-[#E57373] hover:bg-[#EF5350]'
                                    : 'bg-white hover:bg-black'
                            }`}
                        >
                            <svg
                                className="w-5 h-5"
                                fill="none"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    d="M12 1C10.3431 1 9 2.34315 9 4V12C9 13.6569 10.3431 15 12 15C13.6569 15 15 13.6569 15 12V4C15 2.34315 13.6569 1 12 1Z"
                                    fill={isMicActive ? '#FFFFFF' : '#1C1C1E'}
                                    className={
                                        isMicActive
                                            ? ''
                                            : 'group-hover:fill-white transition-colors'
                                    }
                                />
                                <path
                                    d="M5 10V12C5 15.866 8.13401 19 12 19C15.866 19 19 15.866 19 12V10"
                                    stroke={isMicActive ? '#FFFFFF' : '#1C1C1E'}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    className={
                                        isMicActive
                                            ? ''
                                            : 'group-hover:stroke-white transition-colors'
                                    }
                                />
                                <path
                                    d="M12 19V23M12 23H8M12 23H16"
                                    stroke={isMicActive ? '#FFFFFF' : '#1C1C1E'}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    className={
                                        isMicActive
                                            ? ''
                                            : 'group-hover:stroke-white transition-colors'
                                    }
                                />
                            </svg>
                        </div>
                    </button>
                )}
                {/** @future translate - the language selector is only shown when enableMultilingual is true; it is off until translate is redesigned */}
                {config?.enableMultilingual && (
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() =>
                                onShowLanguageSelectorChange(
                                    !showLanguageSelector,
                                )
                            }
                            className="shrink-0 ml-2 hover:opacity-80 transition-opacity"
                            aria-label="Translate"
                        >
                            <div
                                className={`w-8 h-8 rounded-full shadow-sm flex items-center justify-center transition-colors group ${
                                    showLanguageSelector
                                        ? 'bg-black'
                                        : 'bg-white hover:bg-black'
                                }`}
                            >
                                <svg
                                    className="w-5 h-5"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                >
                                    <path
                                        d="M3 5H15M9 3V5M10.048 14.5C8.948 12.978 8.128 11.204 7.668 9.5M12.5 18H11.5M7.5 9.5H13.5M13.5 9.5C13.232 10.478 12.85 11.41 12.372 12.282M13.5 9.5H15.5M12.372 12.282C11.736 13.406 10.936 14.422 10.048 14.5M12.372 12.282L15 18M10.048 14.5L7.5 20.5M10.048 14.5C10.134 14.498 10.22 14.485 10.304 14.461M18 21L21.5 14.5L19.121 13.621M14.5 14.5L15.958 17.879M15.958 17.879L19.121 13.621M15.958 17.879L17.414 16.75"
                                        stroke={
                                            showLanguageSelector
                                                ? '#FFFFFF'
                                                : '#1C1C1E'
                                        }
                                        strokeWidth="1.5"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        className={
                                            showLanguageSelector
                                                ? ''
                                                : 'group-hover:stroke-white transition-colors'
                                        }
                                    />
                                </svg>
                            </div>
                        </button>
                        {showLanguageSelector && (
                            <LanguageSelector
                                selectedLanguage={selectedLanguage}
                                onSelect={(code) => setSelectedLanguage(code)}
                                onClose={() =>
                                    onShowLanguageSelectorChange(false)
                                }
                            />
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
