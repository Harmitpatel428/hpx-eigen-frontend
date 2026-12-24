import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FLAT, GRID, SETTLE_MS, places, sagAt, settledModes, shape, stretches, swing, weightOf, type Modes } from '../../domain/clientLine';
import { pin, pointAt, usePicked, usePinned } from '../../hooks/usePickedClient';
import { formatCurrency } from '../../utils/crm';
import { daysLateText, dueText, hasValue, lineStage, plural, recordPath, subjectText, type ClientLineData, type LineClient, type LineDept, type LineGroup, type LineView } from '../../hooks/useClientLine';

const HEIGHT = 200;
/** Where the straight line runs. The cap (96 px) and the largest mark fit below it. */
const BASE = 88;
/** How many marks' room a counted group takes, so its number stays readable in `px` pixels. */
const groupRoom = (marks: number, groups: number, px: number) => Math.max(6, (38 * marks) / Math.max(40, px - 38 * groups));
const REACH_X = 24, REACH_Y = 40;

/** Below this one department fills the width; index.css switches at the same point. */
const NARROW = '(max-width: 899px)';
const subscribe = (cb: () => void) => { const m = window.matchMedia?.(NARROW); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb); };
const isNarrow = () => !!window.matchMedia?.(NARROW).matches;
const prefersStill = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The line swings into place once per browser session. */
const PLAYED = 'hpx:line-settled';
const played = () => { try { return !!sessionStorage.getItem(PLAYED); } catch { return true; } };
const rememberPlayed = () => { try { sessionStorage.setItem(PLAYED, '1'); } catch { /* storage unavailable */ } };

/** Runs once the page has drawn its text and figures in its own font, so the swing never competes with them. */
const whenIdle = (cb: () => void) => {
  let live = true;
  const idle = (f: () => void) => { if (window.requestIdleCallback) window.requestIdleCallback(f, { timeout: 2000 }); else setTimeout(f, 150); };
  const font = () => Promise.race([document.fonts?.ready, new Promise(r => setTimeout(r, 2000))]);
  idle(() => { void font().then(() => idle(() => { if (live) cb(); })); });
  return () => { live = false; };
};

/** All the money together pulls about as hard as fifteen clients late by weeks, so its shape says where it sits. */
const MONEY = 50;

interface Entry { key: string; dept: LineDept; x: number; s: number[]; weight: number; /** Mark radius. */ r: number; late: number; value: number; client?: LineClient; group?: LineGroup }

const LISTS: Record<LineDept, (stage: string | null) => string> = {
  Sales: s => `/leads?stage=${s}`, Documentation: s => `/documentation?status=${s}`,
  Process: s => `/process?status=${s === 'PENDING_PROCESS_REVIEW' ? 'incoming' : 'processing'}`,
};
const pathOf = (e: Entry) => e.client ? recordPath(e.client.dept, e.client.id, e.client.caseId) : LISTS[e.dept](e.group!.stage);
const titleOf = (e: Entry) => e.client ? e.client.name : plural(e.group!.count, 'client');
const statusOf = (e: Entry) => e.group ? (e.late ? `${e.late} overdue` : 'None overdue') : e.late ? daysLateText(e.late) : 'On time';
const nextOf = (e: Entry) => e.group ? 'Open the list' : e.client!.next ? `Next: ${subjectText(e.client!.next.subject)}, ${e.late ? 'was due' : 'due'} ${dueText(e.client!.next)}` : 'Nothing planned';
const placeOf = (e: Entry) => `${e.dept}, ${lineStage(e.dept, (e.client ?? e.group!).stage)}`;
const describe = (e: Entry) => `${titleOf(e)}. ${placeOf(e)}. ${e.value ? `${formatCurrency(e.value)}. ` : ''}${statusOf(e)}. ${nextOf(e)}`;

function layOut(data: ClientLineData, narrow: boolean, view: LineView) {
  const all: { dept: LineDept; client?: LineClient; group?: LineGroup }[] = data.clients.map(client => ({ dept: client.dept, client }));
  [...data.groups].reverse().forEach(group => all.splice(group.at, 0, { dept: group.dept, group }));
  const byDept = data.departments.map(d => all.filter(e => e.dept === d));
  const total = all.reduce((n, e) => n + (e.client ?? e.group!).value, 0);
  const largest = Math.max(1, ...data.clients.map(c => c.value));
  const wide = groupRoom(data.clients.length, data.groups.length, 820);
  const room = byDept.map(es => {
    const groups = es.filter(e => e.group).length;
    const size = narrow ? groupRoom(es.length - groups, groups, 270) : wide;
    return es.map(e => (e.group ? size : 1));
  });
  const parts = stretches(room.map(r => r.reduce((a, b) => a + b, 0)), narrow);
  const entries: Entry[] = byDept.flatMap((es, d) => {
    const xs = places(parts[d], room[d]);
    return es.map((e, i) => {
      const { late, value } = e.client ?? e.group!;
      const waited = e.group?.weight ?? weightOf(late);
      return {
        ...e, key: e.client?.id ?? `${e.dept}:${e.group!.stage}`, x: xs[i], s: shape(xs[i]), late, value,
        weight: view === 'waiting' ? waited : total && (MONEY * value) / total,
        r: 3.5 + (view === 'waiting' ? waited : 5 * Math.sqrt(value / largest)),
      };
    });
  });
  const depts = data.departments.map((name, d) => ({
    name, ...parts[d],
    count: byDept[d].reduce((n, e) => n + (e.group?.count ?? 1), 0),
    late: byDept[d].reduce((n, e) => n + (e.group?.late ?? (e.client!.late ? 1 : 0)), 0),
  }));
  // The client the page's headline names, or the largest deal.
  const heaviest = entries.findIndex(e => e.client && (view === 'waiting' ? e.client.id === data.overdue.items[0]?.clientId : e.value === largest));
  return { entries, depts, heaviest, modes: settledModes(entries.filter(e => e.weight > 0)) };
}

/** Every client in progress as one mark on a line fixed at both ends; overdue clients pull it down. */
export const ClientLine: React.FC<{
  data?: ClientLineData; departments: LineDept[]; view: LineView; onView: (v: LineView) => void;
  /** Changes when a follow-up is done or put back, or the view changes: the line then swings to its new shape. */
  stir: unknown;
}> = ({ data, departments, view, onView, stir }) => {
  const navigate = useNavigate();
  const narrow = useSyncExternalStore(subscribe, isNarrow, () => false);
  const line = useMemo(() => data && layOut(data, narrow, view), [data, narrow, view]);
  const entries = useMemo(() => line?.entries ?? [], [line]);
  const heaviest = line?.heaviest ?? -1;
  const [active, setActive] = useState<number | null>(null);
  const [byTouch, setByTouch] = useState(false);
  const picked = usePicked(), pinned = usePinned();
  // A tapped client keeps its details until another one is picked, here or in the timetable below.
  const shown: Entry | undefined = active === null || (byTouch && pinned !== (entries[active]?.client?.id ?? null)) ? undefined : entries[active];
  const lit = shown ?? (picked ? entries.find(e => e.client?.id === picked) : undefined);

  const scroller = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const curve = useRef<SVGPathElement>(null);
  const hangers = useRef<SVGPathElement>(null);
  const marks = useRef<(SVGElement | null)[]>([]);
  const ring = useRef<SVGCircleElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const now = useRef<Modes>(FLAT);
  /** The swing under way; `start` is the time of its first frame, 0 before that. */
  const run = useRef<{ from: Modes; to: Modes; start: number } | null>(null);
  const lastStir = useRef(stir);

  const draw = useCallback((modes: Modes) => {
    now.current = modes;
    curve.current?.setAttribute('d', GRID.map((s, i) => `${i ? 'L' : 'M'}${((i * 1000) / 48).toFixed(1)} ${(BASE + sagAt(modes, s)).toFixed(2)}`).join(''));
    let threads = '';
    entries.forEach((e, i) => {
      const y = (BASE + sagAt(modes, e.s)).toFixed(2);
      marks.current[i]?.setAttribute(e.group ? 'y' : 'cy', y);
      if (e.weight) threads += `M${(e.x * 1000).toFixed(1)} ${i === heaviest ? BASE - 12 : BASE}V${y}`;
    });
    hangers.current?.setAttribute('d', threads);
    if (lit) {
      const y = BASE + sagAt(modes, lit.s);
      ring.current?.setAttribute('cy', String(y));
      if (card.current) card.current.style.top = `${y + 20}px`;
    }
  }, [entries, heaviest, lit]);
  const drawRef = useRef(draw);
  useLayoutEffect(() => { drawRef.current = draw; draw(now.current); }, [draw]);

  useLayoutEffect(() => {
    if (!line) return;
    const first = !played();
    const stirred = lastStir.current !== stir;
    lastStir.current = stir;
    const same = run.current && String(run.current.to) === String(line.modes);
    if (prefersStill() || !(first || stirred || run.current)) { run.current = null; drawRef.current(line.modes); if (first) rememberPlayed(); return; }
    if (!same) run.current = { from: now.current, to: line.modes, start: 0 };
    const swinging = run.current!;
    let frame = 0;
    const step = (t: number) => {
      swinging.start ||= t;
      const ms = t - swinging.start;
      if (ms >= SETTLE_MS) { run.current = null; rememberPlayed(); drawRef.current(swinging.to); return; }
      drawRef.current(swing(swinging.from, swinging.to, ms / 1000));
      frame = requestAnimationFrame(step);
    };
    const go = () => { frame = requestAnimationFrame(step); };
    // An answer to a click starts at once.
    const cancelWait = stirred || swinging.start ? go() : whenIdle(go);
    return () => { cancelAnimationFrame(frame); cancelWait?.(); };
  }, [line, stir]);

  const show = (i: number | null, touch = false) => { setActive(i); (touch ? pin : pointAt)((i !== null && entries[i].client?.id) || null); return i; };
  // One department fills the screen: bring the right one in, the longest wait or the largest deal first.
  const reveal = useCallback((x: number) => {
    const el = scroller.current, d = line?.depts.find(p => x >= p.start && x < p.start + p.width);
    if (narrow && el && d) el.scrollLeft = d.start * el.scrollWidth;
  }, [line, narrow]);
  const revealed = useRef<LineView>(undefined);
  useEffect(() => {
    if (!narrow || revealed.current === view || heaviest < 0) return;
    revealed.current = view;
    reveal(entries[heaviest].x);
  }, [narrow, view, heaviest, entries, reveal]);

  // Picked in the timetable: on a narrow screen its department may be out of sight.
  useEffect(() => { if (pinned && !shown && lit) reveal(lit.x); }, [pinned, shown, lit, reveal]);

  const nearest = (e: React.PointerEvent | React.MouseEvent): number | null => {
    const box = track.current!.getBoundingClientRect();
    const px = e.clientX - box.left, py = e.clientY - box.top;
    let best: number | null = null, far = REACH_X;
    entries.forEach((m, i) => {
      const d = Math.abs(m.x * box.width - px);
      if (d < far && Math.abs(BASE + sagAt(now.current, m.s) - py) <= REACH_Y) { best = i; far = d; }
    });
    return best;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (entries.length === 0) return;
    const at = active ?? Math.max(0, heaviest);
    const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); const i = show(Math.min(entries.length - 1, Math.max(0, to)))!; reveal(entries[i].x); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(pathOf(entries[at])); }
    else if (e.key === 'Escape') show(null);
  };
  // A keyboard user lands on the client who needs them first.
  const onFocus = (e: React.FocusEvent) => { if (active === null && entries.length && e.currentTarget.matches(':focus-visible')) show(Math.max(0, heaviest)); };

  const dense = entries.length > 60 ? 0.6 : 1;
  const drawn = useMemo(() => { const on = (e: Entry) => (!e.weight ? '' : view === 'waiting' ? ' is-late' : ' is-money'); return entries.map((e, i) => e.group ? (
    <svg key={e.key} ref={el => { marks.current[i] = el; }} x={`${e.x * 100}%`} y={BASE} overflow="visible">
      <rect x={-17} y={-10} width={34} height={20} rx={10} className={`line-group${on(e)}`} />
      <text textAnchor="middle" dy="0.35em" className="line-group-count">{e.group.count}</text>
    </svg>
  ) : (
    <circle key={e.key} ref={el => { marks.current[i] = el; }} cx={`${e.x * 100}%`} cy={BASE}
      r={e.r * dense} strokeWidth={1.5 * dense * dense} className={`line-mark${on(e)}`} />
  )); }, [entries, dense, view]);

  const spoken = useMemo(() => entries.map(e => <li key={e.key}>{describe(e)}</li>), [entries]);

  const details = shown && (
    <>
      <div>
        <p className="line-card-name">{titleOf(shown)}</p>
        <p>{placeOf(shown)}</p>
        {shown.value > 0 && <p className="is-money">{formatCurrency(shown.value)}</p>}
        <p className={shown.late ? 'is-late' : undefined}>{statusOf(shown)}</p>
        <p>{nextOf(shown)}</p>
      </div>
      {byTouch && <Link className="btn btn-secondary" to={pathOf(shown)}>{shown.client ? 'Open client' : 'Open list'}</Link>}
    </>
  );
  const note = data && `${view === 'waiting'
    ? 'Each mark is a client; the bigger a red mark, the longer the wait. Late clients pull the line down, and a straight line means everyone is on time.'
    : 'A green mark is an open deal with a value; the bigger it is, the more the deal is worth. The line dips towards the money.'}${narrow ? ' Pick a mark to see who it is.' : ''}`;
  const top = heaviest >= 0 ? entries[heaviest] : undefined;
  const edge = (x: number) => (x < 0.16 ? 'at-start' : x > 0.84 ? 'at-end' : '');
  const names = line?.depts ?? stretches(departments.map(() => 1), narrow).map((p, i) => ({ ...p, name: departments[i], count: undefined, late: 0 }));

  return (
    <section className={data ? 'client-line' : 'client-line is-loading'} aria-label="Client line">
      <div ref={scroller} className="line-scroll">
        <div ref={track} className="line-track" style={{ '--departments': names.length } as React.CSSProperties}>
          {names.map(d => (
            <p key={d.name} className="line-dept" style={{ left: `${d.start * 100}%`, width: `${d.width * 100}%` }}>
              <span className="line-dept-name">{d.name}</span>
              {d.count !== undefined && <span className="line-dept-count">{plural(d.count, 'client')}{d.late > 0 && <span className="is-late">, {d.late.toLocaleString('en-IN')} late</span>}</span>}
            </p>
          ))}
          <div
            className={active === null ? 'line-hit' : 'line-hit is-over'} role="listbox" tabIndex={0} aria-orientation="horizontal"
            aria-label="Clients in order of stage. Arrow keys move, Enter opens."
            aria-activedescendant={shown ? `line-${shown.key}` : undefined}
            onKeyDown={onKeyDown} onFocus={onFocus} onBlur={() => { if (!byTouch) show(null); }}
            onPointerDown={e => setByTouch(e.pointerType !== 'mouse')}
            onPointerMove={e => { if (e.pointerType === 'mouse') show(nearest(e)); }}
            onPointerLeave={e => { if (e.pointerType === 'mouse') show(null); }}
            onClick={e => { const i = nearest(e); if (i !== null && (!byTouch || i === active)) navigate(pathOf(entries[i])); else show(i, byTouch); }}
          >
            {shown && <span role="option" id={`line-${shown.key}`} aria-selected aria-setsize={entries.length} aria-posinset={active! + 1} className="sr-only">{describe(shown)}</span>}
            <svg width="100%" height={HEIGHT} aria-hidden="true" focusable="false">
              <svg viewBox={`0 0 1000 ${HEIGHT}`} width="100%" height={HEIGHT} preserveAspectRatio="none">
                <path className="line-straight" d={`M0 ${BASE}H1000`} />
                <path ref={hangers} className={view === 'waiting' ? 'line-hanger is-late' : 'line-hanger is-money'} />
                <path ref={curve} className="line-curve" />
                <path className="line-peg" d={`M0 ${BASE - 8}v16M1000 ${BASE - 8}v16${names.slice(1).map(d => `M${d.start * 1000} ${BASE - 5}v10`).join('')}`} />
              </svg>
              {drawn}
              {lit?.client && <circle ref={ring} cx={`${lit.x * 100}%`} r={lit.r * dense + 4} className="line-ring" />}
            </svg>
          </div>
          {top && !(shown && !narrow && shown === top) && (
            <p className={`line-first ${edge(top.x)}`} style={{ left: `${top.x * 100}%`, top: BASE - 34 }} aria-hidden="true">{top.client!.name}{view === 'value' && <span className="is-money"> {formatCurrency(top.value)}</span>}</p>
          )}
          {!narrow && shown && (
            <div ref={card} className={`line-card ${edge(shown.x)}`} style={{ left: `${shown.x * 100}%`, pointerEvents: byTouch ? 'auto' : 'none' }}>{details}</div>
          )}
        </div>
      </div>
      {/* Without room for a card the client takes the note's place, so nothing below moves. */}
      <div className="line-foot">
        <div className="line-note">{(narrow && details) || <p>{note}</p>}</div>
        {hasValue(data) && (
          <div className="line-views" role="group" aria-label="What the line shows">
            {(['waiting', 'value'] as const).map(v => <button key={v} type="button" aria-pressed={v === view} onClick={() => onView(v)}>{v === 'waiting' ? 'Waiting' : 'Value'}</button>)}
          </div>
        )}
      </div>
      <ol className="sr-only" aria-label="Clients on the line">{spoken}</ol>
    </section>
  );
};
