/** The two-dates way of working on components: the top of one component, one on a case, and what can be pressed. */
import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '../notifications/notify';
import { invalidateComponentData, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { fractionFromStatuses } from '../../utils/componentProgress';
import { DueLine, StatusCell } from './DueLine';
import { StatusWindow, type StatusPart, type StatusWindowName } from './StatusWindow';
import type { ComponentDetail, SelectedPolicyComponent, StatusFields } from '../../types';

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

const pillOn = { background: 'var(--bg-muted)', color: 'var(--text-primary)', borderColor: 'var(--text-primary)' };
export function Pill({ on, label, count, late, onClick }: { on: boolean; label: string; count?: number; late?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`stage-pill${on ? ' stage-pill--active' : ''}`} style={on ? pillOn : undefined}>
      {label}{count !== undefined && <span className={`stage-pill-count${late && count ? ' sh-late' : ''}`}>{count}</span>}
    </button>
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
