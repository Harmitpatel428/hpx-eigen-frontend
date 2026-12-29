/**
 * The two dates of a component: the government's Actual Date and our earlier Proposed Date.
 * A copy of the server's src/domain/deadline.ts, for an answer while typing; the server decides.
 * Both run against the same deadline.cases.json. Days are 'YYYY-MM-DD' and sort as text.
 */
import type { ClosingView, ComponentState, DeadlineState, DeadlineView, NewDates, OfficeCalendar } from '../types';

const YEARS = 10, SOON = 3;

export const dmy = (day: string) => day.split('-').reverse().join('/');
export const days = (n: number, what = 'office day') => `${n} ${what}${n === 1 ? '' : 's'}`;
export const longDay = (day: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(day)).replace(/^(\w+) /, '$1, ');

const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
export const holidayOn = (day: string, cal: OfficeCalendar) => cal.holidays.find(h => h.date === day);
export const isOffice = (day: string, cal: OfficeCalendar) => cal.workingWeekdays.includes(new Date(day).getUTCDay()) && !holidayOn(day, cal);
/** `n` office days later, or earlier when negative. */
function walk(day: string, n: number, cal: OfficeCalendar) {
  for (let left = Math.abs(n); left > 0;) { day = shift(day, Math.sign(n)); if (isOffice(day, cal)) left--; }
  return day;
}
/** Office days after `from`, up to and including `to`. */
export function countOffice(from: string, to: string, cal: OfficeCalendar) {
  let n = 0;
  for (let day = shift(from, 1); day <= to; day = shift(day, 1)) if (isOffice(day, cal)) n++;
  return n;
}

export const lastOfficeDay = (actual: string, cal: OfficeCalendar) => isOffice(actual, cal) ? actual : walk(actual, -1, cal);
export const safetyDays = (proposed: string, actual: string, cal: OfficeCalendar) => countOffice(proposed, lastOfficeDay(actual, cal), cal);
/** Safety days not used up yet, today included. */
export const safetyLeft = (actual: string, cal: OfficeCalendar) => countOffice(shift(cal.today, -1), lastOfficeDay(actual, cal), cal);
const latestProposed = (actual: string, cal: OfficeCalendar) => walk(lastOfficeDay(actual, cal), -cal.safety.minimum, cal);

/** Ask these two before anything that counts days: a year like 9999 is counted day by day, one like 20261 for ever. */
export function actualError(actual: string, cal: OfficeCalendar): string | null {
  const edge = (years: number) => `${Number(cal.today.slice(0, 4)) + years}${cal.today.slice(4)}`;
  return actual.length !== 10 || actual < edge(-YEARS) || actual > edge(YEARS) ? 'Check the year of the Actual Date.' : null;
}
export function suggestProposed(actual: string, cal: OfficeCalendar): string | null {
  const wished = walk(lastOfficeDay(actual, cal), -cal.safety.suggested, cal);
  if (wished >= cal.today) return wished;
  if (latestProposed(actual, cal) < cal.today) return null;
  return isOffice(cal.today, cal) ? cal.today : walk(cal.today, 1, cal);
}
export function proposedError(proposed: string, actual: string, cal: OfficeCalendar): string | null {
  if (!proposed) return 'Choose a Proposed Date.';
  if (proposed.length !== 10) return 'Check the year of the Proposed Date.';
  if (proposed < cal.today) return 'The Proposed Date is in the past.';
  if (proposed >= actual) return 'The Proposed Date must be before the Actual Date.';
  if (!isOffice(proposed, cal)) {
    const name = holidayOn(proposed, cal)?.name;
    return `The office is closed on ${dmy(proposed)}${name ? `, ${name}` : ''}. Choose a working day.`;
  }
  const latest = latestProposed(actual, cal);
  return proposed > latest ? `Keep at least ${cal.safety.minimum} safety days. The latest day you can choose is ${dmy(latest)}.` : null;
}

/** In the order of risk, which is also the order of the list; what is over comes last. */
export const STATES: ComponentState[] = ['PAST_ACTUAL', 'PAST_PROPOSED', 'DUE_SOON', 'FILED', 'UNDATED', 'NOT_DUE', 'COMPLETED', 'STOPPED'];
export function deadlineState(d: DeadlineView | undefined, cal: OfficeCalendar): DeadlineState {
  if (!d) return 'UNDATED';
  if (cal.today > d.actualDate) return 'PAST_ACTUAL';
  if (!d.proposedDate) return 'DUE_SOON';
  if (cal.today > d.proposedDate) return 'PAST_PROPOSED';
  return cal.today >= walk(d.proposedDate, -SOON, cal) ? 'DUE_SOON' : 'NOT_DUE';
}

export const componentState = (d: DeadlineView | undefined | null, cal: OfficeCalendar, done: boolean, c?: ClosingView | null): ComponentState =>
  c?.stopped ? 'STOPPED' : done ? 'COMPLETED' : c?.filed ? 'FILED' : deadlineState(d ?? undefined, cal);
export const isOver = (s: ComponentState) => s === 'COMPLETED' || s === 'STOPPED';

/** The latest Proposed Date somebody can still ask for; null when none fits after the present one. */
export function latestToAsk(d: DeadlineView | undefined | null, cal: OfficeCalendar): string | null {
  if (!d?.proposedDate) return null;
  const latest = latestProposed(d.actualDate, cal);
  return latest > d.proposedDate && latest > cal.today ? latest : null;
}
/** The last day a next step may name: any day while it is Not due yet, then the next office day. */
export const lastStepDay = (d: DeadlineView | undefined | null, cal: OfficeCalendar) =>
  deadlineState(d ?? undefined, cal) === 'NOT_DUE' ? walk(d!.proposedDate!, -SOON, cal) : walk(cal.today, 1, cal);
export const nextOfficeDay = (cal: OfficeCalendar) => walk(cal.today, 1, cal);

/** "by the end of 05/01/2027", or "by 13:00 on 29/01/2027" on the last days. */
export function untilWords(moment: string): string {
  const india = new Date(Date.parse(moment) + 330 * 60_000).toISOString();
  return india.slice(11, 16) === '00:00' ? `by the end of ${dmy(shift(india.slice(0, 10), -1))}` : `by ${india.slice(11, 16)} on ${dmy(india.slice(0, 10))}`;
}

/** What a manager is typing for a component that has no dates yet. */
export interface DraftDates { actualDate: string; proposedDate: string; source: string; noRoomReason: string }
export const NO_DATES: DraftDates = { actualDate: '', proposedDate: '', source: '', noRoomReason: '' };

/** What the typed dates amount to: in words, and whether they can be saved. */
export function checkDates(v: DraftDates, cal: OfficeCalendar) {
  const said = (say: string, tone?: 'bad' | 'wait', ok = false, room: 'fits' | 'none' | 'passed' | null = null) => ({ say, tone, room, ready: ok && !!v.source.trim() });
  if (!v.actualDate) return said('Type the Actual Date first. We then suggest a Proposed Date.');
  const wrong = actualError(v.actualDate, cal);
  if (wrong) return said(wrong, 'bad');
  if (v.actualDate < cal.today) return said('This Actual Date has passed. It is saved as Past Actual.', 'bad', true, 'passed');
  if (!suggestProposed(v.actualDate, cal)) return said('No room for a Proposed Date. You can still save it with the reason.', 'wait', !!v.noRoomReason.trim(), 'none');
  const bad = proposedError(v.proposedDate, v.actualDate, cal);
  return bad ? said(bad, 'bad', false, 'fits') : said(`${days(safetyDays(v.proposedDate, v.actualDate, cal), 'safety day')} between the two dates.`, undefined, true, 'fits');
}

/** A new Actual Date brings our suggestion with it. */
export const withActual = (v: DraftDates, actualDate: string, cal: OfficeCalendar): DraftDates =>
  ({ ...v, actualDate, proposedDate: actualDate && !actualError(actualDate, cal) && actualDate >= cal.today ? suggestProposed(actualDate, cal) ?? '' : '' });

export function toNewDates(v: DraftDates, cal: OfficeCalendar): NewDates {
  const { room } = checkDates(v, cal);
  return { actualDate: v.actualDate, proposedDate: v.proposedDate || null, source: v.source.trim(), ...(room === 'none' ? { noRoomReason: v.noRoomReason.trim() } : {}) };
}

/** In a list, a date without room has nowhere to say why. */
export const readyInList = (v: DraftDates, cal: OfficeCalendar) => { const c = checkDates(v, cal); return c.ready && c.room === 'fits'; };
