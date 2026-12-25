/**
 * The Overview timetable, after Marey's train graph: stations run down, time runs across, every client is a line.
 * Flat is waiting, a slant is a move. Pure geometry and counting; no DOM, no requests.
 */
import { formatNumber } from '../utils/crm';
import { LEAD_STAGE_LABELS } from './leadStage';

/** [days ago, station], or [days ago, station, 1] when the client stood there by then and nobody recorded since when. */
export type Step = readonly [number, string, 1?];
export interface Journey {
  /** Missing on journeys drawn as background when there are too many to name. */
  id?: string; name?: string; caseId?: string; caseNumber?: string;
  value?: number;
  /** Days ago. `won` and `lost` are the deals the 90-day win rate counts. */
  created?: number; won?: number; lost?: 1;
  path: Step[];
}
/** GET /dashboard/journeys */
export interface JourneyData { now: string; days: number; /** How many carry a name; null when all do. */ named: number | null; journeys: Journey[] }

/** What the drawing shows: everyone, the money, the closed deals, or how fast deals were won. */
export type TimetableMode = 'all' | 'value' | 'closed' | 'velocity';

/** Top to bottom, in the order clients pass them (the client line uses the same). Qualified is the last stop before a handover. */
export const STATIONS = [
  'NEW', 'CONTACTED', 'CALL_NOT_RECEIVED', 'CALL_BACK_REQUESTED', 'FOLLOW_UP', 'INTERESTED', 'OTHER', 'QUALIFIED', 'CONVERTED', 'DISQUALIFIED', 'WON',
  'INCOMING', 'ACTIVE', 'DOCUMENTATION_READY', 'RETURNED_TO_DOCUMENTATION', 'PENDING_PROCESS_REVIEW', 'WITH_PROCESS',
  'TRANSFERRED_TO_PROCESS', 'COMPLETED',
];
const CASE_LABELS: Record<string, string> = {
  WON: 'Won', INCOMING: 'Incoming', ACTIVE: 'Active', DOCUMENTATION_READY: 'Ready', RETURNED_TO_DOCUMENTATION: 'Returned by Process',
  PENDING_PROCESS_REVIEW: 'Waiting for Process', WITH_PROCESS: 'Accepted by Process', TRANSFERRED_TO_PROCESS: 'In progress', COMPLETED: 'Completed',
  CLOSED: 'Closed', LEFT: 'Sent back',
};
export const stationLabel = (s: string) => CASE_LABELS[s] ?? LEAD_STAGE_LABELS[s as keyof typeof LEAD_STAGE_LABELS] ?? s;

/** Reaching one of these finishes the line; nobody waits there. */
const FINISH = new Set(['CONVERTED', 'DISQUALIFIED', 'WON', 'WITH_PROCESS', 'COMPLETED', 'CLOSED', 'LEFT']);
const inSales = (s: string) => STATIONS.indexOf(s) >= 0 && STATIONS.indexOf(s) < STATIONS.indexOf('WON');
const isOpen = (j: Journey) => { const s = j.path.at(-1)![1]; return inSales(s) && !FINISH.has(s); };
export type Kind = 'open' | 'won' | 'lost' | 'case';
/** How far along a station is. The contact stages between New and Qualified have no order of their own, so moving among them is never a step back. */
const phase = (s: string) => (s === 'NEW' ? 0 : s === 'QUALIFIED' ? 2 : inSales(s) ? 1 : s === 'LEFT' ? -1 : s === 'RETURNED_TO_DOCUMENTATION' ? 4 : s === 'PENDING_PROCESS_REVIEW' || s === 'WITH_PROCESS' ? 5 : s === 'TRANSFERRED_TO_PROCESS' || s === 'COMPLETED' ? 6 : 3);
const wentBack = (from: string, to: string) => from !== 'DISQUALIFIED' && to !== 'DISQUALIFIED' && to !== 'CLOSED' && phase(to) < phase(from);
const backWords = (from: string, to: string) => (to === 'RETURNED_TO_DOCUMENTATION' ? 'returned by Process' : !inSales(from) && (inSales(to) || to === 'LEFT') ? 'returned to Sales' : `back to ${stationLabel(to)}`);
/** The step where Documentation accepted the client. */
const winStep = (j: Journey) => j.path.findLastIndex((s, i) => i > 0 && !inSales(s[1]) && inSales(j.path[i - 1][1]));
export const kindOf = (j: Journey): Kind => (j.lost ? 'lost' : j.won !== undefined ? 'won' : isOpen(j) ? 'open' : 'case');

/* ─── Days ─────────────────────────────────────────────────────────────── */

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
/** How much of the Indian day has passed, 0 to 1. */
const partOfDay = (now: string) => ((Date.parse(now) + IST) % DAY) / DAY;
/** The Indian calendar day `back` days before now, as a UTC date. */
export const dayBefore = (now: string, back: number) => new Date(Math.floor((Date.parse(now) + IST) / DAY) * DAY - back * DAY);
/** The close of that day as days ago. Today is not over: it is now. */
export const closeOf = (now: string, back: number) => (back === 0 ? 0 : partOfDay(now) + back - 1);

/** Where each month begins, as days ago. */
export function months(now: string, days: number): { ago: number; name: string }[] {
  const out = [];
  for (let back = days; back >= 0; back--) {
    const d = dayBefore(now, back), ago = partOfDay(now) + back;
    if (d.getUTCDate() === 1 && ago < days) out.push({ ago, name: d.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) });
  }
  return out;
}

/** How many clients stood at each station at the close of each day: `[back][station]`. Every path is walked once, from its last step back. */
export function standingByDay(data: JourneyData): Record<string, number>[] {
  const closes = Array.from({ length: data.days + 1 }, (_, back) => closeOf(data.now, back)), days = closes.map((): Record<string, number> => ({}));
  for (const { path } of data.journeys) for (let i = path.length - 1, back = 0; i >= 0; i--) {
    const [ago, s] = path[i];
    for (; closes[back] <= ago; back++) days[back][s] = (days[back][s] ?? 0) + 1;
  }
  return days;
}

/* ─── Drawing ──────────────────────────────────────────────────────────── */

export interface Band { top: number; height: number }
export interface Point { x: number; y: number; /** The way here has no recorded date. */ undated?: boolean; /** The way here went back to an earlier phase: how to say it. */ back?: string }
export interface Drawn { journey: Journey; kind: Kind; points: Point[]; width: number; /** 'stop': lost or closed. 'arrive': won or completed. */ end?: 'stop' | 'arrive'; /** Where Documentation accepted the client. */ win?: Point }

/** A move is drawn over this many days and ends on its recorded date. */
const SLANT = 0.9;
const LINE = 1.5;
/** Room between a line that leaves a lane and the next one in it, in days. */
const BREATH = 1;

interface Stay { station: string; from: number; to: number; /** Still there. */ now: boolean; width: number; lane: number }

/** Everyone waiting today gets a lane of their own, newest on top; those who left share what is free. */
function pack(stays: Stay[]): { widths: number[]; waiting: number } {
  const lanes: { free: number; until: number; width: number }[] = [];
  const now = stays.filter(s => s.now).sort((a, b) => a.from - b.from);
  const past = stays.filter(s => !s.now).sort((a, b) => b.from - a.from);
  now.forEach((s, i) => { s.lane = i; lanes.push({ free: Infinity, until: s.from, width: s.width }); });
  for (const s of past) {
    let i = lanes.findIndex(l => l.free >= s.from && l.until + BREATH <= s.to);
    if (i < 0) i = lanes.push({ free: Infinity, until: -Infinity, width: 0 }) - 1;
    s.lane = i;
    lanes[i].free = s.to - BREATH;
    lanes[i].width = Math.max(lanes[i].width, s.width);
  }
  return { widths: lanes.map(l => l.width), waiting: now.length };
}

/** The centre of each lane: evenly apart for plain lines, by thickness for weighted ones. */
function centres(widths: number[], waiting: number, band: Band, pitch: number): number[] {
  const n = widths.length;
  if (widths[0] <= LINE && widths.every(w => w === widths[0])) {
    const room = band.height - 4, fit = Math.min(pitch, room / Math.max(1, n - 1)), even = fit >= 3 ? Math.floor(fit) : fit;
    // Lanes only the past needs make way: those who wait now stay 4 px apart wherever the band is high enough.
    const tight = even < 4 && waiting > 1 && 4 * waiting <= room, step = tight ? 4 : even, rest = tight ? (room - 4 * (waiting - 1)) / (n - waiting) : even;
    const down = (i: number) => (i < waiting ? i * step : (waiting - 1) * step + (i - waiting + 1) * rest);
    const top = band.top + (band.height - down(n - 1)) / 2;
    // On whole pixels a 1.5 px line looks the same in every lane.
    return widths.map((_, i) => (step >= 3 ? Math.round(top) - 0.25 : top) + down(i));
  }
  const room = band.height - 6, thick = sum(widths), gap = Math.min(4, (room - thick) / Math.max(1, n - 1));
  let y = band.top + (band.height - thick - gap * (n - 1)) / 2;
  return widths.map(w => { const c = y + w / 2; y += w + gap; return c; });
}

const thickness = (value: number | undefined, largest: number) => (value ? 2 + (10 * value) / largest : LINE);
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

/**
 * Every journey as points. `weighted` draws open deals 2 to 12 px thick by value, all thinner by the same factor where a station
 * could not hold them. `shared` starts won journeys at x 0 and stops them at the win; `days` is then the longest of them.
 */
export function layOut(journeys: Journey[], o: { bands: Map<string, Band>; width: number; days: number; pitch: number; weighted?: boolean; shared?: boolean }): Drawn[] {
  const largest = Math.max(1, ...journeys.map(j => j.value ?? 0));
  const x = (ago: number) => Math.round(o.width * (1 - ago / o.days) * 10) / 10, slant = Math.round((SLANT * o.width) / o.days);
  const all = journeys.map(journey => {
    const width = o.weighted ? thickness(journey.value, largest) : LINE;
    const shift = o.shared ? o.days - journey.path[0][0] : 0;
    const steps = o.shared ? journey.path.slice(0, winStep(journey) + 1) : journey.path;
    const stays: Stay[] = steps.map(([ago, station], i) => {
      const next = steps[i + 1], now = !next && !FINISH.has(station) && !o.shared;
      // Before an undated move, all that is known is the day the client arrived.
      const to = next ? (next[2] ? ago : next[0]) : ago - BREATH;
      return { station, from: ago + shift, to: now ? 0 : to + shift, now, width, lane: 0 };
    });
    return { journey, width, stays, steps };
  });

  const byStation = new Map<string, Stay[]>();
  for (const s of all.flatMap(a => a.stays)) { const l = byStation.get(s.station); if (l) l.push(s); else byStation.set(s.station, [s]); }
  const lanes = [...byStation].flatMap(([station, stays]) => { const band = o.bands.get(station); return band ? [{ station, band, ...pack(stays) }] : []; });
  const thin = o.weighted ? Math.min(1, ...lanes.map(l => (l.band.height - 6) / (sum(l.widths) + l.widths.length - 1))) : 1;
  const ys = new Map(lanes.map(l => [l.station, centres(l.widths.map(w => w * thin), l.waiting, l.band, o.pitch)]));

  return all.map(({ journey, width, stays, steps }) => {
    const points: Point[] = [], winAt = journey.won === undefined ? -1 : winStep(journey);
    let y = 0, end: Drawn['end'], win: Point | undefined;
    stays.forEach((s, i) => {
      const undated = !!steps[i][2], next = steps[i + 1], at = x(s.from);
      // Closed cases stop where they stood; those sent back out of sight turn up and end.
      if (s.station === 'CLOSED') end = 'stop';
      else if (s.station === 'LEFT') y -= 12;
      else y = ys.get(s.station)?.[s.lane] ?? y;
      points.push({ x: at, y, ...(undated && { undated }), ...(i > 0 && wentBack(stays[i - 1].station, s.station) && { back: backWords(stays[i - 1].station, s.station) }) });
      if (i === winAt) win = { x: at, y };
      if (i === stays.length - 1) {
        if (s.station === 'DISQUALIFIED') end = 'stop';
        else if (!o.shared && (s.station === 'WON' || s.station === 'WITH_PROCESS' || s.station === 'COMPLETED')) end = 'arrive';
        points.push({ x: s.now ? o.width : at, y });
      } else if (next[2]) points.push({ x: at, y });
      else { const to = x(stays[i + 1].from); points.push({ x: Math.max(at, stays[i + 1].station === 'CLOSED' ? to : to - slant), y }); }
    });
    // One shape for every mode, so a line can move from one to the other.
    if (o.shared) { const { x: endX, y: endY } = points.at(-1)!; while (points.length < journey.path.length * 2) points.push({ x: endX, y: endY }); }
    return { journey, kind: kindOf(journey), points, width: width * thin, end, win };
  });
}

const n = (v: number) => String(Math.round(v * 100) / 100);
/** The line as SVG path data: the recorded part, and apart from it the moves without a date. Drawn from today back, so the dashes of neighbours line up. */
export const pathData = (points: Point[]) => points.map((p, i) => `${i < points.length - 1 && !points[i + 1].undated ? 'L' : 'M'}${n(p.x)} ${n(p.y)}`).reverse().join('');
export const undatedData = (points: Point[]) => points.map((p, i) => (p.undated && i ? `M${n(points[i - 1].x)} ${n(points[i - 1].y)}L${n(p.x)} ${n(p.y)}` : '')).join('');
/** The moves that went back to an earlier phase, each as [from, to]. */
export const turnsBack = (points: Point[]) => points.flatMap((p, i) => (p.back ? [[points[i - 1], p] as const] : []));

/** How far a spot is from a line. */
export function distance(points: Point[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], dx = points[i].x - a.x, dy = points[i].y - a.y, len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return best;
}

/** Does a line run through a word that stands between `from` and `to`, centred on `y`? */
export const strikes = (points: Point[], word: { from: number; to: number; y: number }): boolean => points.some((b, i) => {
  const a = points[i - 1];
  if (!a || a.x > word.to || b.x < word.from) return false;
  const at = (x: number) => a.y + ((b.y - a.y) * (Math.min(b.x, Math.max(a.x, x)) - a.x)) / (b.x - a.x);
  const ys = b.x > a.x ? [at(word.from), at(word.to)] : [a.y, b.y];
  return Math.min(...ys) < word.y + 7 && Math.max(...ys) > word.y - 7;
});

/** The longest flat stretch inside the drawing: where a name fits. */
export function flattest(points: Point[], width: number): Point {
  let best = { x: 0, y: 0 }, longest = -1;
  for (let i = 1; i < points.length; i++) {
    const a = Math.max(0, points[i - 1].x), b = Math.min(width, points[i].x);
    if (points[i].y === points[i - 1].y && b - a > longest) { longest = b - a; best = { x: (a + b) / 2, y: points[i].y }; }
  }
  return best;
}

/**
 * Row heights that give every waiting client a lane, 6 px apart or as close as `budget` allows: 276 px keep the section within 560.
 * Past 11 stations rows of 22 px do not fit in that: they are 18 px high, and get up to 300 px where lanes would come under 4 px.
 */
export function bandHeights(counts: number[], budget = 276, min = counts.length > 11 ? 18 : 22, most = min === 18 ? 300 : budget): { heights: number[]; pitch: number } {
  const at = (p: number) => counts.map(c => Math.max(min, Math.ceil(8 + c * p)));
  let p = 6;
  while (sum(at(p)) > (p > 4 ? budget : most) && at(p).some(h => h > min)) p *= 0.94;
  return { heights: at(p), pitch: p };
}

/* ─── Words on the drawing ─────────────────────────────────────────────── */

export type WordKind = 'won' | 'lost' | 'returned' | 'closed' | 'completed' | 'undated';
interface Box { from: number; to: number; y: number }
/** What is to be said at a mark, longest text first. */
export interface Word { kind: WordKind; x: number; y: number; texts: string[]; /** The journey's own line. */ line: Point[]; /** How far below the mark it may stand, in the order to try. */ downs?: number[]; /** Dots of its own, which it may stand by. */ marks?: Point[] }
export interface PlacedWord extends Box { kind: WordKind; text: string; x: number; /** Ends at x instead of starting there. */ left: boolean }

const DOWNS: Partial<Record<WordKind, number[]>> = { closed: [0, 14, -14], undated: [9, -9] };
const LEFT: Partial<Record<WordKind, boolean[]>> = { undated: [true], returned: [true, false] };

/** Marks this close along the days are one spot: a word that names nobody is true of both. */
const SPOT = 6;
/** How far a mark is from where a word would stand. */
const gap = (mark: { x: number; y: number }, s: Box) => Math.hypot(Math.max(s.from - mark.x, 0, mark.x - s.to), mark.y - s.y);

/**
 * Puts each word beside its mark, from the right and lowest first. It covers no other word and stays clearly nearer its own mark than any other,
 * so a name is never read as a neighbour's. It keeps off its own line and off dotted ones: dots that run through a word look like the same story. Past a dozen of a kind, the latest speaks for all.
 * `marks` are the dots drawn on the sheet, whether or not anything is said at them.
 */
export function placeWords(words: Word[], o: { width: number; dotted: Point[][]; taken: Box[]; marks?: Point[] }): PlacedWord[] {
  const taken = [...o.taken], spoke: Word[] = [], sorted = [...words].sort((a, b) => b.x - a.x || b.y - a.y);
  const kinds = new Map<WordKind, { first: Word; n: number }>();
  for (const w of sorted) { const k = kinds.get(w.kind); if (k) k.n++; else kinds.set(w.kind, { first: w, n: 1 }); }
  const speaks = (w: Word) => { const k = kinds.get(w.kind)!; return k.n <= 12 || w === k.first; };
  const bare = (w: Word, text: string) => text === w.kind || w.kind === 'undated';
  /** Would the word here cover someone else's mark, or say again what was just said at this spot? */
  const covers = (w: Word, s: PlacedWord) => {
    const same = (v: { x: number }) => bare(w, s.text) && Math.abs(v.x - w.x) < SPOT, near = (m: { x: number; y: number }) => gap(m, s) < gap(w, s) + 4;
    return words.some(v => v !== w && !(v.kind === w.kind && same(v)) && near(v))
      // A dot at this spot is spoken for when it belongs to a word that says the same.
      || !!o.marks?.some(m => !w.marks?.includes(m) && !(same(m) && words.some(v => v.kind === w.kind && same(v) && v.marks?.includes(m))) && near(m))
      || spoke.some(v => v.kind === w.kind && same(v) && Math.abs(v.y - w.y) < 14);
  };
  return sorted.filter(speaks).flatMap(w => {
    const free = w.texts.flatMap(text => (w.downs ?? DOWNS[w.kind] ?? [0]).flatMap(down => (LEFT[w.kind] ?? [false, true]).map((left): PlacedWord => {
      const long = text.length * 6.4 + 6, x = left ? w.x - 12 : w.x + 9, from = left ? x - long : x;
      return { kind: w.kind, text, x, y: w.y + down, left, from, to: from + long };
    }))).filter(s => s.from >= 0 && s.to <= o.width && !taken.some(t => Math.abs(t.y - s.y) < 14 && t.from < s.to && s.from < t.to)
      && !covers(w, s));
    // Where every spot crosses a line the shortest text stands; under a bundle of dotted lines one word is enough.
    const spot = free.find(s => ![w.line, ...o.dotted].some(l => strikes(l, s))) ?? (w.kind === 'undated' ? undefined : free.find(s => s.text === w.texts.at(-1)));
    if (spot) taken.push(spot);
    if (spot && bare(w, spot.text)) spoke.push(w);
    return spot ?? [];
  });
}

/* ─── Words ────────────────────────────────────────────────────────────── */

const spell = (d: number) => (d < 0.95 ? 'under a day' : `${formatNumber(Math.round(d))} ${Math.round(d) === 1 ? 'day' : 'days'}`);

/** In a sentence the department says more than its first stage. */
const spoken = (s: string) => ({ ACTIVE: 'Documentation', DOCUMENTATION_READY: 'Ready for Process', TRANSFERRED_TO_PROCESS: 'Process' }[s] ?? stationLabel(s));

/** The journey in one sentence, from recorded dates only: "New for 2 days, Follow-Up for 44 days so far." */
export function story(j: Journey): string {
  const last = j.path.at(-1)!, parts: string[] = [];
  j.path.forEach(([ago, station, undated], i) => {
    const next = j.path[i + 1], label = spoken(station);
    if (next) parts.push(next[2] ? `${label} from ${spell(ago)} ago` : `${label} for ${spell(ago - next[0])}`);
    else if (undated) parts.push(`now ${label}, date not recorded`);
    else if (station === 'WON') parts.push(j.created === undefined ? 'then won' : `won in ${spell(j.created - ago)}`);
    else if (FINISH.has(station)) parts.push(`${label.toLowerCase().replace('process', 'Process')} ${spell(ago)} ago`);
    else parts.push(`${label} for ${spell(ago)} so far`);
  });
  const shown = parts.length > 5 ? [`${parts.length - 4} earlier stages`, ...parts.slice(-4)] : parts;
  const won = j.won !== undefined && j.created !== undefined && last[1] !== 'WON' ? ` Won in ${spell(j.created - j.won)}.` : '';
  const text = shown.join(', ');
  return `${text[0].toUpperCase()}${text.slice(1)}.${won}`;
}
