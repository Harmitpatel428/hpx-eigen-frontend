import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Info } from 'lucide-react';

const OPEN_DELAY_MS = 300;
const MARGIN = 8;
const MAX_W = 320;

interface Props {
  label: string;
  whenOn?: string | null;
  whenOff?: string | null;
  example?: string | null;
  /** Exactly one element: the chip. It receives aria-describedby while the tooltip is open. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
}

const SECTIONS = [
  ['When ON', 'whenOn'],
  ['When OFF', 'whenOff'],
  ['Example', 'example'],
] as const;

/**
 * Hover/focus (300 ms) tooltip for a permission chip. Touch: the small info
 * button beside the chip toggles it, so a tap on the chip itself still
 * toggles the permission. Position is fixed + viewport-clamped so it never
 * shifts layout or gets clipped by a scrolling parent.
 */
export function PermissionTooltip({ label, whenOn, whenOff, example, children }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  const hov = useRef(false);
  const foc = useRef(false);

  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const openSoon = useCallback(() => {
    if (open || timer.current) return;
    timer.current = setTimeout(() => { timer.current = null; setOpen(true); }, OPEN_DELAY_MS);
  }, [open]);
  const close = useCallback(() => { clear(); setOpen(false); }, []);

  useEffect(() => clear, []);

  const place = useCallback(() => {
    if (!wrap.current) return;
    const r = wrap.current.getBoundingClientRect();
    const w = Math.min(MAX_W, window.innerWidth - 2 * MARGIN);
    const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - w - MARGIN));
    const h = tip.current?.offsetHeight ?? 0;
    const below = r.bottom + 6;
    const top = below + h > window.innerHeight - MARGIN && r.top - 6 - h > MARGIN ? r.top - 6 - h : below;
    setPos({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onDown = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, close]);

  const copy = { whenOn, whenOff, example };
  const hasCopy = SECTIONS.some(([, k]) => copy[k]?.trim());

  return (
    <span
      ref={wrap}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
      onMouseEnter={() => { hov.current = true; openSoon(); }}
      onMouseLeave={() => { hov.current = false; if (!foc.current) close(); }}
      onFocus={() => { foc.current = true; openSoon(); }}
      onBlur={e => {
        if (wrap.current?.contains(e.relatedTarget as Node | null)) return; // focus moving within
        foc.current = false;
        if (!hov.current) close();
      }}
    >
      {cloneElement(children, open ? { 'aria-describedby': id } : {})}
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        onClick={() => (open ? close() : (clear(), setOpen(true)))}
        style={{ border: 'none', background: 'transparent', padding: 2, cursor: 'pointer', color: 'var(--text-tertiary)', display: 'inline-flex' }}
      >
        <Info size={12} />
      </button>
      {open && (
        <div
          ref={tip}
          id={id}
          role="tooltip"
          style={{
            position: 'fixed', top: pos?.top ?? 0, left: pos?.left ?? 0,
            visibility: pos ? 'visible' : 'hidden',
            width: `min(${MAX_W}px, calc(100vw - ${2 * MARGIN}px))`, boxSizing: 'border-box',
            zIndex: 1000, padding: '10px 12px', borderRadius: 8,
            background: 'var(--text-primary)', color: 'var(--bg-app)', fontSize: 12, lineHeight: 1.45,
            boxShadow: '0 4px 14px rgba(15,23,42,0.25)', overflowWrap: 'anywhere',
            pointerEvents: 'none',
          }}
        >
          {hasCopy ? (
            SECTIONS.map(([title, k]) => copy[k]?.trim() && (
              <p key={k} style={{ margin: '0 0 6px' }}>
                <strong style={{ display: 'block', fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase', opacity: 0.7 }}>{title}</strong>
                {copy[k]}
              </p>
            ))
          ) : (
            <p style={{ margin: 0 }}>No description available yet</p>
          )}
        </div>
      )}
    </span>
  );
}
