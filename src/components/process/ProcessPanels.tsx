/** Process: the window of a case, the window of a component, and what else is fetched once the list stands. */
import React, { lazy, useEffect, useRef, useState } from 'react';
import { Busy } from '../../loading/Busy';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X, Building2, User, Phone, Mail, ArrowRight, FileText, Clock, UserCheck, MapPin, Link2 } from 'lucide-react';
import { toast } from '../notifications/notify';
import { useAuth } from '../../auth/context/AuthContext';
import { Modal } from '../Modal';
import { ContextPanel } from '../layout/ContextPanel';
import { AssigneeSelectModal } from './AssigneeSelectModal';
import { PolicyComponentList, ComponentStatusChip } from './PolicyComponentList';
import { CaseDocumentsList, DocStatusChip, FileActions } from './CaseDocumentsList';
import { ProgressBar } from '../ui/ProgressBar';
import { EmptyState, LoadingRows } from '../EmptyState';
import { useCaseEngineSettings } from '../../hooks/useCaseFields';
import { caseDocumentRows } from '../../utils/caseDocuments';
import { buildPendingNames } from '../../utils/pendingReminder';
import { caseRollup, fractionFromStatuses } from '../../utils/componentProgress';
import { Later } from '../../loading/Later';
import { ClosingWindow, type ClosingStep } from './ClosingWindow';
import { NextStepForm } from './NextStepForm';
import { CasePart, ComponentTop, useStatusWindow } from './ComponentWork';
import { type Ask } from './ask';
import { AcceptButton, CaseBadge, Unavailable } from './CaseBits';
import { CASE_STATUS_META, UUID_RE, assignedName, onSaveError, type CaseActions } from './caseStatus';
import { ComponentHistory } from './StatusWindow';
import { plural } from '../../domain/due';
import { StaffDates, myNote } from './StaffDates';
import { componentState, days, dmy, isOver, latestToAsk, untilWords } from '../../domain/deadline';
import { ProcessActivitiesTab, ProcessNotesTab } from './LeadHistory';
import { processService, processKeys, invalidateComponentData } from '../../services/process.service';
import { resolveDisplayContact, displayName, formatDateTime, formatDateDMY } from '../../utils/crm';
import { PROCESS_RETURN_REASON_LABELS } from '../../types';
import type { CaseDeadlines, ComponentDetail, DocCase, DocCaseDocument, ProcessReturnReason, SelectedPolicyComponent } from '../../types';

// One file with the windows: cut apart, what they share with Documentation would be sent in more and bigger pieces.
export { AssignComponentModal } from './AssignComponentModal';
export { OldCases, OldMine } from './OldLists';

const AskMoreDaysModal = lazy(() => import('./AskMoreDaysModal').then(m => ({ default: m.AskMoreDaysModal })));

function relativeTime(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1)  return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** IN_PROGRESS -> In progress */
const readable = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

// ─── Return dialog ────────────────────────────────────────────────────────────
// Client-side mirror of the server's checkReturnReason: OTHER requires a note.
export function ReturnToDocumentationDialog({
  docCase, onClose, onConfirm, submitting,
}: {
  docCase: DocCase;
  onClose: () => void;
  onConfirm: (reasonCode: ProcessReturnReason, note: string) => void;
  submitting: boolean;
}) {
  const [reason, setReason] = useState<ProcessReturnReason>('MISSING_DOCUMENT');
  const [note, setNote] = useState('');
  const noteRequired = reason === 'OTHER';

  return (
    <Modal isOpen onClose={onClose} title="Return to Documentation" size="sm">
      <p style={{ fontSize: 12, color: 'var(--text-tertiary)', marginBottom: 'var(--space-4)' }}>
        Case {docCase.caseNumber ?? docCase.id} goes back to the Documentation team for correction.
      </p>
      <div style={{ marginBottom: 'var(--space-3)' }}>
        <label htmlFor="process-return-reason" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>Reason</label>
        <select id="process-return-reason" className="input" style={{ width: '100%' }} value={reason}
          onChange={e => setReason(e.target.value as ProcessReturnReason)}>
          {Object.entries(PROCESS_RETURN_REASON_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>
      <div style={{ marginBottom: 'var(--space-4)' }}>
        <label htmlFor="process-return-note" style={{ fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>
          Note {noteRequired && <span style={{ color: '#dc2626' }}>*</span>}
        </label>
        <textarea id="process-return-note" className="input" rows={3} style={{ width: '100%', resize: 'vertical' }}
          value={note} onChange={e => setNote(e.target.value)} placeholder="Describe the issue…" />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn"
          style={{
            background: '#d97706', color: '#fff', border: 'none', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            opacity: (noteRequired && !note.trim()) || submitting ? 0.5 : 1,
          }}
          disabled={(noteRequired && !note.trim()) || submitting}
          onClick={() => onConfirm(reason, note.trim())}>
          <Busy on={submitting} say="Returning">Return to Documentation</Busy>
        </button>
      </div>
    </Modal>
  );
}

// ─── Case detail panel (ContextPanel) ─────────────────────────────────────────
export type DetailTab = 'overview' | 'components' | 'timeline' | 'documents' | 'notes' | 'activities';

// ─── Requirement Process-status control (Phase 1d) ────────────────────────────
const PROC_REQ_LABELS: Record<string, string> = { PENDING_EXTERNAL: 'Pending External', BLOCKED: 'Blocked', RECEIVED_BY_PROCESS: 'Received' };
type ReqLike = Pick<DocCaseDocument, 'id' | 'processRequirementStatus'>;
function RequirementProcessStatus({ caseId, req, readOnly }: { caseId: string; req: ReqLike; readOnly?: boolean }) {
  const { permissions } = useAuth();
  const canAnnotate = permissions.can('process:requirement:annotate');
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: (v: string | null) => processService.annotateRequirement(caseId, req.id, v),
    onSuccess: () => invalidateComponentData(qc),
    onError: onSaveError(() => invalidateComponentData(qc)),
  });
  if (!canAnnotate || readOnly) {
    return req.processRequirementStatus
      ? <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-warning)', flexShrink: 0 }}>{PROC_REQ_LABELS[req.processRequirementStatus]}</span>
      : null;
  }
  return (
    <select className="input" style={{ width: 150, fontSize: 11, flexShrink: 0 }} value={req.processRequirementStatus ?? ''}
      disabled={mut.isPending} onChange={e => mut.mutate(e.target.value || null)} aria-label="Process status">
      <option value="">— Process status</option>
      <option value="PENDING_EXTERNAL">Pending External</option>
      <option value="BLOCKED">Blocked</option>
      <option value="RECEIVED_BY_PROCESS">Received</option>
    </select>
  );
}

// ─── Manager Components tab helpers ───────────────────────────────────────────
const REQ_ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', marginBottom: 8 };
const MICRO: React.CSSProperties = { fontSize: 11, color: 'var(--text-tertiary)' };

function RequirementRow({ caseId, d, readOnly, micro, file }: {
  caseId: string; d: ReqLike & Pick<DocCaseDocument, 'name' | 'isMandatory' | 'status'>; readOnly: boolean; micro?: React.ReactNode;
  /** Its stored file, null when there is none; left out where the row shows no file at all. */
  file?: { id: string } | null;
}) {
  return (
    <div className="sm-wrap" style={REQ_ROW}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: d.isMandatory ? 'var(--color-danger)' : 'var(--text-tertiary)' }} title={d.isMandatory ? 'Mandatory' : 'Optional'} />
      <div className="sm-name" style={{ flex: 1, minWidth: 0 }}>
        <div className="sm-text" style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.name}</div>
        {micro && <div style={MICRO}>{micro}</div>}
      </div>
      <DocStatusChip status={d.status} />
      <RequirementProcessStatus caseId={caseId} req={d} readOnly={readOnly} />
      {file !== undefined && <FileActions fileId={file?.id ?? null} name={d.name} />}
    </div>
  );
}

const notReceived = (n: number) => `${n} requirement${n === 1 ? '' : 's'} not yet received`;

const STATUS_BTN = {
  NOT_STARTED: { label: 'Start work', cls: 'btn-secondary', action: 'start' },
  IN_PROGRESS: { label: 'Mark complete', cls: 'btn-primary', action: 'complete' },
  COMPLETED: { label: 'Reopen', cls: 'btn-ghost', action: 'reopen' },
} as const;

function ComponentStatusButton({ sel, onDone, received, total, chooses, onComplete }: { sel: SelectedPolicyComponent; onDone: () => void; received: number; total: number; /** The first status starts the work. */ chooses?: boolean; /** Asks first, and names the result. An older server has no such window. */ onComplete?: () => void }) {
  const cfg = STATUS_BTN[sel.processStatus ?? 'NOT_STARTED'];
  const mut = useMutation({
    mutationFn: () => processService.componentAction(sel.selectionId, cfg.action),
    onSuccess: onDone,
    onError: onSaveError(onDone),
  });
  if (chooses && cfg.action === 'start') return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 'var(--space-2)' }}>
      <button type="button" className={`btn ${cfg.cls}`} style={{ height: 24, padding: '0 10px', fontSize: 12 }} disabled={mut.isPending} onClick={() => (cfg.action === 'complete' && onComplete ? onComplete() : mut.mutate())}>
        {cfg.label}
      </button>
      {cfg.action === 'complete' && received < total && <span style={MICRO}>{notReceived(total - received)}</span>}
    </div>
  );
}

/** The same place once the firm has deadlines: a component ends with a filing that somebody else checks, not with one press. */
function ComponentSteps({ sel, deadlines, onDone, received, total }: { sel: SelectedPolicyComponent; deadlines: CaseDeadlines; onDone: () => void; received: number; total: number }) {
  const [filing, setFiling] = useState(false);
  const deadline = deadlines.bySelection[sel.selectionId], closing = deadlines.closing?.[sel.selectionId];
  const mut = useMutation({ mutationFn: () => processService.componentAction(sel.selectionId, 'start'), onSuccess: onDone, onError: onSaveError(onDone) });
  if (closing?.filed || isOver(componentState(deadline, deadlines, sel.processStatus === 'COMPLETED', closing))) return null;
  const small = { height: 24, padding: '0 10px', fontSize: 12 };
  return (
    <div style={{ display: 'flex', gap: 8, marginTop: 'var(--space-2)' }}>
      {(sel.processStatus ?? 'NOT_STARTED') === 'NOT_STARTED' && <button type="button" className="btn btn-secondary" style={small} disabled={mut.isPending} onClick={() => mut.mutate()}>Start work</button>}
      {deadline && <button type="button" className="btn btn-secondary" style={small} onClick={() => setFiling(true)}>Enter filing</button>}
      {filing && <ClosingWindow what="file" part={{ selectionId: sel.selectionId, name: sel.component.name, deadline, closing, received, total }} cal={deadlines} onClose={() => setFiling(false)} onStale={onDone} onDone={() => { setFiling(false); onDone(); }} />}
    </div>
  );
}

/** What is done with the whole case. It stands here and not on a component's line, where "Complete" would read as completing that one. */
function CaseBar({ of: c, parts, can }: { of: DocCase; parts: SelectedPolicyComponent[]; can: CaseActions }) {
  const [asking, setAsking] = useState(false);
  const open = parts.filter(p => p.processStatus !== 'COMPLETED').length, working = c.status === 'TRANSFERRED_TO_PROCESS' && c.processHandoffState === 'ACCEPTED';
  if (c.processHandoffState === 'COMPLETED') return <div className="ct-case"><span>Process has completed this case.</span></div>;
  if (c.status === 'PENDING_PROCESS_REVIEW') return (
    <div className="ct-case">
      <span>This case waits for Process.</span>
      {can.accept && <button type="button" className="btn btn-primary" disabled={can.busy} onClick={() => can.onAccept(c.id)}>Accept case</button>}
      {can.return && <button type="button" className="btn btn-ghost" onClick={() => can.onReturn(c)}>Return case</button>}
    </div>
  );
  if (!working) return null;
  return (
    <div className="ct-case">
      <span>The whole case: {plural(parts.length, 'component')}{parts.length > 0 && `, ${open} still open`}.</span>
      {can.complete && <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>Complete whole case</button>}
      {asking && (
        <Modal isOpen onClose={() => setAsking(false)} title="Complete the whole case?" size="sm" footer={(
          <div className="ct-ends"><button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={can.busy} onClick={() => can.onComplete(c.id, () => setAsking(false))}>Complete whole case</button></div>
        )}>
          <p style={{ fontSize: 14 }}>{[c.lead.company, c.caseNumber].filter(Boolean).join(', ')}</p>
          <p style={{ fontSize: 14, marginTop: 8 }}>{open ? <><b>{plural(open, 'component')} still open.</b> Nobody can work on {open === 1 ? 'it' : 'them'} after this.</> : parts.length ? 'All its components are completed.' : 'It has no components.'}</p>
        </Modal>
      )}
    </div>
  );
}

// An empty caseId is a malformed ?caseId= link.
export function ProcessCaseDetailPanel({ caseId, initialTab = 'overview', onClose, onOpenComponent, can }: { caseId: string; initialTab?: DetailTab; onClose: () => void; onOpenComponent: (selectionId: string) => void; /** Left out where the list itself has these buttons. */ can?: CaseActions }) {
  const [statusWin, openWindow] = useStatusWindow();
  const { permissions } = useAuth();
  const [chosenTab, setTab] = useState<DetailTab>(initialTab);
  const [showAssign, setShowAssign] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const qc = useQueryClient();
  const engineOn = !!useCaseEngineSettings().data?.caseOperationsEngineEnabled;
  const tab = chosenTab === 'components' && !engineOn ? 'overview' : chosenTab;

  const { data: docCase, isLoading, isError } = useQuery({
    queryKey: processKeys.case(caseId),
    queryFn: () => processService.getCase(caseId),
    enabled: !!caseId,
    staleTime: 10_000,
  });

  const canAssign = permissions.can('process:assign');
  const loaded = !!docCase;
  useEffect(() => { document.getElementById(`process-tab-${tab}`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); }, [tab, loaded]); // on a phone the tabs are wider than the screen

  if (!caseId || (isError && !docCase)) return <Unavailable actionLabel="Back to cases" onAction={onClose} />;
  if (isLoading || !docCase) {
    return (
      <div style={{ padding: 24 }}><LoadingRows rows={6} /></div>
    );
  }

  const sm = CASE_STATUS_META[docCase.status] ?? CASE_STATUS_META.ACTIVE;
  const companyName = docCase.lead.company || 'Company not set';
  const personName = `${docCase.lead.firstName} ${docCase.lead.lastName}`.trim();
  const contact = resolveDisplayContact(docCase.lead, []);
  const requirements = docCase.documents ?? [];
  const documentRows = caseDocumentRows(requirements, docCase.uploadedDocuments ?? []);
  const events = docCase.events ?? [];

  const assignments = docCase.policyAssignments ?? [];
  const selections = assignments.flatMap(pa => pa.components);
  const frozen = docCase.processHandoffState === 'COMPLETED';
  // RETURNED_TO_DOCUMENTATION is out of Process scope: names only, no "Assign after accepting".
  const phase = docCase.status === 'TRANSFERRED_TO_PROCESS' ? (frozen ? 'frozen' : 'window')
    : docCase.status === 'RETURNED_TO_DOCUMENTATION' ? 'doc' : 'pending';
  const refreshCase = () => invalidateComponentData(qc);
  const assigneeBySel = new Map(selections.map(sel => [
    sel.selectionId,
    sel.assignee ? displayName({ firstName: sel.assignee.firstName, lastName: sel.assignee.lastName, email: sel.assignee.emailHandle, id: sel.assignee.id }) : 'Unassigned',
  ]));
  const provenance = (d: DocCaseDocument) =>
    `↳ ${(d.componentSources ?? []).map(s => `${s.componentName} (${assigneeBySel.get(s.policyComponentId) ?? 'Unassigned'})`).join(' · ')}`;
  const byHand = requirements.filter(d => !d.componentSources?.length); // no component lists these

  const TABS: DetailTab[] = [
    'overview', ...(engineOn ? ['components' as const] : []), 'timeline', 'documents', 'notes', 'activities',
  ];
  const onTabKeyDown = (e: React.KeyboardEvent) => {
    const i = TABS.indexOf(tab);
    let ni = i;
    if (e.key === 'ArrowRight') ni = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') ni = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') ni = 0;
    else if (e.key === 'End') ni = TABS.length - 1;
    else return;
    e.preventDefault();
    setTab(TABS[ni]);
    tabRefs.current[ni]?.focus();
  };
  const tabLabel = (t: DetailTab) =>
    t === 'overview' ? 'Overview'
    : t === 'components' ? `Components (${selections.length})`
    : t === 'timeline' ? 'History'
    : t === 'documents' ? `Documents (${documentRows.length})`
    : t === 'notes' ? 'Notes'
    : 'Activities';

  const infoRow = (icon: React.ReactNode, label: string, value: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: 'var(--text-secondary)', padding: '4px 0' }}>
      <span style={{ color: 'var(--text-tertiary)', flexShrink: 0, marginTop: 1, display: 'flex' }}>{icon}</span>
      <span style={{ color: 'var(--text-tertiary)', minWidth: 84, flexShrink: 0 }}>{label}</span>
      <span style={{ color: 'var(--text-primary)', minWidth: 0, wordBreak: 'break-word' }}>{value}</span>
    </div>
  );

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{ padding: 'var(--space-6) var(--space-6) 0', flexShrink: 0 }}>
        <div className="sm-wrap" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
          <Building2 size={20} style={{ flexShrink: 0, color: 'var(--text-tertiary)' }} />
          <h2 title={companyName} className="type-h1 sm-line sm-text" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
            {companyName}
          </h2>
          <span style={{
            display: 'inline-flex', alignItems: 'center', flexShrink: 0, padding: '2px 10px',
            borderRadius: 'var(--radius-full)', fontSize: 'var(--text-micro)', fontWeight: 600, background: sm.bg, color: sm.color,
          }}>{sm.label}</span>
          <button onClick={onClose} aria-label="Close panel" className="btn-icon" style={{ marginLeft: 'auto', flexShrink: 0, width: 32, height: 32 }}>
            <X size={18} />
          </button>
        </div>
        {personName && (
          <div title={personName} style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 'var(--space-1)', paddingLeft: 'var(--space-8)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {personName}
          </div>
        )}
        <div style={{ marginTop: 'var(--space-1)', paddingLeft: 'var(--space-8)', marginBottom: 'var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          {docCase.caseNumber && (
            <>
              <span style={{ fontFamily: 'monospace', fontSize: 'var(--text-micro)', fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-tertiary)' }}>
                {docCase.caseNumber}
              </span>
              <button type="button" className="btn btn-ghost" style={{ height: 22, paddingInline: 'var(--space-2)', fontSize: 'var(--text-micro)' }}
                onClick={() => { navigator.clipboard.writeText(docCase.caseNumber!); toast.success('Case ID copied'); }}>
                Copy
              </button>
            </>
          )}
          {can && docCase.status !== 'PENDING_PROCESS_REVIEW' && <span style={{ fontSize: 'var(--text-xs)', color: 'var(--text-secondary)' }}>Case owner: <b style={{ fontWeight: 600 }}>{assignedName(docCase)}</b></span>}
        </div>
        {can && <CaseBar of={docCase} parts={selections} can={can} />}

        {/* Tabs */}
        <div role="tablist" aria-label="Case sections" onKeyDown={onTabKeyDown} style={{ display: 'flex', borderBottom: '1px solid var(--border-medium)', overflowX: 'auto', overflowY: 'hidden' }}>
          {TABS.map((t, idx) => (
            <button key={t} role="tab" id={`process-tab-${t}`} ref={el => { tabRefs.current[idx] = el; }}
              aria-selected={tab === t} aria-controls={`process-panel-${t}`} tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
              style={{
                padding: 'var(--space-3)', fontSize: 'var(--text-xs)', fontWeight: tab === t ? 600 : 450,
                color: tab === t ? 'var(--text-primary)' : 'var(--text-tertiary)', background: 'none', border: 'none',
                cursor: 'pointer', whiteSpace: 'nowrap',
                borderBottom: tab === t ? '2px solid var(--text-primary)' : '2px solid transparent', marginBottom: -1,
              }}>
              {tabLabel(t)}
            </button>
          ))}
        </div>
      </div>

      {/* Tab content */}
      <div key={tab} role="tabpanel" id={`process-panel-${tab}`} aria-labelledby={`process-tab-${tab}`} tabIndex={0} style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-6)' }}>
        {tab === 'overview' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 'var(--space-3)' }}>
              <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Case details</h3>
              {canAssign && (
                <button type="button" className="btn btn-secondary" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
                  onClick={() => setShowAssign(true)}>
                  <UserCheck size={14} /> Assign
                </button>
              )}
            </div>
            <div className="surface" style={{ padding: 'var(--space-4) var(--space-6)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-4)' }}>
              {infoRow(<Building2 size={14} />, 'Company', companyName)}
              {personName && infoRow(<User size={14} />, 'Contact', personName)}
              {contact.phone && infoRow(<Phone size={14} />, 'Phone', <a href={`tel:${contact.phone}`} style={{ color: 'var(--text-primary)' }}>{contact.phone}</a>)}
              {contact.email && infoRow(<Mail size={14} />, 'Email', <a href={`mailto:${contact.email}`} style={{ color: 'var(--text-primary)' }}>{contact.email}</a>)}
              {infoRow(<MapPin size={14} />, 'Case type', docCase.caseType?.name ?? docCase.preset?.name ?? '—')}
              {infoRow(<UserCheck size={14} />, 'Assigned', <>
                {assignedName(docCase)}
                {docCase.ownerEligible === false && <span style={{ fontSize: 11, color: 'var(--color-warning)', marginLeft: 6 }}>Not eligible owner</span>}
              </>)}
            </div>

            {engineOn && (() => {
              const { received, total, manual } = caseRollup(requirements);
              const count = (s: string) => selections.filter(x => (x.processStatus ?? 'NOT_STARTED') === s).length;
              const blocked = requirements.filter(d => d.componentSources?.length && d.processRequirementStatus === 'BLOCKED').length;
              const U = selections.filter(x => !x.assignee).length;
              const I = selections.filter(x => x.assignee && x.assignee.eligible === false).length;
              const manualTotal = manual.RECEIVED_BY_PROCESS + manual.PENDING_EXTERNAL + manual.BLOCKED + manual.NONE;
              const manualParts = ([
                [manual.RECEIVED_BY_PROCESS, 'received'], [manual.PENDING_EXTERNAL, 'pending external'],
                [manual.BLOCKED, 'blocked'], [manual.NONE, 'no Process status'],
              ] as const).filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`);
              const row = (label: string, value: React.ReactNode, extra?: React.ReactNode) => (
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8, fontSize: 13, padding: '4px 0' }}>
                  <span style={{ color: 'var(--text-tertiary)', minWidth: 190, flexShrink: 0 }}>{label}</span>
                  <span style={{ flex: '1 1 140px', minWidth: 0, color: 'var(--text-primary)' }}>{value}</span>
                  {extra}
                </div>
              );
              return (
                <>
                  <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Process progress</h3>
                  <div className="surface" style={{ padding: 'var(--space-4) var(--space-6)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-4)' }}>
                    {row('Component requirements received', (
                      <>
                        {total === 0 ? '—' : <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total}
                          label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />}
                        <div style={MICRO}>shared requirements counted once</div>
                      </>
                    ))}
                    {row('Components', `${count('COMPLETED')} completed · ${count('IN_PROGRESS')} in progress · ${count('NOT_STARTED')} not started`)}
                    {blocked > 0 && row('Blocked', <span style={{ color: 'var(--color-danger)' }}>{`⚠ ${blocked} requirement${blocked === 1 ? '' : 's'}`}</span>)}
                    {(I > 0 || U > 0) && row(I > 0 ? 'Needs reassignment' : 'Unassigned', I > 0 ? `${U + I}` : `${U} component${U === 1 ? '' : 's'}`,
                      !frozen && <button type="button" className="btn btn-ghost" style={{ height: 24, padding: '0 10px', fontSize: 12 }} onClick={() => setTab('components')}>View</button>)}
                    {manualTotal > 0 && (
                      <div style={{ borderTop: '1px solid var(--border-light)', marginTop: 'var(--space-2)', paddingTop: 'var(--space-2)' }}>
                        {row('Manually added requirements', (
                          <>
                            {`${manualTotal} — ${manualParts.join(' · ')}`}
                            <div style={MICRO}>not included in the fraction above</div>
                          </>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            {/* Process handoff state */}
            <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Process handoff</h3>
            <div className="surface" style={{ padding: 'var(--space-4) var(--space-6)', borderRadius: 'var(--radius-md)' }}>
              {infoRow(<ArrowRight size={14} />, 'Status', <CaseBadge status={docCase.status} />)}
              {infoRow(<Clock size={14} />, 'Transferred', docCase.processHandoffAt ? formatDateTime(docCase.processHandoffAt) : '—')}
              {infoRow(<User size={14} />, 'Handed off by', docCase.processHandoffByName ?? '—')}
              {docCase.handoverRemarks && infoRow(<FileText size={14} />, 'Remarks', docCase.handoverRemarks)}
              {docCase.processReturnReasonCode && infoRow(<ArrowRight size={14} />, 'Return reason',
                `${PROCESS_RETURN_REASON_LABELS[docCase.processReturnReasonCode]}${docCase.processReturnReasonNote ? ` — ${docCase.processReturnReasonNote}` : ''}`)}
            </div>
          </div>
        )}

        {tab === 'components' && (
          <div>
            {phase === 'pending' && <p style={{ ...MICRO, marginBottom: 'var(--space-3)' }}>Assign after accepting</p>}
            {phase === 'frozen' && <p style={{ ...MICRO, marginBottom: 'var(--space-3)' }}>Process complete — components are read-only.</p>}
            {selections.length === 0 ? (
              <EmptyState title="No components on this case" />
            ) : (
              <PolicyComponentList
                assignments={assignments} documents={requirements} phase={phase} showBlocked
                canAssign={permissions.can('process:assign')} caseId={caseId} expandable onAssigned={refreshCase}
                deadlines={docCase.deadlines} componentDates={docCase.componentDates} renderStatus={docCase.deadlines || !docCase.componentStatuses ? undefined : (sel, blocked) => (
                  <CasePart sel={sel} blocked={blocked} fields={docCase.componentStatuses?.[sel.selectionId]} deadline={docCase.componentDates?.[sel.selectionId]} about={[companyName, docCase.caseNumber].filter(Boolean).join(' · ')}
                    working={phase === 'window'} canAssign={permissions.can('process:assign')} open={openWindow} onOpenComponent={onOpenComponent} />
                )} canSeeHistory={permissions.can('process:case:view-all')}
                renderExpanded={sel => {
                  const linked = requirements.filter(d => d.componentSources?.some(s => s.policyComponentId === sel.selectionId));
                  const received = linked.filter(d => d.processRequirementStatus === 'RECEIVED_BY_PROCESS').length;
                  return (
                    <div style={{ marginTop: 'var(--space-2)' }}>
                      {linked.map(d => <RequirementRow key={d.id} caseId={caseId} d={d} readOnly={frozen} micro={provenance(d)} />)}
                      {phase === 'window' && (docCase.deadlines ? <ComponentSteps sel={sel} deadlines={docCase.deadlines} onDone={refreshCase} received={received} total={linked.length} />
                        : <ComponentStatusButton sel={sel} onDone={refreshCase} received={received} total={linked.length} chooses={docCase.componentStatuses?.[sel.selectionId]?.canChangeStatus}
                          onComplete={docCase.componentStatuses && (() => openWindow('complete', { selectionId: sel.selectionId, about: [sel.component.name, companyName, docCase.caseNumber].filter(Boolean).join(' · ') }))} />)}
                    </div>
                  );
                }}
              />
            )}
            {statusWin}
            {byHand.length > 0 && (
              <section style={{ marginTop: 'var(--space-8)' }}>
                <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Papers added by hand</h3>
                {byHand.map(d => <RequirementRow key={d.id} caseId={caseId} d={d} readOnly={frozen} />)}
              </section>
            )}
          </div>
        )}

        {tab === 'timeline' && (
          <div>
            <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>History</h3>
            {events.length === 0 ? (
              <div className="surface" style={{ textAlign: 'center', padding: 'var(--space-8) 0', borderRadius: 'var(--radius-md)', color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>No events yet</div>
            ) : (
              <div className="surface" style={{ position: 'relative', padding: 'var(--space-4) var(--space-6) var(--space-4) calc(var(--space-6) + 20px)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ position: 'absolute', left: 'calc(var(--space-6) + 10.5px)', top: 'calc(var(--space-4) + 8px)', bottom: 'calc(var(--space-4) + 8px)', width: 1, background: 'var(--border-medium)' }} />
                {events.map(ev => (
                  <div key={ev.id} style={{ position: 'relative', marginBottom: 16 }}>
                    <div style={{ position: 'absolute', left: -13, top: 4, width: 8, height: 8, borderRadius: '50%', background: 'var(--color-accent)', border: '2px solid var(--bg-app)' }} />
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2 }}>{readable(ev.eventType)}</div>
                    {ev.fromStatus && ev.toStatus && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <DocStatusChip status={ev.fromStatus} />
                        <ArrowRight size={10} />
                        <DocStatusChip status={ev.toStatus} />
                      </div>
                    )}
                    {ev.remarks && <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 2 }}>{ev.remarks}</div>}
                    <div style={{ fontSize: 10, color: 'var(--text-tertiary)', marginTop: 2 }}>{relativeTime(ev.createdAt)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'documents' && (
          <CaseDocumentsList caseId={caseId} rows={documentRows} pendingCount={buildPendingNames(requirements).length} fileCount={docCase.uploadedDocuments?.length ?? 0} />
        )}

        {tab === 'notes' && <ProcessNotesTab docCase={docCase} />}

        {tab === 'activities' && <ProcessActivitiesTab caseId={caseId} />}
      </div>

      {showAssign && (
        <AssigneeSelectModal
          title="Assign case"
          pool="owner"
          current={docCase.assignedUser ? { id: docCase.assignedUser.id, name: displayName(docCase.assignedUser) } : null}
          submitLabel="Assign"
          onSubmit={id => processService.assignCase(docCase.id, id)}
          onClose={() => setShowAssign(false)}
          onDone={() => {
            toast.success('Case assigned');
            setShowAssign(false);
            qc.invalidateQueries({ queryKey: processKeys.case(caseId) });
            qc.invalidateQueries({ queryKey: ['process-cases'] });
          }}
        />
      )}
    </div>
  );
}

// ─── Executive workspace: component panel (C2) + My components (C1) ───────────
export function ComponentPanel({ selectionId, viewAll, canAssign, engineOff, onClose, onOpenCase }: {
  selectionId: string; viewAll: boolean; canAssign: boolean; engineOff: boolean; onClose: () => void; onOpenCase: (caseId: string) => void;
}) {
  const { user } = useAuth() as { user?: { id: string } };
  const qc = useQueryClient();
  const valid = UUID_RE.test(selectionId);
  const { data, isLoading, isError } = useQuery({
    queryKey: processKeys.component(selectionId),
    queryFn: () => processService.getComponent(selectionId),
    enabled: valid && !engineOff,
    retry: false,
    staleTime: 10_000,
  });
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState<ClosingStep | null>(null);
  const refresh = () => invalidateComponentData(qc);
  const cfg = STATUS_BTN[data?.processStatus ?? 'NOT_STARTED'];
  const mut = useMutation({
    mutationFn: () => processService.componentAction(selectionId, cfg.action),
    onSuccess: refresh,
    onError: onSaveError(refresh),
  });

  if (!valid || engineOff || isError) {
    return <Unavailable actionLabel="Back to my components" onAction={onClose} />;
  }
  if (isLoading || !data) return <div style={{ padding: 'var(--space-6)' }}><LoadingRows rows={4} /></div>;

  const d: ComponentDetail = data;
  const { received, total } = fractionFromStatuses(d.requirements.map(r => r.processRequirementStatus));
  const isAssignee = !!user && d.assignee?.id === user.id;
  const canAct = (isAssignee || viewAll) && d.case.windowOpen && !d.case.frozen;
  // Everything about deadlines is absent while the firm has them off.
  const { calendar: cal, holder: hold, closing } = d;
  const over = !!cal && isOver(componentState(d.deadline, cal, d.processStatus === 'COMPLETED', closing)), filed = !!closing?.filed && !over;
  const needsYes = !!cal && isAssignee && canAct && !!hold && !hold.accepted;
  const dated = d.deadline?.proposedDate ? { ...d.deadline, proposedDate: d.deadline.proposedDate } : null;
  const mayAsk = !!cal && isAssignee && canAct && !!hold && !hold.ask && !!dated && !filed;
  const later = mayAsk && !!latestToAsk(dated, cal);
  const mustSay = !!cal && isAssignee && canAct && !!hold?.holding && hold.accepted && !hold.ask && !closing?.stopAsked?.myTurn && hold.answerBy;
  const note = cal && isAssignee ? myNote(hold, closing) : null;
  const ends = !closing || !(filed || over) ? null : closing.stopped ? `Stopped.${closing.stopped.reason ? ` ${closing.stopped.reason}` : ''}` : closing.filed ? `Filed ${dmy(closing.filed.on)}, number ${closing.filed.number}.${closing.checkedByName ? ` Checked by ${closing.checkedByName}.` : ''}` : null;
  const step = needsYes || d.processStatus === 'NOT_STARTED';
  const subtitle = [d.policyName, d.case.company, d.case.caseNumber].filter(Boolean).join(' · ');

  return (
    <div className={cal ? undefined : 'cs-panel'} style={{ height: '100%', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <div style={{ padding: 'var(--space-6)', flexShrink: 0 }}>
        <div className="sm-wrap" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
          <h2 title={d.componentName} className="type-h1 sm-line sm-text" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{d.componentName}</h2>
          {cal && <ComponentStatusChip status={d.processStatus} closing={closing} />}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
            {viewAll && (
              <button type="button" className="btn btn-ghost" onClick={() => onOpenCase(d.case.id)}>Open case</button>
            )}
            <button type="button" onClick={onClose} aria-label="Close panel" className="btn-icon" style={{ width: 32, height: 32 }}>
              <X size={18} />
            </button>
          </div>
        </div>
        {subtitle && <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-tertiary)', marginTop: 'var(--space-1)' }}>{subtitle}</div>}

        {cal && <StaffDates deadline={d.deadline} cal={cal} done={over || filed} />}
        {!cal && <ComponentTop d={d} canAct={canAct} setsDates={canAssign} reverses={canAssign && viewAll} />}
        {(note || ends) && <p className="dl-say" data-tone={(closing?.sentBack || (hold?.refused && !hold.ask)) && !ends ? 'wait' : undefined}>{note}{note && ends && ' '}{ends}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', marginTop: 'var(--space-4)', ...(cal && { flexWrap: 'wrap' as const }) }}>
          <div style={{ flex: cal ? '1 1 140px' : 1, minWidth: 0 }}>
            {total === 0 ? <span style={MICRO}>No requirements</span> : (
              <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total}
                label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />
            )}
            {total > 0 && cal && <p style={{ ...MICRO, marginTop: 4 }}>requirements received{!over && !filed && received < total && `, ${total - received} not yet`}</p>}
          </div>
          {total > 0 && !cal && <span style={MICRO}>requirements received</span>}
          {later && <button type="button" className="btn btn-ghost" onClick={() => setAsking(true)}>Ask for more days</button>}
          {cal && canAct && !over && !filed && d.deadline && <button type="button" className={`btn ${step ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setEnding('file')}>Enter filing</button>}
          {cal && closing?.stopAsked?.myTurn && <button type="button" className="btn btn-primary" onClick={() => setEnding('agree')}>Answer request</button>}
          {cal && filed && hold?.holding && !closing?.filed?.mine && <button type="button" className="btn btn-primary" onClick={() => setEnding('check')}>Check filing</button>}
          {needsYes ? <AcceptButton selectionId={selectionId} /> : cal && canAct && d.processStatus === 'NOT_STARTED' && !over && !filed && (
            <button type="button" className={`btn ${cfg.cls}`} disabled={mut.isPending} onClick={() => mut.mutate()}>{cfg.label}</button>
          )}
        </div>
        {mayAsk && !later && <p className="dl-hint">There is no later day to ask for: {days(cal.safety.minimum, 'safety day')} must stay before the Actual Date.</p>}
        {ending && cal && <ClosingWindow what={ending} part={{ selectionId, name: `${d.componentName} · ${d.case.company ?? d.case.caseNumber ?? ''}`, deadline: d.deadline, closing, received, total }} cal={cal} onClose={() => setEnding(null)} onStale={refresh} onDone={() => { setEnding(null); void refresh(); }} />}
        {asking && later && <Later><AskMoreDaysModal selectionId={selectionId} name={`${d.componentName} · ${d.case.company ?? d.case.caseNumber ?? ''}`} deadline={dated} cal={cal} onClose={() => setAsking(false)} onStale={refresh} onDone={() => { setAsking(false); void refresh(); }} /></Later>}
        {canAct && !cal && cfg.action === 'complete' && received < total && (
          <div style={{ ...MICRO, marginTop: 'var(--space-2)' }}>{notReceived(total - received)}</div>
        )}
        {mustSay && cal && (
          <div className="dl-mstep">
            <p>Say what happens next {untilWords(mustSay)}. A new paper counts too.</p>
            <NextStepForm own selectionId={selectionId} deadline={d.deadline} cal={cal} onStale={refresh} onDone={(_, day) => { toast.success(`Next step saved for ${dmy(day)}`); void refresh(); }} />
          </div>
        )}
        {d.case.frozen && (
          <div style={{ marginTop: 'var(--space-4)', padding: 'var(--space-3) var(--space-4)', background: 'var(--bg-subtle)', border: '1px solid var(--border-light)', borderRadius: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
            Process complete — this component is read-only.
          </div>
        )}
      </div>

      <div style={{ padding: '0 var(--space-6) var(--space-6)' }}>
        <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Requirements</h3>
        {d.requirements.map(r => (
          <RequirementRow key={r.id} caseId={d.case.id} d={r} readOnly={d.case.frozen} file={r.file}
            micro={r.sharedWith.length > 0 ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Link2 size={11} aria-hidden="true" style={{ flexShrink: 0 }} />
                {`Shared with ${r.sharedWith.map(s => `${s.componentName} (${s.assigneeName ?? 'Unassigned'})`).join(', ')} — a change here applies to all of them`}
              </span>
            ) : undefined} />
        ))}
        {isAssignee && d.assignedAt && (
          <div style={{ ...MICRO, marginTop: 'var(--space-4)' }}>Assigned to you · since {formatDateDMY(d.assignedAt)}</div>
        )}
        {viewAll && !cal && (
          <section style={{ marginTop: 'var(--space-8)' }}>
            <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-2)' }}>History</h3>
            <ComponentHistory selectionId={selectionId} />
          </section>
        )}
      </div>
    </div>
  );
}

