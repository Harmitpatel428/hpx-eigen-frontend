import React, { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { caseIdSample, isValidCaseId, normaliseCaseIdInput } from '../../domain/caseId';
import {
  bandHeights, closeOf, dayBefore, distance, flattest, kindOf, layOut, months, pathData, placeWords, standingByDay, stationLabel, STATIONS, story, turnsBack, undatedData,
  type Band, type Drawn, type Journey, type Kind, type Point, type TimetableMode, type Word, type WordKind,
} from '../../domain/timetable';
import { plural, recordPath, type ClientLineData, type LineDept } from '../../hooks/useClientLine';
import { useDashboardMetrics, type SalesMetrics } from '../../hooks/useDashboardMetrics';
import { useJourneys } from '../../hooks/useJourneys';
import { pin, pointAt, usePicked, usePinned } from '../../hooks/usePickedClient';
import { documentationService } from '../../services/documentation.service';
import { leadService } from '../../services/lead.service';
import { processKeys, processService } from '../../services/process.service';
import { formatCurrency, formatDateDMY, formatNumber } from '../../utils/crm';
import { LoadError } from './OverviewSection';

/** Below this the days slide sideways under stations that stay put, and a station's name and value take two lines. index.css switches at the same width. */
const NARROW = '(max-width: 899px)';
const subscribe = (cb: () => void) => { const m = window.matchMedia?.(NARROW); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb); };
const isNarrow = () => !!window.matchMedia?.(NARROW).matches;
const prefersStill = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The lines are uncovered once per browser session. */
const SHOWN = 'hpx:timetable-shown';
const shownBefore = () => { try { return !!sessionStorage.getItem(SHOWN); } catch { return true; } };
const rememberShown = () => { try { sessionStorage.setItem(SHOWN, '1'); } catch { /* storage unavailable */ } };

const AXIS = 24;
/** On a narrow screen: the drawing's least width, and how much of it stays in view when it is pushed all the way back. */
const SHEET = 416, KEPT = 48;

/* ─── Stations ─────────────────────────────────────────────────────────── */

interface Station { key: string; label: string; count?: number; value?: number; to?: string; /** Its clients are open deals. */ open?: boolean }
interface Department { name: LineDept; note?: React.ReactNode; /** Height of the header on a phone, when the note needs more than the usual lines. */ tall?: number; stations: Station[]; more?: React.ReactNode }

const isSales = (s: string) => STATIONS.indexOf(s) < STATIONS.indexOf('WON');
/** The handover: Documentation's "With Process" and Process's "Incoming" are the same cases, and so are the two "Returned". */
const CROSSING = ['RETURNED_TO_DOCUMENTATION', 'PENDING_PROCESS_REVIEW'];

/** Every figure the page counts, at the station it belongs to. */
function useStations(line: ClientLineData | undefined, visited: ReadonlySet<string>, narrow: boolean) {
  const { permissions } = useAuth();
  const can = { sales: permissions.can('opportunity:view'), leads: permissions.can('lead:view'), docs: permissions.can('doc:view'), process: permissions.can('process:view') };
  const wholeQueue = can.process && permissions.can('process:case:view-all');
  const metrics = useDashboardMetrics(undefined, can.sales);
  const stages = useQuery({ queryKey: ['leads', 'stage-counts', 'overview'], queryFn: () => leadService.stageCounts(), enabled: can.leads });
  // Same query as the Documentation page's status pills.
  const docs = useQuery({ queryKey: ['doc-dashboard'], queryFn: () => documentationService.getDashboardKPIs(), enabled: can.docs });
  const queue = useQuery({ queryKey: processKeys.dashboard(), queryFn: () => processService.getDashboard(), enabled: wholeQueue });
  // Without the whole queue, their own components are the only list they can open.
  const mine = useQuery({ queryKey: processKeys.myComponents(), queryFn: () => processService.listMyComponents(), enabled: can.process && !wholeQueue });

  const parts = [
    { what: 'the Sales figures', q: metrics }, { what: 'leads by stage', q: stages }, { what: 'the Documentation figures', q: docs }, { what: 'the Process figures', q: wholeQueue ? queue : mine },
  ];
  const m = metrics.data, k = docs.data, c = queue.data;

  const departments = useMemo(() => {
    const onLine = (dept: LineDept, stage: string) => line && line.clients.filter(x => x.dept === dept && x.stage === stage).length + line.groups.filter(g => g.dept === dept && g.stage === stage).reduce((n, g) => n + g.count, 0);
    const out: Department[] = [];
    const used = (s: Station) => !!s.count || visited.has(s.key);

    if (can.sales || can.leads) {
      const by = stages.data as Record<string, number> | undefined;
      const open = STATIONS.filter(s => isSales(s) && s !== 'DISQUALIFIED').map((s): Station => {
        const deal = m?.pipelineByStage.find(p => p.stage === s);
        return { key: s, label: stationLabel(s), count: m ? deal?.count ?? 0 : onLine('Sales', s), value: deal?.value, to: `/leads?deal=open&stage=${s}`, open: s !== 'CONVERTED' };
      });
      // Won leads keep their stage, so a stage can hold more leads than open deals. The note counts the open ones, like the row: won ones of all time would seem to contradict the win rate of 90 days.
      const total = by && Object.values(by).reduce((a, b) => a + b, 0);
      const wider = by ? open.filter(s => by[s.key] > (s.count ?? 0)) : [];
      const all = plural(total || 0, 'lead');
      const links = wider.map(s => ({ key: s.key, name: `${formatNumber(by![s.key])} ${s.label}`, open: s.open && s.count !== undefined ? `(${formatNumber(s.count)} open)` : '' }));
      // Beside the name 36 characters always fit on one line. Longer notes leave out what the rows say anyway.
      const brief = !narrow && [`All ${all}`, ...links.map(l => `${l.name} ${l.open}`)].join(', ').length > 36;
      out.push({
        name: 'Sales',
        note: !!total && <>
          <Link to="/leads">{total > 1 && !brief && 'All '}{all}</Link>{links.length > 0 && ', '}
          {links.map((l, i) => (
            <span key={l.key}>
              <Link to={`/leads?stage=${l.key}`}>{l.name}</Link>{l.open && !brief && <> <span className="inline-block">{l.open}</span></>}{i < links.length - 1 && ', '}
            </span>
          ))}
        </>,
        // On a phone every link after the first has 40 px to itself; the two longest names take a line more.
        tall: links.length ? 48 + wider.reduce((h, s) => h + (s.label.length > 15 ? 60 : 40), 0) : undefined,
        stations: [
          ...open.filter(s => s.key === 'NEW' || used(s)),
          ...[{ key: 'DISQUALIFIED', label: stationLabel('DISQUALIFIED'), count: by && (by.DISQUALIFIED ?? 0), to: '/leads?stage=DISQUALIFIED' }].filter(used),
          ...(can.docs ? [] : [{ key: 'WON', label: 'Won in 90 days', count: m?.wonCount, to: '/leads?deal=won' }].filter(used)),
        ],
      });
    }

    const crossing: Station[] = CROSSING.map((key): Station => {
      const waiting = key === 'PENDING_PROCESS_REVIEW';
      const inDocs = can.docs ? (waiting ? k?.pendingProcessReview : k?.returnedToDocumentation) : undefined, inProcess = wholeQueue ? (waiting ? c?.incoming : c?.returned) : undefined;
      // Whoever acts next gets the link; when a role sees more of these cases in one department, that list.
      const process = (inProcess ?? -1) > (inDocs ?? -1) || (waiting && inProcess !== undefined && inProcess === inDocs);
      return {
        key, label: stationLabel(key), count: process ? inProcess : inDocs ?? (can.docs || wholeQueue ? undefined : onLine('Process', key)),
        to: process ? `/process?status=${waiting ? 'incoming' : 'returned'}` : can.docs ? `/documentation?status=${key}` : undefined,
      };
    });
    if (can.docs) {
      const late = k?.overdueStages ?? 0, risk = k?.atRiskStages ?? 0;
      out.push({
        name: 'Documentation',
        note: late + risk > 0 && <Link to="/reports" className={late ? 'is-late' : undefined}>{narrow ? `Case stages: ${formatNumber(late)} past the deadline, ${formatNumber(risk)} close to it` : `${plural(late, 'stage')} late, ${formatNumber(risk)} at risk`}</Link>,
        stations: [
          ...[{ key: 'INCOMING', label: stationLabel('INCOMING'), count: onLine('Documentation', 'INCOMING'), to: '/documentation?status=INCOMING' }].filter(used),
          { key: 'ACTIVE', label: 'Active', count: k?.activeCases, to: '/documentation?status=ACTIVE' },
          { key: 'DOCUMENTATION_READY', label: 'Ready', count: k?.readyCases, to: '/documentation?status=DOCUMENTATION_READY' },
          ...crossing,
          ...(can.process ? [] : [{ key: 'WITH_PROCESS', label: stationLabel('WITH_PROCESS'), count: k?.transferredCases, to: '/documentation?status=TRANSFERRED_TO_PROCESS' }].filter(used)),
        ],
      });
    }
    if (can.process) {
      const running = { key: 'TRANSFERRED_TO_PROCESS', label: 'In progress', count: wholeQueue ? c?.processing : onLine('Process', 'TRANSFERRED_TO_PROCESS'), to: wholeQueue ? '/process?status=processing' : undefined };
      const finished = { key: 'COMPLETED', label: 'Completed', count: c?.completed, to: '/process?status=completed' };
      const rows = mine.data, components = (s: string) => rows?.filter(r => r.processStatus === s).length ?? 0;
      out.push({
        name: 'Process',
        note: c && <Link to="/process?status=overdue" className={c.overdue ? 'is-late' : undefined}>{formatNumber(c.overdue)} past the case deadline</Link>,
        stations: wholeQueue ? [...(can.docs ? [] : crossing), running, ...[finished].filter(used)] : [...(can.docs ? [] : crossing), running].filter(used),
        more: rows && <>Your components: {([['not started', components('NOT_STARTED'), 'NOT_STARTED'], ['in progress', components('IN_PROGRESS'), 'IN_PROGRESS'], ['blocked', rows.filter(r => r.requirementStatuses.includes('BLOCKED')).length, 'BLOCKED'], ['completed', components('COMPLETED'), 'COMPLETED']] as const)
          .map(([label, n, s], i) => <React.Fragment key={s}>{i > 0 && ', '}<Link to={`/process?status=${s}`}><strong>{formatNumber(n)}</strong> {label}</Link></React.Fragment>)}</>,
      });
    }
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `can` and `wholeQueue` come from the session's permissions, which cannot change under a mounted page
  }, [line, visited, narrow, m, stages.data, k, c, mine.data]);

  // All counts appear together the first time; asking a failed one again takes nothing away.
  return { metrics, departments, can, settled: parts.every(p => p.q.isFetched || !p.q.isLoading), failed: parts.filter(p => p.q.isError) };
}

/* ─── The drawing ──────────────────────────────────────────────────────── */

const dot = (p: Point) => `M${p.x - 3} ${p.y}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0`;
/** A win and a finished case arrive at a dot. */
const dots = (d: Drawn) => [...(d.win ? [d.win] : []), ...(d.end === 'arrive' ? [d.points.at(-1)!] : [])];
/** Lost and closed journeys run into a buffer stop, across the way the line came. */
const marks = (d: Drawn) => {
  const p = d.points.at(-1)!, before = d.points.at(-3);
  const stop = before && before.y !== p.y ? `M${p.x - 5} ${p.y - 0.75}h10v1.5h-10z` : `M${p.x - 0.75} ${p.y - 5}h1.5v10h-1.5z`;
  return dots(d).map(dot).join('') + (d.end === 'stop' ? stop : '');
};
/** The wait each client is in now. */
const waiting = (d: Drawn) => { const [a, b] = d.points.slice(-2); return d.end ? '' : `M${a.x} ${a.y}H${b.x}`; };
/** A small arrowhead where a line went back up. */
const arrows = (d: Drawn) => turnsBack(d.points).map(([a, b]) => {
  const k = 6 / Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) * k, uy = (b.y - a.y) * k, x = a.x + (b.x - a.x) * 0.5, y = a.y + (b.y - a.y) * 0.5;
  return `M${a.x} ${a.y}L${b.x} ${b.y}M${x - ux - uy * 0.7} ${y - uy + ux * 0.7}L${x} ${y}L${x - ux + uy * 0.7} ${y - uy - ux * 0.7}`;
}).join('');

const KINDS: Kind[] = ['case', 'open', 'won', 'lost'];
/** Dashes and dots for the crowd, as [every, long] px: a pattern under the lines draws many times faster than cutting each line. */
const PATTERNS = { dash: [9, 5], dots: [5, 2] } as const;
const patterned = (p: keyof typeof PATTERNS) => ({ stroke: `url(#tt-${p})` });
/** Unnamed journeys share one path per kind and thickness, so a thousand clients stay a handful of elements. */
const Lines = memo(function Lines({ kind, mine, weighted }: { kind: Kind; mine: Drawn[]; weighted: boolean }) {
  const named = mine.filter(d => d.journey.id), crowd = mine.filter(d => !d.journey.id), rest = new Map<number, string>();
  /** 0: an open deal without a value. */
  const valued = (d: Drawn) => (!weighted ? undefined : d.journey.value ? Math.max(0.5, d.width) : 0);
  for (const d of crowd) { const w = Math.round((valued(d) ?? 1) * 2) / 2; rest.set(w, (rest.get(w) ?? '') + pathData(d.points)); }
  return (
    <g className={`tt-lines is-${kind}`}>
      {crowd.length > 0 && <path className="is-rest" d={crowd.map(d => undatedData(d.points)).join('')} style={patterned('dots')} />}
      {[...rest].sort(([a], [b]) => a - b).map(([w, d]) => <path key={`rest-${w}`} d={d} className="is-rest" style={w ? { strokeWidth: w } : patterned('dash')} />)}
      {named.map(d => { const w = valued(d); return <path key={d.journey.id} d={pathData(d.points)} {...(w === 0 ? { className: 'is-unvalued' } : { style: { strokeWidth: w } })} />; })}
      <path className="is-undated" d={named.map(d => undatedData(d.points)).join('')} />
      <path className="is-back" d={mine.map(arrows).join('')} />
      {crowd.length > 0 && <path className="is-now is-rest" d={crowd.map(waiting).join('')} />}
      <path className="is-now" d={named.map(waiting).join('')} />
      <path className="is-end" d={mine.map(marks).join('')} />
    </g>
  );
}, (a, b) => a.weighted === b.weighted && a.mine.length === b.mine.length && a.mine.every((d, i) => d === b.mine[i]));

const keyOf = (j: Journey) => j.id ?? j.caseNumber ?? null;
const openPath = (j: Journey) => {
  const last = j.path.findLast(s => s[1] !== 'CLOSED')![1];
  return j.caseId && !isSales(last) ? recordPath(last === 'TRANSFERRED_TO_PROCESS' || last === 'COMPLETED' ? 'Process' : 'Documentation', j.id!, j.caseId) : recordPath('Sales', j.id!, null);
};

/* ─── The figures that operate it ──────────────────────────────────────── */

const Figure: React.FC<{
  title: string; value: string | null; empty?: string; main?: boolean; money?: boolean; to: string; note: string;
  /** Known for an earlier day too. */
  dated?: boolean;
  /** Pressing the figure shows it in the drawing. */
  pressed?: boolean; onPress?: () => void; hint?: string;
}> = ({ title, value, empty, main, money, to, note, dated, pressed, onPress, hint }) => (
  <div className={`tt-figure${main ? ' is-main' : ''}${dated ? ' is-dated' : ''}`}>
    <p className={`tt-value${value === null ? ' is-unknown' : ''}${money && value !== null ? ' is-money' : ''}`}>
      {onPress && value !== null ? <button type="button" className="fact" aria-pressed={pressed} title={hint} onClick={onPress}>{value}</button> : value ?? empty}
    </p>
    <p className="tt-title">{title}</p>
    <Link to={to}>{note}</Link>
  </div>
);

const Figures: React.FC<{ m: SalesMetrics; mode: TimetableMode; onMode?: (m: TimetableMode) => void; past?: number }> = ({ m, mode, onMode, past }) => {
  const none = m.wonCount + m.lostCount === 0;
  const press = (to: TimetableMode, possible: boolean) => (onMode && possible ? { pressed: mode === to, onPress: () => onMode(mode === to ? 'all' : to) } : {});
  // Open deals without any value: the total is unknown, not ₹0.
  const unknown = m.activeDeals > 0 && m.dealsWithoutValue === m.activeDeals;
  return (
    <div className={past === undefined ? 'tt-figures' : 'tt-figures is-past'}>
      <Figure main money title="Pipeline value" value={unknown || m.activeDeals === 0 ? null : formatCurrency(m.pipelineValue, m.currency)} empty={unknown ? 'No values yet' : 'No open deals'}
        to={m.dealsWithoutValue ? '/leads?deal=no_value' : '/leads?deal=open'} note={m.dealsWithoutValue ? `${plural(m.dealsWithoutValue, 'deal')} ${m.dealsWithoutValue === 1 ? 'has' : 'have'} no value` : m.activeDeals ? 'Every deal has a value' : 'See open deals'}
        hint="Draw each deal as thick as its value" {...press('value', m.pipelineValue > 0)} />
      <Figure dated title="Active deals" value={formatNumber(past ?? m.activeDeals)} to="/leads?deal=open" note="See open deals" />
      <Figure title="Win rate" value={m.winRate === null ? null : `${m.winRate}%`} empty="No closed deals yet" to="/leads?deal=closed" note={none ? 'Last 90 days' : `${formatNumber(m.wonCount)} won, ${formatNumber(m.lostCount)} lost in 90 days`}
        hint="Show only the deals won and lost" {...press('closed', !none)} />
      <Figure title="Average velocity" value={m.avgVelocityDays === null ? null : m.avgVelocityDays < 1 ? 'Under 1 day' : plural(m.avgVelocityDays, 'day')} empty={none ? 'No closed deals yet' : 'No won deals yet'} to="/leads?deal=won" note="Creation to won, last 90 days"
        hint="Start every won deal on the same day" {...press('velocity', m.wonCount > 0)} />
    </div>
  );
};

/** Only the last 8 characters name a case. The letters in front belong to the firm and may have changed since. */
const withCase = (journeys: Journey[] | undefined, id: string) => (isValidCaseId(id) ? journeys?.find(j => j.caseNumber?.slice(-9) === id.slice(-9)) : undefined);

/** Opens the page a client sees for their case; a case drawn below lights up as soon as its ID is complete. */
const CaseBox: React.FC<{ journeys?: Journey[]; /** The case is in the drawing. */ onFound: () => void }> = ({ journeys, onFound }) => {
  const navigate = useNavigate();
  const letters = useAuth().user?.firm?.casePrefix ?? undefined;
  const [value, setValue] = useState('');
  const isValid = isValidCaseId(value);
  const found = withCase(journeys, value);
  const change = (raw: string) => {
    const next = normaliseCaseIdInput(raw, letters);
    setValue(next);
    const hit = withCase(journeys, next);
    if (hit || isValid) pin(hit ? keyOf(hit) : null);
    if (hit) onFound();
  };
  return (
    <form className="tt-case" onSubmit={e => { e.preventDefault(); if (isValid) navigate(`/client-portal?id=${value}`); }}>
      <span id="portal-case-hint" role="status">{isValid && journeys ? (found ? 'Lit below' : 'Not drawn below') : ''}</span>
      <label htmlFor="portal-case-id">Open a case in the Client Portal</label>
      <input id="portal-case-id" value={value} onChange={e => change(e.target.value)} placeholder={caseIdSample(letters)} autoComplete="off" spellCheck={false} aria-describedby="portal-case-hint" />
      <button type="submit" className="btn btn-secondary" disabled={!isValid}>Open case</button>
    </form>
  );
};

/* ─── The section ──────────────────────────────────────────────────────── */

export const Timetable: React.FC<{ line?: ClientLineData; /** The rest of the page has its height. */ ready: boolean; hasLine: boolean }> = ({ line, ready: arrived, hasLine }) => {
  const navigate = useNavigate();
  // The headline and the line above are painted first.
  const ready = useDeferredValue(arrived, false);
  const narrow = useSyncExternalStore(subscribe, isNarrow, () => false);
  const section = useRef<HTMLElement>(null), plot = useRef<HTMLDivElement>(null), now = useRef<HTMLDivElement>(null), after = useRef<HTMLDivElement>(null);

  // History is asked for only when the section is about to be seen.
  const [near, setNear] = useState(!window.IntersectionObserver);
  useLayoutEffect(() => {
    const el = section.current;
    if (!ready || !hasLine || near || !el) return;
    // The margin only counts from the element that scrolls, and that is not the window.
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setNear(true); }, { root: el.closest('.app-main'), rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ready, hasLine, near]);
  const query = useJourneys(near && ready && hasLine);
  const data = query.data;

  const byDay = useMemo(() => data && standingByDay(data), [data]);
  const visited = useMemo(() => new Set(data?.journeys.flatMap(j => j.path.map(s => s[1])) ?? []), [data]);
  const { metrics, departments, can, settled, failed } = useStations(line, visited, narrow);
  // The counts never wait for the history: the lines arrive beside them.
  const showRows = ready && settled;

  const [chosen, setMode] = useState<TimetableMode>('all');
  const [back, setBack] = useState(0);
  // The pressed figure answers first, the drawing follows.
  const wanted = back ? 'all' : chosen, mode = useDeferredValue(wanted);

  /** On desktop the lines of each department's note as the browser laid them out, one digit each. They are read again only when the words change, so a web font that comes late moves no row. */
  const [lines, setLines] = useState('111'), read = useRef('');
  useLayoutEffect(() => {
    const notes = Array.from(section.current!.querySelectorAll<HTMLElement>('.tt-dept > :last-child')), words = notes.map(n => n.textContent).join();
    if (narrow || words === read.current) return;
    read.current = words;
    setLines(notes.map(n => Math.round(n.offsetHeight / 20) || 1).join('').padEnd(3, '1'));
  }, [departments, showRows, narrow]);

  const { rows, bands, height, pitch } = useMemo(() => {
    const size = bandHeights(departments.flatMap(d => d.stations.map(s => s.count ?? 0)), ...(narrow ? [900, 44] : []));
    const at = new Map<string, Band>(), heads = new Map<string, Band>();
    let y = AXIS, i = 0;
    for (const [n, d] of departments.entries()) {
      // In the slim column a note takes three lines under the name, the short one of Process two.
      const head = !narrow ? 20 * +lines[n] : d.tall ?? (!d.note ? 28 : d.name === 'Process' ? 68 : 88);
      heads.set(d.name, { top: y, height: head });
      y += head;
      for (const s of d.stations) { at.set(s.key, { top: y, height: size.heights[i] }); y += size.heights[i++]; }
      if (d.more) y += narrow ? 204 : 48; // On a phone five lines of 40 px and 4 px of padding.
    }
    return { rows: heads, bands: at, height: y, pitch: size.pitch };
  }, [departments, narrow, lines]);

  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    setRoom(el.clientWidth);
    if (!window.ResizeObserver) return;
    const ro = new ResizeObserver(() => setRoom(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [showRows]);
  // With a shared start all of it fits; otherwise a narrow screen shows a part, and blank paper on the left lets the first weeks reach the edge.
  const slides = narrow && mode !== 'velocity';
  const width = slides ? Math.max(SHEET, room) : room || 800, blank = slides ? Math.max(0, room - KEPT) : 0;
  /** The days the drawing spans. With a shared start only the won deals are left, so they get the width, less room to name the slowest on its right. A small laptop has none for that name, and needs it for the quickest. */
  const period = data?.days ?? 90;
  const span = useMemo(() => (!narrow && width < 600 ? 1.2 : 1.45) * Math.max(5, ...(data?.journeys ?? []).map(j => (j.won === undefined ? 0 : j.path[0][0] - j.won))), [data, width, narrow]);
  const days = mode === 'velocity' ? span : period;

  const frame = useMemo(() => ({ bands, width, days: period, pitch }), [bands, width, period, pitch]);
  const everyone = useMemo(() => (data && showRows ? layOut(data.journeys, frame) : []), [data, showRows, frame]);
  /** A figure redraws only the journeys it is about. */
  const drawn = useMemo(() => {
    if (mode !== 'value' && mode !== 'velocity') return everyone;
    const about = everyone.map(d => d.journey).filter(j => (mode === 'value' ? kindOf(j) === 'open' : j.won !== undefined));
    const by = new Map(layOut(about, mode === 'value' ? { ...frame, weighted: true } : { ...frame, days: span, shared: true }).map(d => [d.journey, d]));
    return everyone.map(d => by.get(d.journey) ?? d);
  }, [everyone, frame, span, mode]);

  const byKind = useMemo(() => Object.fromEntries(KINDS.map(k => [k, drawn.filter(d => d.kind === k)])) as Record<Kind, Drawn[]>, [drawn]);

  /** What can be picked now, top to bottom where the lines end. */
  const pickable = useMemo(() => drawn
    .filter(d => d.journey.id && (mode === 'all' || (mode === 'value' ? d.kind === 'open' : mode === 'velocity' ? d.kind === 'won' : d.kind === 'won' || d.kind === 'lost')))
    .sort((a, b) => a.points.at(-1)!.y - b.points.at(-1)!.y || a.points.at(-1)!.x - b.points.at(-1)!.x), [drawn, mode]);
  const pickedKey = usePicked(), pinnedKey = usePinned();
  // With a shared start only won journeys are on the drawing's scale.
  const picked = pickedKey ? drawn.find(d => keyOf(d.journey) === pickedKey && (mode !== 'velocity' || d.kind === 'won')) : undefined;
  useEffect(() => () => { pointAt(null); pin(null); }, []);

  // Uncovering the lines, oldest first, the first time they are seen.
  const [reveal, setReveal] = useState<'wait' | 'run' | 'done'>(() => (shownBefore() || prefersStill() || !window.IntersectionObserver ? 'done' : 'wait'));
  const drawing = drawn.length > 0;
  useEffect(() => {
    const el = plot.current;
    if (reveal !== 'wait' || !drawing || !el) return;
    // A fifth of the drawing, or on a very short screen what a third of it can show.
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { rememberShown(); setReveal('run'); } }, { threshold: Math.min(0.2, window.innerHeight / 3 / height) });
    io.observe(el);
    return () => io.disconnect();
  }, [reveal, drawing, height]);

  /* Going back in time: the Today line is dragged, or on a narrow screen the drawing is swiped under it. */
  const place = useCallback((x: number) => {
    if (now.current) { now.current.style.transform = `translateX(${x}px)`; now.current.classList.toggle('is-left', x < 110); }
    if (after.current) after.current.style.transform = `scaleX(${1 - x / width})`;
  }, [width]);
  const spot = useCallback((d: number) => width * (1 - (data ? closeOf(data.now, d) : 0) / days), [width, data, days]);
  const dragging = useRef(false);
  useLayoutEffect(() => { if (!narrow && !dragging.current) place(spot(back)); }, [narrow, back, spot, place, mode, drawing]);
  const perDay = width / days, furthest = narrow ? Math.floor((width - KEPT) / perDay) : days;
  useLayoutEffect(() => { if (narrow && plot.current) plot.current.scrollLeft = slides ? plot.current.scrollWidth : 0; }, [narrow, slides, width, room]);

  const goTo = (d: number) => {
    const to = Math.min(furthest, Math.max(0, d));
    setBack(to);
    if (narrow && plot.current) plot.current.scrollLeft = width + blank - room - to * perDay;
  };
  const today = () => { if (narrow) plot.current?.scrollTo({ left: plot.current.scrollWidth, behavior: prefersStill() ? 'auto' : 'smooth' }); else setBack(0); };
  const show = (m: TimetableMode) => { setMode(m); setBack(0); if (slides && plot.current) plot.current.scrollLeft = plot.current.scrollWidth; };
  const dayAt = (clientX: number) => (plot.current!.getBoundingClientRect().left + width - clientX) / perDay;
  const hold = (e: React.PointerEvent<HTMLDivElement>) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('is-held'); };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const d = Math.min(days, Math.max(0, dayAt(e.clientX)));
    setBack(Math.round(d));
    place(width - d * perDay); // the line stays under the finger, between days too
  };
  const letGo = (e: React.PointerEvent<HTMLDivElement>) => { dragging.current = false; e.currentTarget.classList.remove('is-held'); place(spot(back)); };

  const date = data && formatDateDMY(dayBefore(data.now, back), { utc: true });
  /** The figure today comes from the page's own counts; an earlier day moves it by who came and went since. Wins older than the 90 days are not sent, so an earlier day has no number of them. */
  const at = (s: Station) => (back && s.key === 'WON' ? undefined : back && byDay && s.count !== undefined ? Math.max(0, s.count + (byDay[back][s.key] ?? 0) - (byDay[0][s.key] ?? 0)) : s.count);
  const past = back ? departments.flatMap(d => d.stations).reduce((n, s) => n + (s.open ? at(s) ?? 0 : 0), 0) : undefined;
  const slider = data && {
    role: 'slider', tabIndex: 0, 'aria-label': 'Day shown', 'aria-valuemin': -furthest, 'aria-valuemax': 0, 'aria-valuenow': -back,
    'aria-valuetext': `${back ? date : 'Today'}. ${departments.flatMap(d => d.stations).filter(s => at(s)).map(s => `${s.label} ${at(s)}`).join(', ')}`,
  };
  const onSlide = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: back + 1, ArrowDown: back + 1, ArrowRight: back - 1, ArrowUp: back - 1, PageDown: back + 7, PageUp: back - 7, Home: furthest, End: 0 }[e.key];
    if (to !== undefined) { e.preventDefault(); goTo(to); }
  };

  const nearest = (e: React.PointerEvent | React.MouseEvent, reach: number): string | null => {
    const box = e.currentTarget.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    let best: string | null = null, far = reach;
    for (const d of pickable) { const r = distance(d.points, x, y); if (r < far) { far = r; best = keyOf(d.journey); } }
    return best;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = pickable.findIndex(d => keyOf(d.journey) === pickedKey);
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: pickable.length - 1 }[e.key];
    if (to !== undefined && pickable.length) { e.preventDefault(); pointAt(keyOf(pickable[Math.min(pickable.length - 1, Math.max(0, to))].journey)); }
    else if (e.key === 'Enter' && picked?.journey.id) navigate(openPath(picked.journey));
    else if (e.key === ' ') { e.preventDefault(); pin(pickedKey === pinnedKey ? null : pickedKey); }
    else if (e.key === 'Escape') { pointAt(null); pin(null); }
  };

  const ticks = useMemo(() => {
    if (!data) return [];
    if (mode === 'velocity') {
      const step = [1, 5, 10, 30, 60].find(d => (d * width) / days >= 72) ?? 180;
      return Array.from({ length: Math.ceil(days / step) }, (_, i) => ({ x: (width * i * step) / days, text: i ? plural(i * step, 'day') : 'Day added' })).filter(t => t.x < width - 60 && !(narrow && t.x && t.x < 80)); // on a phone "Day added" starts further in
    }
    const begins = months(data.now, days).map(m => ({ x: width * (1 - m.ago / days), text: m.name }));
    return begins.filter(t => t.x < width - (narrow ? 90 : 120));
  }, [mode, data, width, days, narrow]);

  /** The average win, from where the won journeys start to where they were won. */
  const average = metrics.data?.avgVelocityDays;
  const slope = useMemo(() => {
    const wins = mode === 'velocity' ? drawn.filter(d => d.win) : [], mean = (y: (d: Drawn) => number) => wins.reduce((sum, d) => sum + y(d), 0) / wins.length;
    return wins.length && average ? { x: (width * average) / days, head: rows.get('Sales')!, top: mean(d => d.points[0].y), end: mean(d => d.win!.y) } : undefined;
  }, [mode, drawn, average, width, days, rows]);

  /** What happened is said where it happened: a win as it crosses into Documentation. Words that would collide are left out. */
  const labels = useMemo(() => {
    if (mode === 'value') return [];
    const docs = rows.get('Documentation');
    const out: Word[] = [];
    if (mode === 'velocity') {
      const byDays = new Map<number, { x: number; y: number; who: string[]; marks: Point[] }>();
      for (const d of drawn) if (d.win) {
        const n = Math.round(d.journey.path[0][0] - d.journey.won!), same = byDays.get(n) ?? { x: d.win.x, y: d.win.y, who: [], marks: [] };
        same.who.push(d.journey.name ?? '');
        same.marks.push(d.win);
        byDays.set(n, same);
      }
      // Only the quickest and the slowest are named. The others say their days right beside their dot or not at all, and past 6 lengths not even that.
      const ends = [Math.min(...byDays.keys()), Math.max(...byDays.keys())];
      for (const [n, { x, y, who, marks }] of byDays) {
        const end = ends.includes(n), long = n < 1 ? 'under a day' : plural(n, 'day');
        if (!end && byDays.size > 6) continue;
        const names = who.filter(Boolean), shown = names.slice(0, 2), more = who.length - shown.length;
        const named = `${shown.length ? `${shown.join(', ')}${more ? ` and ${more} more` : ''}` : plural(more, 'deal')}, ${long}`;
        // Where all the names do not fit, one of them and how many more.
        const one = shown.length && who.length > 1 ? [`${shown[0]} +${who.length - 1}, ${long}`] : [];
        out.push({ kind: 'won', x, y, line: [], marks, downs: end ? [0, 16] : [0], texts: end ? [named, ...one, long] : [long] });
      }
    } else for (const d of drawn) {
      const say = (kind: WordKind, x: number, y: number, ...texts: string[]) => { if (x > 0) out.push({ kind, x, y, texts: [...texts, kind], line: d.points, marks: dots(d) }); };
      const who = (kind: WordKind) => (mode !== 'all' && d.journey.name ? [`${d.journey.name}, ${kind}`] : []), last = d.points.at(-1)!, end = d.journey.path.at(-1)![1];
      if (d.win) say('won', d.win.x, docs ? docs.top + docs.height / 2 : d.win.y, ...who('won'));
      if (d.kind === 'lost') say('lost', last.x, last.y, ...who('lost'));
      if (mode !== 'all') continue;
      if (end === 'CLOSED' || end === 'COMPLETED') say(end === 'CLOSED' ? 'closed' : 'completed', last.x, last.y);
      turnsBack(d.points).forEach(([a, b]) => say('returned', a.x, (a.y + b.y) / 2, b.back!));
      d.points.forEach(p => p.undated && say('undated', p.x, p.y, 'date not recorded'));
    }
    const taken = slope ? [{ from: slope.x - 50, to: slope.x + 8, y: slope.end }] : [];
    const dotted = mode === 'velocity' ? [] : drawn.flatMap(d => d.points.flatMap((p, i) => (p.undated && i ? [[d.points[i - 1], p]] : [])));
    // With a shared start only the won journeys show.
    return placeWords(out, { width, taken, dotted, marks: drawn.filter(d => mode !== 'velocity' || d.win).flatMap(dots) });
  }, [mode, drawn, rows, width, slope]);

  const m = metrics.data;
  const label = picked?.journey.name && !narrow ? flattest(picked.points, width) : undefined;
  const nobody = data?.journeys.length === 0;
  /** Where words sit in place of the lines: in the part of the drawing that shows. */
  const instead = slides ? { left: width - room + 16, width: room - 32 } : undefined;
  const digits = Math.max(2, ...departments.flatMap(d => d.stations.map(s => formatNumber(s.count ?? 0).length)));
  const spokenRows = useMemo(() => data?.journeys.filter(j => j.name).map(j => <tr key={j.id}><th scope="row">{j.name}</th><td>{stationLabel(j.path.at(-1)![1])}</td><td>{story(j)}</td></tr>), [data]);

  return (
    <section ref={section} className="timetable" aria-labelledby="timetable" hidden={!ready} aria-busy={ready && !showRows}
      data-mode={mode} style={{ '--digits': `${digits}ch` } as React.CSSProperties}>
      {failed.map(p => <LoadError key={p.what} what={p.what} onRetry={() => { void p.q.refetch(); }} />)}
      {m ? <Figures m={m} mode={wanted} onMode={drawing ? show : undefined} past={past} /> : can.sales && metrics.isPending && <div className="tt-figures" />}
      <div className="tt-head">
        <h2 id="timetable" className="overview-title">The last 90 days</h2>
        {can.docs && <CaseBox journeys={data?.journeys} onFound={() => { if (mode !== 'all') show('all'); }} />}
      </div>
      {showRows && (
        <div className="tt-body">
          {hasLine && (
            <div ref={plot} className="tt-plot" style={{ height }} onScroll={() => { if (slides && plot.current) setBack(Math.max(0, Math.round((width + blank - room - plot.current.scrollLeft) / perDay))); }}>
              <div className="tt-sheet" style={{ width, height, marginLeft: blank }}>
                <div className={`tt-canvas${reveal === 'done' ? '' : ` is-${reveal}`}${picked ? ' has-pick' : ''}`} onAnimationEnd={() => setReveal('done')}>
                  <svg width={width} height={height} aria-hidden="true" focusable="false">
                    <defs>
                      {Object.entries(PATTERNS).map(([p, [every, long]]) => <pattern key={p} id={`tt-${p}`} x={width - long} width={every} height="8" patternUnits="userSpaceOnUse"><rect width={long} height="8" /></pattern>)}
                    </defs>
                    <path className="tt-rule" d={ticks.map(t => `M${Math.round(t.x) + 0.5} ${AXIS - 6}V${height}`).join('')} />
                    <path className="tt-rule" d={departments.flatMap(d => d.stations.slice(1).map(s => `M${-blank} ${bands.get(s.key)!.top + 0.5}H${width}`)).join('')} />
                    <path className="tt-border" d={[...rows.values()].map(h => `M${-blank} ${h.top + 0.5}H${width}`).join('')} />
                    {KINDS.map(k => <Lines key={k} kind={k} mine={byKind[k]} weighted={mode === 'value' && k === 'open'} />)}
                    {slope && <g className="tt-slope"><path d={`M0 ${slope.top}L${slope.x} ${slope.end}`} /><path className="is-day" d={`M${slope.x} ${slope.head.top}V${slope.end}`} /></g>}
                    {picked && (
                      <g className="tt-pick" key={pickedKey}>
                        <path d={pathData(picked.points)} strokeWidth={Math.max(3, picked.width)} /><path className="is-undated" d={undatedData(picked.points)} /><path className="is-back" d={arrows(picked)} />
                        <path className="is-end" d={marks(picked)} />
                      </g>
                    )}
                  </svg>
                </div>
                <svg className="tt-names" width={width} height={height} aria-hidden="true" focusable="false">
                  {slope && <text className="is-average" x={slope.x + (slope.x + 150 > width ? -9 : 9)} y={slope.head.top + 10} dy="0.35em" textAnchor={slope.x + 150 > width ? 'end' : 'start'}>{plural(average!, 'day')} {slope.x < 150 && slope.x + 150 > width ? 'avg.' : 'on average'}</text>}
                  {labels.map(t => <text key={`${t.kind}-${t.x}-${t.y}`} x={t.x} y={t.y} dy="0.35em" textAnchor={t.left ? 'end' : 'start'} className={`tt-name is-${t.kind}`}>{t.text}</text>)}
                  {label && <text x={Math.min(width - 60, Math.max(60, label.x))} y={label.y - 9} textAnchor="middle" className="tt-name is-picked">{picked!.journey.name}</text>}
                </svg>
                {ticks.map(t => <span key={t.text} className="tt-tick" style={{ left: t.x ? t.x + 6 : narrow ? 16 : 0 }}>{t.text}</span>)}
                {query.isLoadingError && <div className="tt-instead" style={instead}><LoadError what="how each client moved" onRetry={() => { void query.refetch(); }} /></div>}
                {nobody && <p className="tt-instead" style={instead}>A line starts here with your first client</p>}
                {pickable.length > 0 && (
                  <div className="tt-hit" role="listbox" tabIndex={0} aria-label="Journeys, in order of where they stand. Arrow keys move, Enter opens."
                    aria-activedescendant={picked ? 'tt-active' : undefined} onKeyDown={onKeyDown}
                    onFocus={e => { if (!pickedKey && e.currentTarget.matches(':focus-visible')) pointAt(keyOf(pickable[0].journey)); }} onBlur={() => pointAt(null)}
                    onPointerMove={e => { if (e.pointerType === 'mouse') pointAt(nearest(e, 9)); }} onPointerLeave={() => pointAt(null)}
                    onClick={e => { const k = nearest(e, 20); pin(k === pinnedKey ? null : k); }}>
                    {picked && <span id="tt-active" role="option" aria-selected aria-setsize={pickable.length} aria-posinset={pickable.indexOf(picked) + 1 || undefined} className="sr-only">{picked.journey.name ?? 'Unnamed journey'}. {story(picked.journey)}</span>}
                  </div>
                )}
                {!narrow && slider && mode !== 'velocity' && !nobody && (
                  <>
                    <div ref={after} className="tt-after" />
                    <div ref={now} className="tt-now" {...slider} onKeyDown={onSlide} onPointerDown={hold} onPointerMove={move} onLostPointerCapture={letGo}><span className="tt-pill">{back ? date : 'Today'}</span></div>
                  </>
                )}
              </div>
            </div>
          )}
          <div className={back ? 'tt-stations is-past' : 'tt-stations'}>
            <div className="tt-when" style={{ height: AXIS }}>
              {slides && slider && !nobody && <span className="tt-pill" {...slider} onKeyDown={onSlide}>{back ? date : 'Today'}</span>}
              {back > 0 && !narrow && <button type="button" onClick={today}>Back to today</button>}
            </div>
            {departments.map(d => (
              <div key={d.name}>
                <div className="tt-dept" style={{ height: rows.get(d.name)!.height }}><h3>{d.name}</h3>{d.note && <span>{d.note}</span>}</div>
                <ul>
                  {d.stations.map(s => {
                    const n = at(s), inside = (
                      <>
                        <span className={n ? 'tt-count' : 'tt-count is-zero'}>{n === undefined ? '' : formatNumber(n)}</span>{' '}
                        <span className="tt-station">{s.label}</span>{' '}
                        {!!s.value && <span className="tt-worth is-money">{formatCurrency(s.value, m!.currency)}</span>}
                      </>
                    );
                    // The lists show today, so an earlier day's counts lead nowhere.
                    return <li key={s.key} style={{ height: bands.get(s.key)!.height }}>{s.to && !back ? <Link to={s.to}>{inside}</Link> : <span>{inside}</span>}</li>;
                  })}
                </ul>
                {d.more && <p className="tt-more">{d.more}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
      {showRows && hasLine && !nobody && !query.isLoadingError && (
        <div className="tt-foot">
          <p className="tt-story">
            {picked ? <><strong>{picked.journey.name ?? picked.journey.caseNumber}:</strong> {story(picked.journey)}{!!picked.journey.value && <span className="is-money"> {formatCurrency(picked.journey.value)}</span>}</>
              : query.isPending ? 'Loading each client\'s journey'
              : back ? `Who stood where at the close of ${date}. Values and rates are today's, so they are dimmed.`
                : mode === 'value' ? 'The thicker the line, the more the deal is worth. A dashed deal has no value yet.'
                : mode === 'closed' ? `The deals that closed in the last 90 days: ${formatNumber(m!.wonCount)} won, ${formatNumber(m!.lostCount)} lost.`
                : mode === 'velocity' ? 'Every won deal starts on the same day and stops when it was won. The straight line is the average.'
                : `Each line is a client: flat is waiting, a slope is moving on, faint is past. ${narrow ? 'Swipe the drawing' : 'Drag Today'} to see an earlier day.${data?.named ? ` ${formatNumber(data.named)} of ${formatNumber(data.journeys.length)} can be picked.` : ''}`}
          </p>
          {picked?.journey.id && pickedKey === pinnedKey && <Link to={openPath(picked.journey)} className="btn btn-secondary">Open client</Link>}
          {mode !== 'all' && <button type="button" className="btn btn-secondary" onClick={() => show('all')}>Show everyone</button>}
          {back > 0 && narrow && <button type="button" className="btn btn-secondary" onClick={today}>Back to today</button>}
        </div>
      )}
      {/* A table takes no 1 px size, so the box around it is what hides it. */}
      <div className="sr-only"><table><caption>{data?.named == null ? 'Each client over the last 90 days' : `${formatNumber(data.named)} of ${formatNumber(data.journeys.length)} clients over the last 90 days: those marked one by one on the line above`}</caption><thead><tr><th scope="col">Client</th><th scope="col">Now</th><th scope="col">Journey</th></tr></thead><tbody>{spokenRows}</tbody></table></div>
    </section>
  );
};
