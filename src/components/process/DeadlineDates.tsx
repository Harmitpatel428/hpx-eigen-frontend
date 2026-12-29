import './deadlines.css';
import { componentState, countOffice, days, dmy, isOver, safetyLeft } from '../../domain/deadline';
import type { ClosingView, ComponentState, DeadlineView, OfficeCalendar } from '../../types';

export const STATE_WORDS = {
  PAST_ACTUAL: ['Past Actual', 'late'], PAST_PROPOSED: ['Past Proposed', 'warn'], DUE_SOON: ['Due soon', 'warn'],
  FILED: ['Filed, to be checked', 'info'], UNDATED: ['Undated', 'late'], NOT_DUE: ['Not due yet', 'calm'], COMPLETED: ['Completed', 'good'], STOPPED: ['Stopped', 'calm'],
} as const;
/** The word for a state, and its colour. */
export const stateWords = (s: ComponentState, c?: ClosingView | null): readonly [string, string] =>
  s !== 'COMPLETED' ? STATE_WORDS[s] : [c?.filed?.late ? 'Completed late' : c?.beforeChecks ? 'Completed before deadline checks' : 'Completed', 'good'];

/** What was filed, or why it was stopped, in place of our date. */
function closed(s: ComponentState, c: ClosingView): string {
  if (s === 'STOPPED') {
    const { late, reason, agreedByName } = c.stopped!; // staff are not told the reason
    return [late && 'After the Actual Date.', reason && `${reason.trim().replace(/\.$/, '')}.`, agreedByName && `Agreed by ${agreedByName}.`].filter(Boolean).join(' ');
  }
  if (!c.filed) return '';
  const filed = `Filed ${dmy(c.filed.on)}, number ${c.filed.number}`;
  return s === 'FILED' ? filed : `${filed}.${c.checkedByName ? ` Checked by ${c.checkedByName}.` : ''}`;
}

/** The second line of a component: our date on the left, the government's on the right, always by name. */
export function DeadlineDates({ deadline: d, cal, done = false, bare = false, closing: c }: { deadline?: DeadlineView | null; cal: OfficeCalendar; done?: boolean; /** The state stands elsewhere already. */ bare?: boolean; closing?: ClosingView | null }) {
  const st = componentState(d, cal, done, c), over = isOver(st);
  if (over && !d && !c) return null;
  const { today } = cal;
  const [label, tone] = stateWords(st, c);
  const ends = c && (over || st === 'FILED') ? closed(st, c) : null;
  const left = (day: string) => { const n = countOffice(today, day, cal); return n ? days(n) : 'today'; };
  const ours = !d?.proposedDate ? '' : over ? '' : st === 'PAST_ACTUAL' ? ', passed'
    : st === 'PAST_PROPOSED' ? `, passed. ${days(safetyLeft(d.actualDate, cal), 'safety day')} left`
    : d.proposedDate === today ? ', today' : `, ${left(d.proposedDate)} left`;
  const theirs = !d || over ? '' : today > d.actualDate ? ', passed' : d.actualDate === today ? ', today' : `, ${left(d.actualDate)}`;
  return (
    <div className="dl-dates">
      <div className="dl-ours">
        {!bare && <><span className={`dl-${tone}`} style={{ fontWeight: 600 }}>{label}</span>{ends !== '' && ' · '}</>}
        {ends !== null ? ends : !d ? 'No Proposed Date until the Actual Date is known'
          : !d.proposedDate ? 'No room for a Proposed Date'
          : <>Proposed Date <b>{dmy(d.proposedDate)}</b>{ours}</>}
      </div>
      {(d || !over) && <span className={`dl-gov${d ? '' : ' dl-gov--none'}`}>
        <i>Government</i>
        <span>{d ? <>Actual Date <b>{dmy(d.actualDate)}</b>{theirs}</> : 'No Actual Date'}</span>
      </span>}
    </div>
  );
}
