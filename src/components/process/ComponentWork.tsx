/** The two-dates way of working on components: a person's list, the top of one component, and what can be pressed. */
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '../notifications/notify';
import { invalidateComponentData, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { fractionFromStatuses } from '../../utils/componentProgress';
import { byUrgency, dueOf, groupOf, todayInIndia, type DuePart } from '../../domain/due';
import { DueLine, StatusCell, statusName } from './DueLine';
import { StatusWindow, type StatusPart, type StatusWindowName } from './StatusWindow';
import type { ComponentDetail, MyComponentRow, SelectedPolicyComponent, StatusFields, UrgentComponent } from '../../types';

/** One window at a time, over whichever list or panel opened it. */
export function useStatusWindow(): [ReactNode, (what: StatusWindowName, part: StatusPart) => void] {
  const [open, setOpen] = useState<{ what: StatusWindowName; part: StatusPart } | null>(null);
  return [open && <StatusWindow {...open} onClose={() => setOpen(null)} />, (what, part) => setOpen({ what, part })];
}

/** Start and Reopen: one press. A refusal means our copy is old. */
export function ActionButton({ selectionId, action, name }: { selectionId: string; action: 'start' | 'reopen'; name?: string }) {
  const qc = useQueryClient(), refresh = () => invalidateComponentData(qc), label = action === 'start' ? 'Start work' : 'Reopen';
  const mut = useMutation({
    mutationFn: () => processService.componentAction(selectionId, action), onSuccess: refresh,
    onError: e => { const { message, status } = extractApiError(e); toast.error(message); if (status && status < 500) void refresh(); },
  });
  return <button type="button" className={`btn ${action === 'start' ? 'btn-primary' : 'btn-secondary'}`} aria-label={name && `${label}: ${name}`} disabled={mut.isPending} onClick={() => mut.mutate()}>{label}</button>;
}

/* ─── My components ─── */
const partOf = (r: MyComponentRow): DuePart => ({ processStatus: r.processStatus, deadline: r.deadline, result: r.result, closed: r.case.frozen });
const isBlocked = (r: MyComponentRow) => r.requirementStatuses.includes('BLOCKED');
export type PendingFilter = '' | 'OVERDUE' | 'TODAY' | 'WEEK' | 'NO_DATES' | 'BLOCKED' | 'COMPLETED' | 'NOT_STARTED' | 'IN_PROGRESS';
type Sorted = { r: MyComponentRow; due: ReturnType<typeof dueOf>; group: number };
const OPEN = ({ group }: Sorted) => group < 4;
const FILTERS: Record<PendingFilter, (s: Sorted) => boolean> = {
  '': OPEN, OVERDUE: s => s.group === 0, TODAY: s => OPEN(s) && s.due.left === 0, WEEK: s => s.group === 1, NO_DATES: s => s.group === 2,
  BLOCKED: s => OPEN(s) && isBlocked(s.r), COMPLETED: s => !OPEN(s),
  // No pill of their own any more; links from before still work.
  NOT_STARTED: s => OPEN(s) && s.r.processStatus === 'NOT_STARTED', IN_PROGRESS: s => OPEN(s) && s.r.processStatus === 'IN_PROGRESS',
};
export const isPendingFilter = (v: string | null): v is PendingFilter => v !== null && Object.hasOwn(FILTERS, v);

/** The most urgent first, and how many of each kind. */
export function sortPending(rows: MyComponentRow[], setsDates: boolean) {
  const today = todayInIndia();
  const all: Sorted[] = rows.map(r => { const due = dueOf(partOf(r), today, setsDates); return { r, due, group: groupOf(due.kind) }; }).sort((a, b) => byUrgency(a.due, b.due));
  return { all, count: (f: PendingFilter) => all.filter(FILTERS[f]).length };
}

const pillOn = { background: 'var(--bg-muted)', color: 'var(--text-primary)', borderColor: 'var(--text-primary)' };
export function Pill({ on, label, count, late, onClick }: { on: boolean; label: string; count?: number; late?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`stage-pill${on ? ' stage-pill--active' : ''}`} style={on ? pillOn : undefined}>
      {label}{count !== undefined && <span className={`stage-pill-count${late && count ? ' sh-late' : ''}`}>{count}</span>}
    </button>
  );
}

export function PendingPills({ filter, onFilter, count, setsDates }: { filter: PendingFilter; onFilter: (f: PendingFilter) => void; count?: (f: PendingFilter) => number; setsDates: boolean }) {
  const pills: [PendingFilter, string, boolean?][] = [
    ['', 'All open'], ['OVERDUE', 'Overdue', true], ['TODAY', 'Due today'], ['WEEK', 'Due in 7 days'], ['NO_DATES', setsDates ? 'Needs dates' : 'Waiting for dates'], ['BLOCKED', 'Blocked'], ['COMPLETED', 'Completed'],
    ...(filter === 'NOT_STARTED' ? [[filter, 'Not started'] as [PendingFilter, string]] : filter === 'IN_PROGRESS' ? [[filter, 'In progress'] as [PendingFilter, string]] : []),
  ];
  return <>{pills.map(([key, label, late]) => <Pill key={key} on={filter === key} label={label} late={late} count={count?.(key)} onClick={() => onFilter(filter === key ? '' : key)} />)}</>;
}

export function PendingRows({ all, filter, search, setsDates, userId, onOpen }: { all: Sorted[]; filter: PendingFilter; search: string; setsDates: boolean; userId?: string; onOpen: (selectionId: string) => void }) {
  const [win, open] = useStatusWindow(), q = search.trim().toLowerCase();
  const rows = all.filter(FILTERS[filter]).filter(({ r }) => !q || [r.case.company, r.case.caseNumber, r.policyName, r.componentName, r.status?.name].some(v => v?.toLowerCase().includes(q)));
  if (!rows.length) return <div className="cs-box"><p className="cs-small" style={{ padding: '40px 0', textAlign: 'center' }}>{q ? 'No component matches your search.' : 'No component is in this group now.'}</p></div>;
  const heads = ['Overdue', 'Due in 7 days', setsDates ? 'Needs dates' : 'Waiting for dates', 'On track', 'Completed'];
  const groups = heads.map((head, g) => ({ head, rows: rows.filter(x => x.group === g) })).filter(g => g.rows.length);
  return (
    <div className="cs-box">
      {groups.map(({ head, rows }) => (
        <section key={head} aria-label={head}>
          <h2 className="cs-group">{head}<span>{rows.length}</span></h2>
          {rows.map(({ r }) => {
            const client = r.case.company || 'Company not set', part = { selectionId: r.selectionId, about: [r.componentName, client, r.case.caseNumber].filter(Boolean).join(' · '), assigneeId: userId, deadline: r.deadline };
            const name = `${r.componentName}, ${client}`, working = r.processStatus !== 'COMPLETED' && !r.case.frozen;
            return (
              <div key={r.selectionId} className="cs-row" data-testid="pending-row">
                <div className="cs-pair"><button type="button" className="cs-open" onClick={() => onOpen(r.selectionId)}>{client}</button>{r.case.caseNumber && <div className="cs-small">{r.case.caseNumber}</div>}</div>
                <div className="cs-pair"><div>{r.componentName}</div><div className="cs-small">{r.policyName}</div></div>
                <StatusCell part={r} blocked={fractionFromStatuses(r.requirementStatuses).blocked} />
                <DueLine part={partOf(r)} setsDates={setsDates} />
                <div className="cs-acts">
                  {working && setsDates && !r.deadline && <button type="button" className="btn btn-secondary" aria-label={`Set dates: ${name}`} onClick={() => open('dates', part)}>Set dates</button>}
                  {r.canChangeStatus ? <button type="button" className="btn btn-secondary" aria-label={`Change status: ${name}`} onClick={() => open('change', part)}>Change status</button>
                    : working && r.processStatus === 'NOT_STARTED' && <ActionButton selectionId={r.selectionId} action="start" name={name} />}
                </div>
              </div>
            );
          })}
        </section>
      ))}
      {win}
    </div>
  );
}

/* ─── The top of one component ─── */
/** `canAct`: it is theirs or they see every case, and Process is working on the case. */
export function ComponentTop({ d, canAct, setsDates, reverses }: { d: ComponentDetail; canAct: boolean; setsDates: boolean; /** May undo the start of a cycle. */ reverses: boolean }) {
  const [win, open] = useStatusWindow(), done = d.processStatus === 'COMPLETED', cycle = d.claimCycle ?? 1;
  const part = { selectionId: d.selectionId, about: [d.componentName, d.case.company, d.case.caseNumber].filter(Boolean).join(' · '), assigneeId: d.assignee?.id, deadline: d.deadline };
  return (
    <>
      <div className="cs-two">
        <div>
          <StatusCell part={d} blocked={fractionFromStatuses(d.requirements.map(r => r.processRequirementStatus)).blocked} />
          {d.status?.oldList && !done && <p className="cs-facts">This status is from the list used before. The next change offers the new list.</p>}
        </div>
        <DueLine part={{ processStatus: d.processStatus, deadline: d.deadline, result: d.result, closed: d.case.frozen, assigned: !!d.assignee }} setsDates={setsDates} />
      </div>
      {canAct && (
        <div className="cs-bar">
          {d.canChangeStatus && <button type="button" className="btn btn-primary" onClick={() => open('change', part)}>Change status</button>}
          {!d.canChangeStatus && d.processStatus === 'NOT_STARTED' && <ActionButton selectionId={d.selectionId} action="start" />}
          {d.processStatus === 'IN_PROGRESS' && <button type="button" className="btn btn-secondary" onClick={() => open('complete', part)}>Mark complete</button>}
          {done && <ActionButton selectionId={d.selectionId} action="reopen" />}
          {setsDates && !done && d.assignee && <button type="button" className="btn btn-secondary" onClick={() => open('dates', part)}>{d.deadline ? 'Change dates' : 'Set dates'}</button>}
          {reverses && !done && cycle > 1 && <button type="button" className="btn btn-ghost" onClick={() => open('reverse', part)}>Reverse the start of cycle {cycle}</button>}
        </div>
      )}
      {win}
    </>
  );
}

/** Under the name of a component, on a case. */
export function CasePart({ sel, blocked, fields, deadline, about, working, canAssign, open, onOpenComponent }: {
  sel: SelectedPolicyComponent; blocked: number; fields?: StatusFields; deadline?: StatusPart['deadline']; about: string; /** Process has accepted the case and not finished it. */ working: boolean; canAssign: boolean;
  open: (what: StatusWindowName, part: StatusPart) => void; onOpenComponent: (selectionId: string) => void;
}) {
  const p = { processStatus: sel.processStatus, ...fields }, name = sel.component.name;
  const part = { selectionId: sel.selectionId, about: `${name} · ${about}`, assigneeId: sel.assignee?.id, deadline };
  return (
    <div className="cs-case">
      <StatusCell part={p} blocked={blocked} />
      <DueLine part={{ ...p, deadline, closed: !working, assigned: !!sel.assignee }} setsDates={canAssign} />
      <div className="cs-acts">
        {working && canAssign && sel.assignee && !deadline && sel.processStatus !== 'COMPLETED' && <button type="button" className="btn btn-secondary" aria-label={`Set dates: ${name}`} onClick={() => open('dates', part)}>Set dates</button>}
        {p.canChangeStatus && <button type="button" className="btn btn-secondary" aria-label={`Change status: ${name}`} onClick={() => open('change', part)}>Change status</button>}
        <button type="button" className="btn btn-ghost" aria-label={`Open ${name}`} onClick={() => onOpenComponent(sel.selectionId)}>Open</button>
      </div>
    </div>
  );
}

/** In Process > Cases: the component that needs somebody first, and what else is open. */
export function UrgentPart({ of, waiting, setsDates }: { of: { open: number; needDates: number; urgent: UrgentComponent } | null; /** Why there is none. */ waiting: string; setsDates: boolean }) {
  if (!of) return <span className="cs-small">{waiting}</span>;
  const { urgent: u, open, needDates } = of;
  const rest = [open > 1 && `+${open - 1} more open`, needDates > 0 && (setsDates ? `${needDates} ${needDates === 1 ? 'needs' : 'need'} dates` : `${needDates} waiting for dates`)].filter(Boolean).join(' · ');
  return (
    <div className="cs-urgent" data-testid="urgent">
      <div><b>{u.componentName}</b><div className="cs-small">{statusName(u)}</div>{rest && <div className="cs-small" style={{ marginTop: 4, fontWeight: 600 }}>{rest}</div>}</div>
      <DueLine part={{ processStatus: u.processStatus, deadline: u.deadline, assigned: u.assigned }} setsDates={setsDates} />
    </div>
  );
}
