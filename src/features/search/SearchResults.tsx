import svgPaths from '../../imports/svg-s04gq19zek';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Tab } from './Tab';
import { RecordingCard } from './RecordingCard';
import { RecordingDetail } from '../playback/RecordingDetail';
import {
    fetchSearchResults,
    fetchRecord,
    fetchDomain,
    CONFIG,
    getRowObject,
    recordUserClickData,
    trigger,
} from '@udan/digital-assistant-sdk';
import { generateShareUrl } from '../../util';
import { describeError } from '../../util/describeError';
import { useAuth } from '../auth/AuthContext';
import {
    clearSelectedRecording,
    selectionChoices,
    storePlayingFlag,
    storeSelectedRecording,
    useSelectedRecording,
} from '../sequence/selection';
import { FUTURE_FEATURES } from '../futureFeatures';

// A search result as the list needs it. Structural on purpose: the SDK's
// `SequenceList` (SDK dev and later) and the untyped result of SDK 0.15.0 both fit.
interface Recording {
    id?: number | string;
    name?: string | null;
    [key: string]: unknown;
}

// Define props interface
interface SearchResultsProps {
    searchKeyword?: string;
}

export function SearchResults({ searchKeyword = '' }: SearchResultsProps) {
    const { isAuthenticated, isInitialized, configVersion } = useAuth();
    const [activeTab, setActiveTab] = useState<
        'trending' | 'popular' | 'latest'
    >('trending');

    const selectedRecording = useSelectedRecording();

    // Data state
    const [searchResults, setSearchResults] = useState<Recording[]>([]);
    const [page, setPage] = useState(0);
    const [hasMorePages, setHasMorePages] = useState(true);
    const [isLoading, setIsLoading] = useState(false);
    const observerTarget = useRef<HTMLDivElement>(null);

    // Debounce search keyword
    const [debouncedKeyword, setDebouncedKeyword] = useState(searchKeyword);

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedKeyword(searchKeyword);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchKeyword]);

    const loadingRef = useRef(false);
    const hasMorePagesRef = useRef(true);
    const initialLoadDone = useRef(false);
    const getSearchResultsRef =
        useRef<(page?: number, refetch?: boolean) => Promise<void>>(undefined);

    const getSearchResults = useCallback(
        async (_page: number = 0, refetch = false) => {
            if (!isInitialized || !isAuthenticated) return;

            // If resetting (page 0 and refetch), or loading a new page
            if (_page === 0 && refetch) {
                setSearchResults([]);
                setHasMorePages(true);
                hasMorePagesRef.current = true;
            }

            if (loadingRef.current && !refetch) return;

            loadingRef.current = true;
            setIsLoading(true);

            try {
                let domain = fetchDomain();
                const response = await fetchSearchResults({
                    keyword: debouncedKeyword,
                    page: _page,
                    domain: encodeURI(String(domain)),
                });

                const newRecordings = response || [];

                if (newRecordings.length > 0) {
                    const more =
                        newRecordings.length >=
                        CONFIG.enableInfiniteScrollPageLength;
                    setHasMorePages(more);
                    hasMorePagesRef.current = more;
                    setSearchResults((prev) => {
                        if (_page === 0) return newRecordings;
                        return [...prev, ...newRecordings];
                    });
                    setPage(_page);
                } else {
                    setHasMorePages(false);
                    hasMorePagesRef.current = false;
                }
            } catch (error) {
                console.error(
                    'Error fetching recordings:',
                    describeError(error),
                );
                setHasMorePages(false);
                hasMorePagesRef.current = false;
            } finally {
                loadingRef.current = false;
                setIsLoading(false);
            }
        },
        [isAuthenticated, isInitialized, debouncedKeyword],
    );

    // Keep ref in sync so the IntersectionObserver always calls the latest version
    useEffect(() => {
        getSearchResultsRef.current = getSearchResults;
    }, [getSearchResults]);

    // Handle Deep Linking (URL Query params)
    useEffect(() => {
        const initDeepLink = async () => {
            if (!isAuthenticated || !isInitialized) return;

            const searchParams = new URLSearchParams(window.location.search);
            const sequenceId = searchParams.get(CONFIG.UDA_URL_Param);

            if (sequenceId) {
                try {
                    recordUserClickData(
                        'searchRecordingId',
                        '',
                        parseInt(sequenceId),
                    );
                    const domain = fetchDomain();
                    const choicesBefore = selectionChoices();
                    const record = await fetchRecord({
                        id: sequenceId,
                        domain: encodeURI(String(domain)),
                    });

                    // Not after the user opened or left a recording meanwhile.
                    if (record && selectionChoices() === choicesBefore) {
                        storeSelectedRecording(record);
                    }
                } catch (e) {
                    console.error(
                        'Failed to load recording from URL:',
                        describeError(e),
                    );
                }
            }
        };

        initDeepLink();
    }, [isAuthenticated, isInitialized]);

    // Initial load & Search trigger — only run once auth is ready or keyword changes
    useEffect(() => {
        if (isInitialized && isAuthenticated) {
            initialLoadDone.current = false; // reset so keyword change re-fetches
            getSearchResults(0, true);
            initialLoadDone.current = true;
        }
    }, [isInitialized, isAuthenticated, debouncedKeyword, configVersion]); // eslint-disable-line react-hooks/exhaustive-deps

    // Infinite Scroll Observer — stable, never re-registers on loading state changes
    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                if (
                    entries[0].isIntersecting &&
                    hasMorePagesRef.current &&
                    !loadingRef.current
                ) {
                    getSearchResultsRef.current?.(page + 1);
                }
            },
            { threshold: 0.1 },
        );

        if (observerTarget.current) {
            observer.observe(observerTarget.current);
        }

        return () => observer.disconnect();
    }, [page]); // only re-register when page changes

    // If a recording is selected, show the detail view
    if (selectedRecording) {
        return (
            <RecordingDetail
                data={selectedRecording}
                title={getRowObject(selectedRecording).sequenceName}
                config={
                    typeof window !== 'undefined'
                        ? window.UDAGlobalConfig
                        : undefined
                }
                onBack={clearSelectedRecording}
                onDelete={clearSelectedRecording}
                refetchSearch={() => {
                    getSearchResults(0, true); // reload list after delete
                }}
            />
        );
    }

    return (
        <>
            {/** @future resultTabs - hidden until trending/popular/latest functionality is implemented; the registry status "planned" keeps them off */}
            {FUTURE_FEATURES.resultTabs.status !== 'planned' && (
                <nav
                    className="w-full h-10 flex gap-0 mb-6"
                    aria-label="Recording filters"
                >
                    <Tab
                        label="Trending"
                        iconPath={svgPaths.p1e798d80}
                        isSelected={activeTab === 'trending'}
                        onClick={() => setActiveTab('trending')}
                    />
                    <Tab
                        label="Popular"
                        iconPath={svgPaths.p104c9d00}
                        isSelected={activeTab === 'popular'}
                        onClick={() => setActiveTab('popular')}
                    />
                    <Tab
                        label="Latest"
                        iconPath={svgPaths.pf69a800}
                        isSelected={activeTab === 'latest'}
                        onClick={() => setActiveTab('latest')}
                    />
                </nav>
            )}

            {/* Recording Cards */}
            <div className="w-full flex flex-col gap-[10px] pb-4">
                {searchResults.map((recording: any) => {
                    const { sequenceName } = getRowObject(recording);
                    return (
                        <RecordingCard
                            key={recording.id}
                            title={sequenceName || 'Untitled Recording'}
                            shareUrl={generateShareUrl(recording.id)}
                            onPlay={() => {
                                recordUserClickData('play', '', recording.id);
                                storeSelectedRecording(recording);
                                storePlayingFlag('on');
                                // React removes the panel after this handler. The detail reads the
                                // playing flag when the panel is opened again.
                                trigger('closePanel', { action: 'closePanel' });
                                trigger('ContinuePlay', {
                                    action: 'ContinuePlay',
                                });
                            }}
                            onClick={() => storeSelectedRecording(recording)}
                        />
                    );
                })}

                {/* Loader / Intersection Target */}
                <div
                    ref={observerTarget}
                    className="h-10 w-full flex justify-center items-center"
                >
                    {isLoading && (
                        <span className="text-gray-500 text-sm">
                            Loading more...
                        </span>
                    )}
                </div>

                {!isLoading && searchResults.length === 0 && (
                    <div className="text-center text-gray-500 py-8">
                        No recordings found.
                    </div>
                )}
            </div>
        </>
    );
}
