import { useSyncExternalStore } from 'react';

/**
 * The client picked on Overview, shared by the client line and the timetable below it so both light the same one.
 * Pointing at a client wins over the one that was clicked. Lives outside React: moving the pointer must not redraw the page.
 */
let pointed: string | null = null, pinned: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const tell = () => listeners.forEach(cb => cb());

export const pointAt = (id: string | null) => { if (id !== pointed) { pointed = id; tell(); } };
export const pin = (id: string | null) => { if (id !== pinned || pointed !== null) { pinned = id; pointed = null; tell(); } };

export const usePicked = () => useSyncExternalStore(subscribe, () => pointed ?? pinned);
export const usePinned = () => useSyncExternalStore(subscribe, () => pinned);
