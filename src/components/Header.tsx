import svgPaths from '../imports/svg-s04gq19zek';
import { useState, useEffect, type RefObject } from 'react';
import { SettingsMenu } from './SettingsMenu';
import { usePanelPosition } from '../contexts/PanelPositionContext';
import { useAuth } from '../contexts/AuthContext';
import { recordUserClickData } from '@udan/digital-assistant-sdk';
import { EnvironmentBadge } from './EnvironmentBadge';
import { PANEL_EVENT } from '../messaging/contract';
import type { PanelConfig } from '../features/sequence/recording';
import { SearchBar } from '../features/search/SearchBar';
import { useVoiceSearch } from '../features/search/useVoiceSearch';

interface HeaderProps {
    onRecClick?: () => void;
    showSearchBar?: boolean;
    searchKeyword?: string;
    onSearchChange?: (display: string, query: string) => void;
    config?: PanelConfig;
    /** The scrolling `main` element of the layout; its scroll position shows or hides the search bar. */
    scrollContainerRef?: RefObject<HTMLElement | null>;
}

export function Header({
    onRecClick,
    showSearchBar = true,
    searchKeyword = '',
    onSearchChange,
    config,
    scrollContainerRef,
}: HeaderProps) {
    const { isAuthenticated } = useAuth();
    const [showLanguageSelector, setShowLanguageSelector] = useState(false);
    const [showSettingsMenu, setShowSettingsMenu] = useState(false);
    const [isScrolled, setIsScrolled] = useState(false);
    // Local state for input field to support manual typing without triggering search immediately
    const [localSearchValue, setLocalSearchValue] = useState(searchKeyword);
    // Called once here: both places of the search bar share the voice search
    const voice = useVoiceSearch(setLocalSearchValue, onSearchChange);
    const {
        position,
        togglePosition,
        setIsPanelVisible,
        isPanelVisible,
        panelHeight,
        togglePanelHeight,
    } = usePanelPosition();

    // Sync local state if prop changes (e.g. cleared externally)
    useEffect(() => {
        setLocalSearchValue(searchKeyword);
    }, [searchKeyword]);

    const handleSubmitSearch = () => {
        if (onSearchChange) onSearchChange(localSearchValue, localSearchValue);
    };

    useEffect(() => {
        // The scrollable main content container, owned by the layout
        const mainContent = scrollContainerRef?.current;

        if (!mainContent) return;

        const handleScroll = () => {
            setIsScrolled(mainContent.scrollTop > 10);
        };

        mainContent.addEventListener('scroll', handleScroll);
        return () => mainContent.removeEventListener('scroll', handleScroll);
    }, [scrollContainerRef]);

    const handleMinimize = () => {
        recordUserClickData(PANEL_EVENT.PANEL_CLOSED);
        setIsPanelVisible(!isPanelVisible);
    };

    const handleClose = () => {
        recordUserClickData(PANEL_EVENT.PANEL_CLOSED);
        setIsPanelVisible(false);
    };

    const handleClearSearch = () => {
        setLocalSearchValue('');
        if (onSearchChange) onSearchChange('', '');
    };

    const searchBar = {
        config,
        value: localSearchValue,
        onValueChange: setLocalSearchValue,
        onSubmit: handleSubmitSearch,
        showClear: Boolean(searchKeyword),
        onClear: handleClearSearch,
        voice,
        showLanguageSelector,
        onShowLanguageSelectorChange: setShowLanguageSelector,
    };

    return (
        <div className="w-full">
            {/* Header Controls - Always Visible */}
            <header className="w-full flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    {/* Minimize Button */}
                    <button
                        type="button"
                        onClick={handleMinimize}
                        className="w-6 h-6 border-2 border-[#8e8e93] rounded flex items-end justify-center pb-0.5 hover:bg-gray-100 transition-colors"
                        aria-label="Menu"
                    >
                        <div className="w-4 h-0.5 bg-[#8e8e93] rounded-full" />
                    </button>

                    {/* Position Toggle Button */}
                    <button
                        type="button"
                        onClick={togglePosition}
                        className="w-6 h-6 border-2 border-[#8e8e93] rounded flex items-center justify-center hover:bg-gray-100 transition-colors"
                        aria-label="Toggle panel position"
                        title={`Snap to ${position === 'left' ? 'right' : 'left'}`}
                    >
                        <svg
                            className="w-4 h-4"
                            fill="none"
                            viewBox="0 0 24 24"
                        >
                            {position === 'right' ? (
                                // Arrow pointing left
                                <path
                                    d="M15 18L9 12L15 6"
                                    stroke="#8E8E93"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            ) : (
                                // Arrow pointing right
                                <path
                                    d="M9 18L15 12L9 6"
                                    stroke="#8E8E93"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                />
                            )}
                        </svg>
                    </button>

                    {/* Move/Drag Button */}
                    <button
                        type="button"
                        className="w-6 h-6 border-2 border-[#8e8e93] rounded flex items-center justify-center hover:bg-gray-100 transition-colors drag-handle cursor-grab active:cursor-grabbing"
                        aria-label="Drag to move panel"
                        title="Drag to move panel"
                    >
                        <svg
                            className="w-4 h-4"
                            fill="none"
                            viewBox="0 0 24 24"
                        >
                            <path
                                d="M9 5L9 19M15 5L15 19M5 9L19 9M5 15L19 15"
                                stroke="#8E8E93"
                                strokeWidth="2"
                                strokeLinecap="round"
                            />
                        </svg>
                    </button>

                    {/* Height Toggle Button */}
                    <button
                        type="button"
                        onClick={togglePanelHeight}
                        className="w-6 h-6 border-2 border-[#8e8e93] rounded flex items-center justify-center hover:bg-gray-100 transition-colors"
                        aria-label="Toggle panel height"
                        title={
                            panelHeight === 'full'
                                ? 'Switch to half height'
                                : 'Switch to full height'
                        }
                    >
                        <svg
                            className="w-4 h-4"
                            fill="none"
                            viewBox="0 0 24 24"
                        >
                            {panelHeight === 'full' ? (
                                // Compress icon (two arrows pointing inward)
                                <>
                                    <path
                                        d="M12 5L12 10M12 14L12 19"
                                        stroke="#8E8E93"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                    />
                                    <path
                                        d="M9 8L12 5L15 8M9 16L12 19L15 16"
                                        stroke="#8E8E93"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                </>
                            ) : (
                                // Expand icon (two arrows pointing outward)
                                <>
                                    <path
                                        d="M12 10L12 5M12 19L12 14"
                                        stroke="#8E8E93"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                    />
                                    <path
                                        d="M9 7L12 4L15 7M9 17L12 20L15 17"
                                        stroke="#8E8E93"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                </>
                            )}
                        </svg>
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <h1 className="font-['Raleway',sans-serif] text-[32px] text-black">
                        UDAN
                    </h1>
                    <span className="bg-[#cccccc] text-[#1e1e1e] text-[10px] font-['Raleway',sans-serif] px-1 rounded h-[14px] flex items-center">
                        Beta
                    </span>
                    <EnvironmentBadge />
                </div>

                <div className="flex items-center gap-2">
                    {/* REC Button */}
                    {onRecClick && (
                        <button
                            type="button"
                            onClick={onRecClick}
                            className="flex items-center gap-1 px-2 py-1 rounded-full border border-[#fb2c36] hover:bg-[rgba(251,44,54,0.1)] transition-colors"
                            aria-label="Record"
                        >
                            <div className="w-2 h-2">
                                <svg
                                    className="block size-full"
                                    fill="none"
                                    preserveAspectRatio="none"
                                    viewBox="0 0 8 8"
                                >
                                    <circle
                                        cx="4"
                                        cy="4"
                                        fill="#FB2C36"
                                        r="4"
                                    />
                                </svg>
                            </div>
                            <span className="font-['Roboto',sans-serif] text-[12px] text-[#fb2c36]">
                                REC
                            </span>
                        </button>
                    )}

                    {/* Settings menu (Sign Out), only for a signed-in user */}
                    {isAuthenticated && (
                        <div className="relative">
                            <button
                                type="button"
                                onClick={() =>
                                    setShowSettingsMenu(!showSettingsMenu)
                                }
                                className="hover:opacity-80 transition-opacity"
                                aria-label="Settings"
                            >
                                <div className="size-6">
                                    <svg
                                        className="block size-full"
                                        fill="none"
                                        preserveAspectRatio="none"
                                        viewBox="0 0 24 24"
                                    >
                                        <g clipPath="url(#clip0_settings)">
                                            <path
                                                d={svgPaths.p3a43e300}
                                                fill="#8E8E93"
                                            />
                                        </g>
                                        <defs>
                                            <clipPath id="clip0_settings">
                                                <rect
                                                    fill="white"
                                                    height="24"
                                                    width="24"
                                                />
                                            </clipPath>
                                        </defs>
                                    </svg>
                                </div>
                            </button>
                            {showSettingsMenu && (
                                <SettingsMenu
                                    onClose={() => setShowSettingsMenu(false)}
                                />
                            )}
                        </div>
                    )}

                    <button
                        type="button"
                        onClick={handleClose}
                        className="w-6 h-6 border-2 border-[#8e8e93] rounded flex items-center justify-center hover:bg-gray-100 transition-colors"
                        aria-label="Close"
                    >
                        <svg
                            className="w-4 h-4"
                            fill="none"
                            preserveAspectRatio="none"
                            viewBox="0 0 24 24"
                        >
                            <path
                                d={svgPaths.p29ed3860}
                                stroke="#8E8E93"
                                strokeLinecap="round"
                                strokeWidth="2"
                            />
                        </svg>
                    </button>
                </div>
            </header>

            {/* Search Bar - Only Visible When Scrolled */}
            {showSearchBar && isScrolled && (
                <SearchBar spacing="mb-7" {...searchBar} />
            )}

            {/* Search Bar - Visible by default, hides on scroll */}
            {showSearchBar && !isScrolled && (
                <SearchBar spacing="mb-4" {...searchBar} />
            )}
        </div>
    );
}
