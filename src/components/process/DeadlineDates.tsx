import './deadlines.css';
import { countOffice, days, deadlineState, dmy, safetyLeft } from '../../domain/deadline';
import type { DeadlineView, OfficeCalendar } from '../../types';

export const STATE_WORDS = {
  PAST_ACTUAL: ['Past Actual', 'late'], PAST_PROPOSED: ['Past Proposed', 'warn'], DUE_SOON: ['Due soon', 'warn'],
  UNDATED: ['Undated', 'late'], NOT_DUE: ['Not due yet', 'calm'],
} as const;

/** The second line of a component: our date on the left, the government's on the right, always by name. */
export function DeadlineDates({ deadline: d, cal, done = false, bare = false }: { deadline?: DeadlineView | null; cal: OfficeCalendar; done?: boolean; /** The state stands elsewhere already. */ bare?: boolean }) {
  if (done && !d) return null;
  const { today } = cal;
  const st = deadlineState(d ?? undefined, cal);
  const [label, tone] = done ? ['Completed', 'good'] : STATE_WORDS[st];
  const left = (day: string) => { const n = countOffice(today, day, cal); return n ? days(n) : 'today'; };
  const ours = !d?.proposedDate ? '' : done ? '' : st === 'PAST_ACTUAL' ? ', passed'
    : st === 'PAST_PROPOSED' ? `, passed. ${days(safetyLeft(d.actualDate, cal), 'safety day')} left`
    : d.proposedDate === today ? ', today' : `, ${left(d.proposedDate)} left`;
  const theirs = !d || done ? '' : st === 'PAST_ACTUAL' ? ', passed' : d.actualDate === today ? ', today' : `, ${left(d.actualDate)}`;
  return (
    <div className="dl-dates">
      <div className="dl-ours">
        {!bare && <><span className={`dl-${tone}`} style={{ fontWeight: 600 }}>{label}</span>{' · '}</>}
        {!d ? 'No Proposed Date until the Actual Date is known'
          : !d.proposedDate ? 'No room for a Proposed Date'
          : <>Proposed Date <b>{dmy(d.proposedDate)}</b>{ours}</>}
      </div>
      <span className={`dl-gov${d ? '' : ' dl-gov--none'}`}>
        <i>Government</i>
        <span>{d ? <>Actual Date <b>{dmy(d.actualDate)}</b>{theirs}</> : 'No Actual Date'}</span>
      </span>
    </div>
  );
}
