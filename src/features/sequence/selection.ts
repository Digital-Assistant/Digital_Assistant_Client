// The selected recording and its playing flag. The SDK's playback engine reads and writes both in the
// `localStorage` of the page, so the storage is their owner (ADR 0009). This is the only file of
// `src` that names the two keys.
import { useSyncExternalStore } from 'react';
import { CONFIG, StorageUtil } from '@udan/digital-assistant-sdk';
import { coreSDK } from '../../services/coreSDK';
import type { Recording } from './recording';

// Whoever renders the selected recording; each write of this module tells them.
const listeners = new Set<() => void>();

/** An empty object (a left recording) and no value both mean "no recording". */
function asRecording(stored: unknown): Recording | null {
    return typeof stored === 'object' &&
        stored !== null &&
        Object.keys(stored).length > 0
        ? (stored as Recording)
        : null;
}

/** A fresh copy of the selected recording, which the caller may change. */
export function readSelectedRecording(): Recording | null {
    return asRecording(
        StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, false),
    );
}

function readSelectedText(): string | undefined {
    return StorageUtil.getFromStore(CONFIG.SELECTED_RECORDING, true);
}

// What this page shows as selected, and the stored text that was last looked at (`null`: none, so
// the next read takes what the storage holds). The storage is shared by all tabs of the site, so
// what another tab selects or leaves must not replace what this page shows.
let shown: Recording | null = null;
let seenText: string | undefined | null = null;
// How often this page selected another recording, or left one.
let choices = 0;

export function storeSelectedRecording(recording: object): void {
    StorageUtil.setToStore(recording, CONFIG.SELECTED_RECORDING, false);
    // Shown from the written value: with a full quota the SDK drops the write without an error.
    const next = asRecording(JSON.parse(JSON.stringify(recording)));
    if (next?.id !== shown?.id) choices += 1;
    shown = next;
    seenText = readSelectedText();
    for (const listener of [...listeners]) listener();
}

/** Changes when this page selects or leaves a recording; for an answer that can come too late. */
export function selectionChoices(): number {
    return choices;
}

/**
 * Stores a change of a recording only if it is still the selected one. For a write that follows an
 * await: the user can leave the recording meanwhile, and it must not come back.
 */
export function updateSelectedRecording(
    recording: Pick<Recording, 'id'>,
): void {
    const stored = readSelectedRecording();
    if (stored && stored.id === recording.id) storeSelectedRecording(recording);
}

export function clearSelectedRecording(): void {
    storeSelectedRecording({});
}

/** 'on' while the selected recording is played. */
export function readPlayingFlag(): string | undefined {
    return StorageUtil.getFromStore(CONFIG.RECORDING_IS_PLAYING, true);
}

export function storePlayingFlag(status: string): void {
    StorageUtil.setToStore(status, CONFIG.RECORDING_IS_PLAYING, true);
}

// The SDK writes the storage without an event of its own; each change of its store is a reason to
// look again.
function subscribe(onChange: () => void): () => void {
    listeners.add(onChange);
    const unsubscribe = coreSDK.subscribe(onChange);
    return () => {
        listeners.delete(onChange);
        unsubscribe();
        // Nothing shows it now: the next screen starts with what the storage holds.
        if (listeners.size === 0) seenText = null;
    };
}

// `useSyncExternalStore` needs the same object until what is shown changes.
function getSnapshot(): Recording | null {
    const text = readSelectedText();
    if (text !== seenText) {
        seenText = text;
        const stored = readSelectedRecording();
        // While it is shown, only the same recording is taken over (the SDK marks its steps).
        if (listeners.size === 0 || stored?.id === shown?.id) shown = stored;
    }
    return shown;
}

/** The selected recording, for rendering. Do not change the object. */
export function useSelectedRecording(): Recording | null {
    return useSyncExternalStore(subscribe, getSnapshot);
}
