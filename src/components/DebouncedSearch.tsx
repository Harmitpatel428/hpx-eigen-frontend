import { useEffect, useState } from 'react';

/** Keeps the raw text to itself, so a keystroke draws this box again and not the page with its list. The page gets it 400 ms after the last one. */
export function DebouncedSearch({ label, placeholder, initial, onSearch }: { label: string; placeholder: string; initial: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(initial);
  useEffect(() => {
    const t = setTimeout(() => onSearch(text), 400);
    return () => clearTimeout(t);
  }, [text, onSearch]);
  return <input className="input" placeholder={placeholder} value={text} onChange={e => setText(e.target.value)} aria-label={label} />;
}
