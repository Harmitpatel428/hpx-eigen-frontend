import { AlarmClock, AlertTriangle, CalendarDays, CalendarOff, CheckCircle2, CircleAlert } from 'lucide-react';
import { dmy } from '../../domain/deadline';
import { dueOf, plural, todayInIndia, type DueKind, type DuePart } from '../../domain/due';
import type { ComponentProcessStatus, StatusFields } from '../../types';
import { COMPONENT_STATUS } from './componentStatus';
import './component-status.css';

const ICON: Record<DueKind, typeof AlarmClock> = {
  over: CircleAlert, urgent: AlertTriangle, soon: AlarmClock, none: CalendarOff, idle: CalendarOff, track: CalendarDays, done: CheckCircle2, late: CheckCircle2, closed: CheckCircle2,
};

/** How urgent it is, in words, icon and colour, with both dates beside it. Only Overdue is strong red. */
export function DueLine({ part, setsDates, show, waits }: { part: DuePart; setsDates: boolean; /** In a list: the words alone, or short words (the heading says the rest) with both dates. */ show?: 'words' | 'cells'; /** Why nobody can work on it yet, instead of how urgent it is. */ waits?: string }) {
  const today = todayInIndia(), { kind, words } = waits ? { kind: 'idle' as const, words: waits } : dueOf(part, today, setsDates), Icon = ICON[kind];
  const open = !['done', 'late', 'closed'].includes(kind), dates = part.processStatus === 'COMPLETED' && part.result ? part.result : part.deadline;
  if (show) return (
    <div className={`cs-due ${show === 'cells' ? 'ct-due' : 'c-due'}`} data-kind={kind}>
      <span className="cs-due-w"><Icon size={16} aria-hidden="true" />{show === 'cells' ? words.replace(/^(Overdue|Urgent|Due soon|On track), (.)/, (_, _w, c: string) => c.toUpperCase()) : words}</span>
      {show === 'cells' && <>
        {dates?.proposedDate && <span>Proposed <b>{dmy(dates.proposedDate)}</b></span>}
        {dates?.actualDate && <span>Actual <b>{dmy(dates.actualDate)}</b></span>}
        {open && dates?.actualDate && !dates.proposedDate && <span>Counted to the Actual Date</span>}
        {open && dates?.actualDate && dates.actualDate < today && <span className="cs-due-gov">Government date passed</span>}
      </>}
    </div>
  );
  return (
    <div className="cs-due" data-kind={kind}>
      <span className="cs-due-w"><Icon size={16} aria-hidden="true" />{words}</span>
      {dates?.proposedDate && <span className="cs-due-d">Proposed Date <b>{dmy(dates.proposedDate)}</b></span>}
      {dates?.actualDate && <span className="cs-due-d">Actual Date <b>{dmy(dates.actualDate)}</b></span>}
      {open && dates?.actualDate && !dates.proposedDate && <span className="cs-due-d">Counted to the Actual Date</span>}
      {open && dates?.actualDate && dates.actualDate < today && <span className="cs-due-gov">Government date passed</span>}
    </div>
  );
}

type Part = StatusFields & { processStatus?: ComponentProcessStatus };
/** Without a list of statuses, and before the first one is chosen in a firm without one, the three plain words stay. */
export const statusName = (p: Part) => p.status?.name ?? (p.canChangeStatus || p.usualNext ? 'Not set' : COMPONENT_STATUS[p.processStatus ?? 'NOT_STARTED'].label);
export const stageLine = ({ status: s, claimCycle = 1 }: Part) => (!s ? 'Status' : s.stage === 'CLAIM' ? `Claim, cycle ${claimCycle}` : 'Application');

export function StatusTags({ part, blocked = 0 }: { part: Part; blocked?: number }) {
  return (
    <>
      {part.status?.oldList && <> <span className="cs-tag">Old list</span></>}
      {part.status?.archived && <> <span className="cs-tag">Archived</span></>}
      {blocked > 0 && <> <span className="cs-tag" data-tone="bad">{plural(blocked, 'document')} blocked</span></>}
    </>
  );
}

export function StatusCell({ part, blocked }: { part: Part; blocked?: number }) {
  return (
    <div className="cs-stat">
      <div className="cs-small">{stageLine(part)}</div>
      <div className="cs-stat-n">{statusName(part)}<StatusTags part={part} blocked={blocked} /></div>
      {part.usualNext && <div className="cs-small">Usual next: {part.usualNext}</div>}
    </div>
  );
}
