/** The sections of the list of components: where each begins, and which ones somebody has folded. */
import { useMemo, useState } from 'react';

/** As the server sorts them: all done while the case is open (7) stands before the ones on track. */
const ORDER = [0, 1, 2, 3, 4, 7, 5, 6];
export interface Section { g: number; /** Of the whole list. */ n: number; /** How many lines stand before it, on all pages. */ from: number; /** Where its heading is. */ page: number }

/** A folded section has a heading and no lines; the server leaves its lines out of every page. */
export function sectionsOf(groups: Record<string, number>, folded: readonly number[], size: number): Section[] {
  let at = 0;
  const all = ORDER.filter(g => groups[g]).map(g => { const from = at; if (!folded.includes(g)) at += groups[g]; return { g, n: groups[g], from }; });
  const last = Math.max(1, Math.ceil(at / size));
  return all.map(s => ({ ...s, page: Math.min(last, Math.floor(s.from / size) + 1) }));
}

const read = (key: string): number[] => {
  try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? ORDER.filter(g => v.includes(g)) : []; } catch { return []; }
};

/** Remembered for each person on the whole list. A filter or a search starts with everything open, so that what was asked for is never hidden. */
export function useFolded(userId: string | undefined, list: string, question: string | undefined): [number[], (next: number[]) => void] {
  const key = `hpx-process-folded:${userId ?? ''}:${list}`, at = question ?? key, [kept, setKept] = useState<Record<string, number[]>>({});
  const [here, setHere] = useState<number[]>([]), [was, setWas] = useState(at);
  if (at !== was) { setWas(at); setHere([]); } // another question, or the same one again later
  const folded = useMemo(() => (question === undefined ? kept[key] ?? read(key) : here), [kept, here, question, key]);
  return [folded, next => {
    if (question !== undefined) return setHere(next);
    setKept(was => ({ ...was, [key]: next }));
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* full or blocked: until the page is left */ }
  }];
}
