/** How urgent a component is: calendar days to its Proposed Date, by India's calendar. The server sorts and counts by the same days (status-rules.ts). */
import type { ComponentProcessStatus, ComponentResult } from '../types';

export type DueKind = 'over' | 'urgent' | 'soon' | 'none' | 'track' | 'idle' | 'done' | 'late' | 'closed';
export interface DuePart {
  processStatus?: ComponentProcessStatus;
  deadline?: { actualDate: string; proposedDate: string | null } | null;
  result?: ComponentResult;
  /** Process finished the whole case. */
  closed?: boolean;
  assigned?: boolean;
}
export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** Made once: making one costs half a millisecond, and every row asks. */
const indianDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
export const todayInIndia = () => indianDay.format(Date.now());
const daysTo = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function dueOf(p: DuePart, today: string, setsDates: boolean): { kind: DueKind; words: string; left: number } {
  const is = (kind: DueKind, words: string, left = Infinity) => ({ kind, words, left });
  if (p.processStatus === 'COMPLETED') {
    const late = p.result?.daysLate;
    return late == null ? is('done', 'Completed, no dates') : late > 0 ? is('late', `Completed, ${plural(late, 'day')} late`) : is('done', 'Completed on time');
  }
  if (p.closed) return is('closed', 'Case complete');
  const by = p.deadline && (p.deadline.proposedDate ?? p.deadline.actualDate);
  if (!by) return p.assigned === false ? is('idle', 'Assign somebody first') : is('none', setsDates ? 'Needs dates' : 'Waiting for dates');
  const left = daysTo(today, by);
  if (left < 0) return is('over', `Overdue, ${plural(-left, 'day')} late`, left);
  if (left <= 2) return is('urgent', left ? `Urgent, ${plural(left, 'day')} left` : 'Urgent, due today', left);
  return left <= 7 ? is('soon', `Due soon, ${left} days left`, left) : is('track', `On track, ${left} days left`, left);
}

/** Overdue, due in 0 to 7 days, without dates, on track, over. */
export const groupOf = (kind: DueKind) => ({ over: 0, urgent: 1, soon: 1, none: 2, track: 3, idle: 3, done: 4, late: 4, closed: 4 })[kind];
export const byUrgency = (a: ReturnType<typeof dueOf>, b: ReturnType<typeof dueOf>) => groupOf(a.kind) - groupOf(b.kind) || (a.left === b.left ? 0 : a.left - b.left);
export const howItWent = (daysLate: number | null) => (daysLate === null ? 'no dates' : daysLate ? `${plural(daysLate, 'day')} late` : 'on time');
