import React, { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Busy } from '../loading/Busy';
import { useSearchParams } from 'react-router-dom';
import { useDueLink } from '../components/activities/dueLink';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search, ChevronRight, X, Building2, User, Phone, Mail, ArrowRight,
  FileText, Clock, UserCheck, MapPin, Link2,
} from 'lucide-react';
import { toast } from '../components/notifications/notify';
import { useAuth } from '../auth/context/AuthContext';
import { Modal } from '../components/Modal';
import { ContextPanel } from '../components/layout/ContextPanel';
import { AssigneeSelectModal } from '../components/process/AssigneeSelectModal';
import { PolicyComponentList, ComponentStatusChip } from '../components/process/PolicyComponentList';
import { DepartmentHeader } from '../components/layout/DepartmentHeader';
import { useActivityCounts } from '../components/activities/useActivityCounts';
import { CaseDocumentsList, DocStatusChip, FileActions } from '../components/process/CaseDocumentsList';
import { ProgressBar } from '../components/ui/ProgressBar';
import { DebouncedSearch } from '../components/DebouncedSearch';
import { EmptyState, LoadingRows, NotLoaded } from '../components/EmptyState';
import { useCaseEngineSettings } from '../hooks/useCaseFields';
import { caseDocumentRows } from '../utils/caseDocuments';
import { buildPendingNames } from '../utils/pendingReminder';
import { caseRollup, fractionFromStatuses } from '../utils/componentProgress';
import { Later } from '../loading/Later';
import { ClosingWindow, type ClosingStep } from '../components/process/ClosingWindow';
import { OpenComponentsModal } from '../components/process/OpenComponentsModal';
import { DeadlineDates, STATE_WORDS } from '../components/process/DeadlineDates';
import { NextStepForm } from '../components/process/NextStepForm';
import { CasePart, ComponentTop, useStatusWindow, isPendingFilter, PendingPills, PendingRows, Pill, sortPending, UrgentPart, type PendingFilter } from '../components/process/ComponentWork';
import { ComponentHistory } from '../components/process/StatusWindow';
import { plural, todayInIndia } from '../domain/due';
import { StaffDates, myNote } from '../components/process/StaffDates';
import { STATES, componentState, days, dmy, isOver, latestToAsk, untilWords } from '../domain/deadline';
import { ProcessActivitiesPanel } from '../components/process/ProcessActivitiesPanel';
import { ProcessActivitiesTab, ProcessNotesTab } from '../components/process/LeadHistory';
import { processService, processKeys, invalidateComponentData } from '../services/process.service';
import { extractApiError } from '../utils/extractApiError';
import { resolveDisplayContact, displayName, formatDateTime, formatDateDMY } from '../utils/crm';
import { PROCESS_RETURN_REASON_LABELS } from '../types';
import type { CaseDeadlines, MyComponentRow, NearestDeadline, OpenComponent, ComponentDetail, ComponentProcessStatus, DocCase, DocCaseDocument, ProcessReturnReason, SelectedPolicyComponent } from '../types';

/** Parts of the old deadline rules: only a firm that runs them downloads these. */
const AskMoreDaysModal = lazy(() => import('../components/process/AskMoreDaysModal').then(m => ({ default: m.AskMoreDaysModal })));
const DeadlinesPanel = lazy(() => import('../components/process/DeadlinesPanel').then(m => ({ default: m.DeadlinesPanel })));

// ─── Status badge (copy-adapted from DocumentationPage CASE_STATUS_META) ───────
const CASE_STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  INCOMING:                  { label: 'Incoming',           color: '#d97706', bg: 'rgba(245,158,11,0.1)' },
  ACTIVE:                    { label: 'Active',             color: '#2563eb', bg: 'rgba(37,99,235,0.1)'  },
  RETURNED:                  { label: 'Returned',           color: '#dc2626', bg: 'rgba(220,38,38,0.1)'  },
  DOCUMENTATION_READY:       { label: 'Ready',              color: '#059669', bg: 'rgba(5,150,105,0.1)'  },
  TRANSFERRED_TO_PROCESS:    { label: 'Transferred',        color: '#475569', bg: 'rgba(71,85,105,0.1)'  },
  PENDING_PROCESS_REVIEW:    { label: 'Pending Process',    color: '#475569', bg: 'rgba(71,85,105,0.1)'  },
  RETURNED_TO_DOCUMENTATION: { label: 'Returned by Process', color: '#d97706', bg: 'rgba(217,119,6,0.1)' },
  CLOSED:                    { label: 'Closed',             color: '#9ca3af', bg: 'rgba(156,163,175,0.1)'},
  CANCELLED:                 { label: 'Cancelled',          color: '#dc2626', bg: 'rgba(220,38,38,0.1)'  },
  CLOSED_NO_DOCS:            { label: 'Closed No Docs',     color: '#6b7280', bg: 'rgba(107,114,128,0.1)'},
};

function CaseBadge({ status }: { status: string }) {
  const m = CASE_STATUS_META[status] ?? CASE_STATUS_META.ACTIVE;
  return (
    <span style={{
      display: 'inline-block', padding: '2px 6px', borderRadius: 3,
      fontSize: 10, fontWeight: 600, background: m.bg, color: m.color,
      textTransform: 'uppercase', letterSpacing: '0.02em', whiteSpace: 'nowrap',
    }}>
      {m.label}
    </span>
  );
}

function initials(first: string, last: string) {
  return `${first[0] ?? ''}${last[0] ?? ''}`.toUpperCase();
}
function Avatar({ first, last }: { first: string; last: string }) {
  return (
    <div style={{
      width: 22, height: 22, borderRadius: 4, flexShrink: 0,
      background: 'linear-gradient(135deg,#1e293b 0%,#334155 100%)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: 9, fontWeight: 700, color: '#fff', letterSpacing: '0.02em',
    }}>
      {initials(first, last)}
    </div>
  );
}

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

const assignedName = (c: DocCase) =>
  [c.assignedUser?.firstName, c.assignedUser?.lastName].filter(Boolean).join(' ') || c.assignedUser?.emailHandle || '—';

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
type DetailTab = 'overview' | 'components' | 'timeline' | 'documents' | 'notes' | 'activities';

/** Toast a failed save. If the server refused it, our copy is stale (reassigned, completed, frozen): reload it. */
const onSaveError = (refresh: () => void) => (e: unknown) => {
  const { message, status } = extractApiError(e);
  toast.error(message);
  if (status && status < 500) refresh();
};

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

// One state for malformed, foreign, reassigned and failed links, so none of them reveals which it was.
function Unavailable({ actionLabel, onAction }: { actionLabel: string; onAction: () => void }) {
  return (
    <div role="status" style={{ padding: 'var(--space-8) var(--space-6)' }}>
      <EmptyState title="This item is unavailable"
        action={<button type="button" className="btn btn-secondary" onClick={onAction}>{actionLabel}</button>}>
        It may have been reassigned, or you may not have access.
      </EmptyState>
    </div>
  );
}

// An empty caseId is a malformed ?caseId= link.
function ProcessCaseDetailPanel({ caseId, initialTab = 'overview', onClose, onOpenComponent }: { caseId: string; initialTab?: DetailTab; onClose: () => void; onOpenComponent: (selectionId: string) => void }) {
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
        </div>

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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "I have it": the work was given to this person, and now it is theirs. */
function AcceptButton({ selectionId, label, small }: { selectionId: string; label?: string; small?: boolean }) {
  const qc = useQueryClient();
  const refresh = () => invalidateComponentData(qc);
  const mut = useMutation({ mutationFn: () => processService.acceptComponent(selectionId), onSuccess: refresh, onError: onSaveError(refresh) });
  return (
    <button type="button" className="btn btn-primary" style={small ? { height: 24, paddingInline: 10, fontSize: 12 } : undefined} aria-label={label} disabled={mut.isPending}
      onClick={e => { e.stopPropagation(); mut.mutate(); }}>I have it</button>
  );
}

function ComponentPanel({ selectionId, viewAll, canAssign, engineOff, onClose, onOpenCase }: {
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

// top: -32 cancels <main>'s 32px top padding so the header pins flush under the TopBar, as on /documentation.
const LIST_HEADER: React.CSSProperties = {
  gap: 12, padding: '6px 12px', position: 'sticky', top: -32, zIndex: 2,
  background: 'var(--bg-app)', borderBottom: '1px solid var(--border-medium)',
};

// The list of a firm that runs the old deadline rules. Everybody else gets PendingRows.
type CompFilter = '' | ComponentProcessStatus | 'BLOCKED';
const COMP_PILLS: { key: CompFilter; label: string; color: string; bg: string }[] = [
  { key: '',            label: 'All',         color: 'var(--text-primary)', bg: 'var(--bg-muted)' },
  { key: 'NOT_STARTED', label: 'Not started', color: '#475569', bg: 'rgba(71,85,105,0.1)' },
  { key: 'IN_PROGRESS', label: 'In progress', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  { key: 'COMPLETED',   label: 'Completed',   color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  { key: 'BLOCKED',     label: 'Blocked',     color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
];
const isBlocked = (r: MyComponentRow) => r.requirementStatuses.includes('BLOCKED');
const hasOldRules = (rows?: MyComponentRow[]) => !!rows?.some(r => r.holder !== undefined);

// caseId (from a ?caseId= link) only narrows rows the server already scoped to this user.
function MyComponentsView({ caseId, onClearCase, onOpen, setsDates }: { caseId: string | null; onClearCase: () => void; onOpen: (selectionId: string) => void; /** Else a manager does, and the page says that it waits. */ setsDates: boolean }) {
  const qc = useQueryClient();
  const { user } = useAuth() as { user?: { id: string } };
  const [params] = useSearchParams();
  // ?status= comes from the Overview cards.
  const [filter, setFilter] = useState<CompFilter>(() => COMP_PILLS.find(p => p.key === params.get('status'))?.key ?? '');
  const [pending, setPending] = useState<PendingFilter>(() => { const v = params.get('status'); return isPendingFilter(v) ? v : ''; });
  const [search, setSearch] = useState('');
  const { data, isLoading, isFetching, isError, error } = useQuery({
    queryKey: processKeys.myComponents(),
    queryFn: () => processService.listMyComponents(),
    staleTime: 15_000,
  });
  // The dates alone are every firm's. A holder comes only with the old deadline rules, which count days by the office calendar; no calendar: they are off.
  const old = hasOldRules(data);
  const { data: cal, error: noCal } = useQuery({ queryKey: processKeys.calendar(), queryFn: () => processService.officeCalendar(), staleTime: 300_000, enabled: old });
  const on = old && cal !== null;
  // The link usually announces a new assignment, which a cached list wouldn't have yet.
  useEffect(() => { if (caseId) void qc.invalidateQueries({ queryKey: processKeys.myComponents() }); }, [caseId, qc]);
  const all = useMemo(() => {
    const mine = (data ?? []).filter(r => caseId === null || r.case.id === caseId);
    if (!on || !cal) return mine;
    // The riskiest first, finished ones last.
    const risk = (r: MyComponentRow) => r.case.frozen ? STATES.length : STATES.indexOf(componentState(r.deadline, cal, r.processStatus === 'COMPLETED', r.closing));
    return mine.sort((a, b) => risk(a) - risk(b) || (a.deadline?.actualDate ?? '').localeCompare(b.deadline?.actualDate ?? ''));
  }, [data, caseId, on, cal]);
  const sorted = useMemo(() => sortPending(on ? [] : all, setsDates), [all, on, setsDates]);

  const count = (k: CompFilter) => k === '' ? all.length : k === 'BLOCKED' ? all.filter(isBlocked).length : all.filter(r => r.processStatus === k).length;
  const q = search.trim().toLowerCase();
  const rows = all.filter(r =>
    (filter === '' || (filter === 'BLOCKED' ? isBlocked(r) : r.processStatus === filter)) &&
    (!q || [r.case.company, r.case.caseNumber, r.policyName, r.componentName].some(v => v?.toLowerCase().includes(q))));

  // Shown in place of the rows; the search box and the pills stay where they are.
  const instead = isLoading || (on && !cal && !noCal) ? <LoadingRows rows={5} />
    : isError || (on && !cal) ? <p role="alert" style={{ fontSize: 13, color: 'var(--color-danger)', padding: '20px 12px' }}>Could not load your components: {extractApiError(error ?? noCal).message}</p>
    : all.length > 0 ? null
    : caseId === null ? <EmptyState title="Nothing assigned to you yet" />
    : isFetching && UUID_RE.test(caseId) ? <LoadingRows rows={5} />
    : <Unavailable actionLabel="Show all my components" onAction={onClearCase} />;
  const caseLabel = all[0]?.case.caseNumber ?? all[0]?.case.company ?? 'one case';

  return (
    <>
      <div className="sh-tools">
        <div className="sh-search">
          <Search size={14} />
          <input className="input" placeholder="Search components…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search components" />
        </div>
      </div>
      <div className="sh-pills">
        {!on ? <PendingPills filter={pending} onFilter={setPending} count={data && sorted.count} setsDates={setsDates} /> : COMP_PILLS.map(p => {
          const active = filter === p.key;
          const n = count(p.key);
          return (
            <button key={p.key} type="button" aria-pressed={active} onClick={() => setFilter(active ? '' : p.key)}
              className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: p.color, background: p.bg, borderColor: p.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: p.color, opacity: 1 } : undefined} />
              {p.label}
              {data && <span className="stage-pill-count">{n}</span>}
            </button>
          );
        })}
      </div>
      {instead ?? <>
      {caseId !== null && (
        <button type="button" className="btn btn-secondary" onClick={onClearCase} aria-label={`Show all cases (now: ${caseLabel})`}
          style={{ height: 24, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, margin: '4px 12px 8px' }}>
          Case {caseLabel} <X size={12} aria-hidden="true" />
        </button>
      )}
      {!on || !cal ? <PendingRows all={sorted.all} filter={pending} search={search} setsDates={setsDates} userId={user?.id} onOpen={onOpen} /> : <>
      <div className="sm-hide dl-mine-grid" style={{ display: 'grid', ...LIST_HEADER }}>
        {['Case', 'Policy · Component', 'Status', 'Received', ''].map((h, i) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)' }}>{h}</div>
        ))}
      </div>
      {rows.map(r => {
        const { received, total, blocked } = fractionFromStatuses(r.requirementStatuses);
        const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
        const note = myNote(r.holder, r.closing), called = `${r.componentName}, ${r.case.company || r.case.caseNumber || ''}`;
        return (
          <div key={r.selectionId} className="dense-row dl-mine" onClick={() => onOpen(r.selectionId)}>
            <div className="dl-mine-top dl-mine-grid">
              <div className="dl-mine-text" style={{ minWidth: 0 }}>
                <div title={r.case.company ?? undefined} style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', ...ellipsis }}>{r.case.company || 'Company not set'}</div>
                {r.case.caseNumber && <div style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--text-tertiary)', ...ellipsis }}>{r.case.caseNumber}</div>}
              </div>
              <div className="dl-mine-text" style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', ...ellipsis }}>{r.policyName}</div>
                <button type="button" className="dl-mine-name" onClick={e => { e.stopPropagation(); onOpen(r.selectionId); }}>{r.componentName}</button>
              </div>
              <div><ComponentStatusChip status={r.processStatus} closing={r.closing} /></div>
              <div className="dl-mine-prog">
                {total === 0 ? <span style={MICRO}>No requirements</span>
                  : <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total} label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />}
                {r.case.frozen && <div style={MICRO}>Case complete</div>}
              </div>
              <div className="dl-mine-act">
                {blocked > 0 && <span role="img" aria-label={`${blocked} blocked`} style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)' }}>⚠ {blocked}</span>}
                {r.holder && !r.holder.accepted && <AcceptButton small selectionId={r.selectionId} label={`I have it: ${called}`} />}
                <ChevronRight size={14} style={{ color: 'var(--text-tertiary)' }} />
              </div>
            </div>
            <DeadlineDates deadline={r.deadline} cal={cal} done={r.processStatus === 'COMPLETED' || r.case.frozen} closing={r.closing} />
                        {note && <p className="dl-mine-note">{note}</p>}
          </div>
        );
      })}
      </>}
      </>}
    </>
  );
}

// ─── Dense case row ───────────────────────────────────────────────────────────
const CASE_GRID = 'minmax(200px,1.8fr) minmax(130px,1fr) minmax(120px,1fr) 160px';
const CASE_GRID_URGENT = 'minmax(170px,1.4fr) 130px minmax(100px,.7fr) minmax(280px,2.4fr) 160px';
const CASE_GRID_NEAREST = 'minmax(200px,1.8fr) minmax(130px,.8fr) minmax(110px,.8fr) minmax(190px,1.4fr) 160px';

/** How the nearest open component stands, then the date that matters next, always by name. */
function Nearest({ near: n }: { near: NearestDeadline | null }) {
  if (!n) return <div className="dl-near" data-testid="nearest"><span>No open component</span></div>;
  const [label, tone] = STATE_WORDS[n.state];
  const date = !n.actualDate ? 'No Actual Date' : n.proposedDate && (n.state === 'NOT_DUE' || n.state === 'DUE_SOON') ? `Proposed Date ${dmy(n.proposedDate)}` : `Actual Date ${dmy(n.actualDate)}`;
  return <div className="dl-near" data-testid="nearest"><div><b className={`dl-${tone}`}>{label}</b> · {n.componentName}</div><span>{date}{n.more > 0 && ` · ${n.more} more open`}</span></div>;
}

function CaseRow({ docCase, onOpen, actions, setsDates }: { docCase: DocCase; onOpen: () => void; actions: React.ReactNode; setsDates: boolean }) {
  return (
    <div className={`dense-row sm-wrap${docCase.nearest === undefined && docCase.components !== undefined ? ' cs-lead' : ''}`} onClick={onOpen}
      style={{
        display: 'grid', gridTemplateColumns: docCase.nearest !== undefined ? CASE_GRID_NEAREST : docCase.components !== undefined ? CASE_GRID_URGENT : CASE_GRID, alignItems: 'center', gap: 12,
        cursor: 'pointer', padding: '8px 12px', borderBottom: '1px solid var(--border-light)',
      }}>
      <div className="sm-name" style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <Avatar first={docCase.lead.firstName} last={docCase.lead.lastName} />
        <div style={{ minWidth: 0 }}>
          <div title={docCase.lead.company ?? undefined} style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {docCase.lead.company || 'Company not set'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {docCase.lead.firstName} {docCase.lead.lastName}{docCase.caseNumber ? ` · ${docCase.caseNumber}` : ''}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center' }}><CaseBadge status={docCase.status} /></div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        {assignedName(docCase)}
      </div>
      {docCase.nearest !== undefined ? <Nearest near={docCase.nearest} />
        : docCase.components !== undefined && <div className="sm-line cs-lead-part" style={{ minWidth: 0 }}><UrgentPart of={docCase.components} setsDates={setsDates} waiting={docCase.status === 'PENDING_PROCESS_REVIEW' ? 'Not accepted yet' : docCase.status === 'RETURNED_TO_DOCUMENTATION' ? 'With Documentation' : 'No open component'} /></div>}
      <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, marginLeft: 'auto' }}>
        {actions}
        <ChevronRight size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
      </div>
    </div>
  );
}

// ─── Status filter pills — buckets match the counts/dashboard keys ────────────
const PILL_DEFS: { key: string; label: string; color: string; bg: string; countKey?: 'incoming' | 'processing' | 'completed' | 'returned' | 'overdue' }[] = [
  { key: '',           label: 'All Cases',  color: 'var(--text-primary)', bg: 'var(--bg-muted)' },
  { key: 'incoming',   label: 'Incoming',   color: '#d97706', bg: 'rgba(245,158,11,0.1)', countKey: 'incoming' },
  { key: 'processing', label: 'Processing', color: '#2563eb', bg: 'rgba(37,99,235,0.1)',  countKey: 'processing' },
  { key: 'completed',  label: 'Completed',  color: '#059669', bg: 'rgba(5,150,105,0.1)',  countKey: 'completed' },
  { key: 'returned',   label: 'Returned',   color: '#dc2626', bg: 'rgba(220,38,38,0.1)',  countKey: 'returned' },
  { key: 'overdue',    label: 'Overdue',    color: '#dc2626', bg: 'rgba(220,38,38,0.1)',  countKey: 'overdue' },
];

type ProcessView = 'cases' | 'deadlines' | 'components' | 'activities';
const PROCESS_TABS: readonly (readonly [ProcessView, string])[] = [['cases', 'Cases'], ['deadlines', 'Deadlines'], ['components', 'My components'], ['activities', 'Activities']];

// ─── Page ─────────────────────────────────────────────────────────────────────
export const ProcessQueuePage: React.FC = () => {
  const { permissions } = useAuth();
  const qc = useQueryClient();
  const [returning, setReturning] = useState<DocCase | null>(null);
  const viewAll = permissions.can('process:case:view-all');
  const [chosenView, setView] = useState<ProcessView>('cases');
  const [openOn, setOpenOn] = useState<string>(); // the list the Activities tab opens on; undefined = the remembered one
  const [buttonSlot, setButtonSlot] = useState<HTMLElement | null>(null); // Activities puts its Schedule button here
  useDueLink(() => { setOpenOn(undefined); setView('activities'); });
  const view = viewAll ? chosenView : 'components';
  const engineQ = useCaseEngineSettings();
  const engineOff = !engineQ.isLoading && !engineQ.data?.caseOperationsEngineEnabled;
  const [params, setParams] = useSearchParams();
  const componentId = params.get('component');
  const dropParam = (key: string) => setParams(prev => { const n = new URLSearchParams(prev); n.delete(key); return n; }, { replace: true });
  const closeComponent = () => dropParam('component');
  const openComponent = (id: string) => setParams(prev => { const n = new URLSearchParams(prev); n.set('component', id); return n; });
  // ?status= comes from the Overview cards; an unknown value means no filter.
  const [statusBucket, setStatusBucket] = useState(() => [...PILL_DEFS.map(p => p.key), 'late-components', 'needs-dates'].find(k => k === params.get('status')) ?? '');
  const [search, setSearch] = useState('');
  const [openCase, setOpenCase] = useState<{ id: string; tab?: DetailTab; link: number } | null>(null);
  const setSelectedCaseId = (id: string | null) => setOpenCase(prev => id === null ? null : { ...prev, id, link: prev?.link ?? 0 });

  // ?caseId= (bulk-assign notification). Case viewers get the case itself, opened on Components;
  // everyone else keeps the param as a filter over their own components (MyComponentsView).
  const linkedCaseId = params.get('caseId');
  useEffect(() => {
    if (!viewAll || linkedCaseId === null) return;
    // `link` remounts the panel, so following the link again returns to Components.
    setOpenCase(prev => ({ id: UUID_RE.test(linkedCaseId) ? linkedCaseId : '', tab: 'components', link: (prev?.link ?? 0) + 1 }));
    setParams(prev => { const n = new URLSearchParams(prev); n.delete('caseId'); return n; }, { replace: true });
  }, [viewAll, linkedCaseId, setParams]);

  const { data: queue, isLoading, isError, error, refetch } = useQuery({
    queryKey: processKeys.cases({ status: statusBucket || undefined, search: search || undefined }),
    queryFn: () => processService.listCases({ status: statusBucket || undefined, search: search || undefined, pageSize: 50 }),
    staleTime: 15_000,
    enabled: viewAll,
  });
  const cases = queue?.cases ?? [];
  // Remembered, so that the tab does not come and go while another search loads.
  const [deadlinesOn, setDeadlinesOn] = useState(false);
  if (queue && !!queue.deadlines !== deadlinesOn) setDeadlinesOn(!!queue.deadlines);
  const { data: check } = useQuery({ // after the list, so the list never waits for it
    queryKey: processKeys.deadlines('decide', 1), queryFn: () => processService.deadlineList('decide', 1), staleTime: 15_000, enabled: viewAll && deadlinesOn && !isLoading,
  });
  const { data: parts } = useQuery({ // after the list too
    queryKey: processKeys.componentCounts(), queryFn: () => processService.componentCounts(), staleTime: 15_000, enabled: viewAll && !isLoading && !deadlinesOn && (cases.some(c => c.components !== undefined) || ['late-components', 'needs-dates'].includes(statusBucket)),
  });
  const toDecide = check ? check.counts.decide - check.decided : 0;

  // KPI tiles + pill badges from the dedicated dashboard endpoint (single source).
  const { data: dash, isError: dashError } = useQuery({
    queryKey: processKeys.dashboard(),
    queryFn: () => processService.getDashboard(),
    staleTime: 30_000,
    enabled: viewAll,
  });
  const counts = dashError ? undefined : dash;
  const total = counts && counts.incoming + counts.processing + counts.completed + counts.returned;
  const work = useActivityCounts('process-activities-global', processService.activityCounts, viewAll && !isLoading); // after the list, so the list never waits for them
  // Staff without the full queue: the sentence is about their own components (the same question the list below asks).
  const { data: own, isError: ownFailed } = useQuery({
    queryKey: processKeys.myComponents(), queryFn: () => processService.listMyComponents(), staleTime: 15_000, enabled: !viewAll && !engineOff,
  });
  const { data: ownCal } = useQuery({ queryKey: processKeys.calendar(), queryFn: () => processService.officeCalendar(), staleTime: 300_000, enabled: hasOldRules(own) });
  const ownBlocked = own?.filter(isBlocked).length ?? 0;
  const pendingOwn = own && (!hasOldRules(own) || ownCal === null) ? sortPending(own, permissions.can('process:assign')) : null;
  const ownLate = own?.filter(r => r.processStatus !== 'COMPLETED' && !r.closing?.filed && !r.closing?.stopped && !r.case.frozen && r.deadline && r.deadline.actualDate < (ownCal?.today ?? todayInIndia())).length ?? 0;
  const known = (n: number | undefined, failed: boolean, what: string) => n !== undefined ? `${n} ${what}${n !== 1 ? 's' : ''}` : failed ? 'Not loaded' : 'Loading…';

  // Phase 2b — operational metrics (last 30 days), same view-all/self scope as the queue.
  const { data: report } = useQuery({
    queryKey: processKeys.reports(),
    queryFn: () => processService.getReportsSummary(),
    staleTime: 60_000,
    enabled: viewAll,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['process-cases'] });
    qc.invalidateQueries({ queryKey: processKeys.dashboard() });
    qc.invalidateQueries({ queryKey: processKeys.reports() });
    qc.invalidateQueries({ queryKey: processKeys.componentCounts() });
  };

  const acceptMut = useMutation({
    mutationFn: (id: string) => processService.accept(id),
    onSuccess: () => { toast.success('Case accepted'); invalidate(); },
    onError: (err) => { toast.error(extractApiError(err).message); invalidate(); },
  });

  const returnMut = useMutation({
    mutationFn: (v: { id: string; reasonCode: ProcessReturnReason; note: string }) =>
      processService.returnToDocumentation(v.id, v.reasonCode, v.note),
    onSuccess: () => { toast.success('Case returned to Documentation'); setReturning(null); invalidate(); },
    onError: (err) => { toast.error(extractApiError(err).message); invalidate(); },
  });

  const [stillOpen, setStillOpen] = useState<OpenComponent[] | null>(null);
  const completeMut = useMutation({
    mutationFn: (id: string) => processService.complete(id),
    onSuccess: () => { toast.success('Case marked complete'); invalidate(); },
    onError: (err) => { const { message, details } = extractApiError(err); if (details?.open?.length) setStillOpen(details.open); else toast.error(message); invalidate(); },
  });

  const canAccept = permissions.can('process:accept') && permissions.can('process:case:view-all');
  const canReturn = permissions.can('process:return');
  const canComplete = permissions.can('process:case:complete');

  const rowActions = (c: DocCase) => {
    // A Process-completed case keeps status TRANSFERRED_TO_PROCESS; show its state, not actions.
    if (c.processHandoffState === 'COMPLETED') {
      return (
        <span style={{
          display: 'inline-block', padding: '2px 6px', borderRadius: 3, fontSize: 10, fontWeight: 600,
          background: 'rgba(5,150,105,0.1)', color: '#059669', textTransform: 'uppercase', letterSpacing: '0.02em',
        }}>
          Process complete
        </span>
      );
    }
    // Accept/Return are only valid while the case is still pending Process review (server precondition);
    // once accepted (TRANSFERRED_TO_PROCESS), the Manager-only Complete action applies instead.
    const pending = c.status === 'PENDING_PROCESS_REVIEW';
    const acceptedOwned = c.status === 'TRANSFERRED_TO_PROCESS' && c.processHandoffState === 'ACCEPTED';
    if (!pending && !acceptedOwned) return null;
    return (
      <>
        {canAccept && pending && (
          <button type="button" className="btn btn-primary" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
            disabled={acceptMut.isPending} onClick={() => acceptMut.mutate(c.id)}>
            Accept
          </button>
        )}
        {canReturn && pending && (
          <button type="button" className="btn btn-ghost" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
            onClick={() => setReturning(c)}>
            Return
          </button>
        )}
        {canComplete && acceptedOwned && (
          <button type="button" className="btn btn-primary" style={{ height: 24, paddingInline: 10, fontSize: 12 }}
            disabled={completeMut.isPending} onClick={() => completeMut.mutate(c.id)}>
            Complete
          </button>
        )}
      </>
    );
  };

  return (
    <div className="dept-page sh-two">
      <DepartmentHeader title="Process" tabs={!viewAll ? [] : deadlinesOn ? PROCESS_TABS : PROCESS_TABS.filter(([v]) => v !== 'deadlines')} dots={toDecide ? { deadlines: 'needs a decision' } : undefined} view={view} onView={(v, list) => { setOpenOn(list); setView(v); }}
        slotRef={setButtonSlot} work={work} taskWord="task"
        hideWork={view === 'deadlines'}
        facts={view === 'deadlines' ? check ? [
          <span key="decide">{toDecide} {toDecide === 1 ? 'needs' : 'need'} a decision today</span>,
          <span key="past" className={check.counts.late ? 'sh-late' : undefined}>{check.counts.late} past the Actual Date</span>,
          <span key="undated">{check.counts.undated} undated</span>,
        ] : ['Loading…'] : viewAll ? [
          <span key="cases">{known(total, dashError, 'case')}</span>,
          counts && <span key="incoming">{counts.incoming} incoming</span>,
          !!check?.counts.late && <button key="past" type="button" className="sh-late dl-link" onClick={() => setView('deadlines')}>{check.counts.late} component{check.counts.late === 1 ? '' : 's'} past the Actual Date</button>,
          parts && <span key="parts" className={parts.late ? 'sh-late' : undefined}>{plural(parts.late, 'late component')}</span>,
        ] : engineOff ? [] : pendingOwn ? [
          <span key="open">{plural(pendingOwn.count(''), 'open component')}</span>,
          pendingOwn.count('OVERDUE') > 0 && <span key="overdue" className="sh-late">{pendingOwn.count('OVERDUE')} overdue</span>,
          pendingOwn.count('TODAY') > 0 && <span key="due-today">{pendingOwn.count('TODAY')} due today</span>,
        ] : [
          <span key="own">{known(own?.length, ownFailed, 'component')}</span>,
          own && <span key="blocked" className={ownBlocked ? 'sh-late' : undefined}>{ownBlocked} blocked</span>,
          ownLate > 0 && <span key="past" className="sh-late">{ownLate} past the Actual Date</span>,
        ]} />

      {view === 'activities' ? <ProcessActivitiesPanel onOpenCase={setSelectedCaseId} compact={{ counts: work, buttonSlot, openOn }} />
      : view === 'deadlines' ? <Later wait={<LoadingRows rows={4} />}><DeadlinesPanel canAssign={permissions.can('process:assign')} documentation={permissions.can('doc:case:view-all')} onOpenCase={setSelectedCaseId} /></Later>
      : view === 'components' ? (
        engineOff
          ? <EmptyState title="Component work isn't enabled for this organization" />
          : <MyComponentsView caseId={viewAll ? null : linkedCaseId} onClearCase={() => dropParam('caseId')} onOpen={openComponent} setsDates={permissions.can('process:assign')} />
      ) : (
      <>
      <div className="sh-tools">
        <div className="sh-search">
          <Search size={14} />
          <DebouncedSearch label="Search process cases" placeholder="Search cases…" initial={search} onSearch={setSearch} />
        </div>
      </div>
      <div className="sh-pills">
        {PILL_DEFS.map(pill => {
          const active = statusBucket === pill.key;
          const count = pill.countKey ? counts?.[pill.countKey] : undefined;
          return (
            <button key={pill.key} type="button" aria-pressed={active}
              onClick={() => setStatusBucket(active ? '' : pill.key)}
              className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: pill.color, background: pill.bg, borderColor: pill.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: pill.color, opacity: 1 } : undefined} />
              {pill.label}
              {count !== undefined && <span className="stage-pill-count">{count}</span>}
            </button>
          );
        })}
        {parts && ([['late-components', 'Late components', parts.lateCases, true], ['needs-dates', permissions.can('process:assign') ? 'Needs dates' : 'Waiting for dates', parts.needDates, false]] as const).map(([key, label, n, late]) => (
          <Pill key={key} on={statusBucket === key} label={label} count={n} late={late} onClick={() => setStatusBucket(statusBucket === key ? '' : key)} />
        ))}
      </div>

      {/* Operational metrics (Phase 2b) */}
      {report && (
        <p className="sh-fig">Last 30 days: <b>{report.timeInProcess.sampleCount ? `${report.timeInProcess.medianDays} day${report.timeInProcess.medianDays !== 1 ? 's' : ''}` : '—'}</b> typical time · <b>{report.completedInWindow}</b> completed · <b>{report.blockedCases}</b> blocked cases · <b>{report.blockedRequirements}</b> blocked requirements</p>
      )}

      {/* List header */}
      <div className={`sm-hide${!deadlinesOn && cases.some(c => c.components !== undefined) ? ' cs-lead-head' : ''}`} style={{ display: 'grid', gridTemplateColumns: deadlinesOn ? CASE_GRID_NEAREST : cases.some(c => c.components !== undefined) ? CASE_GRID_URGENT : CASE_GRID, ...LIST_HEADER }}>
        {['Lead', 'Status', 'Assigned', ...(deadlinesOn ? ['Nearest deadline'] : cases.some(c => c.components !== undefined) ? ['Most urgent component'] : []), ''].map((h, i, all) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)', textAlign: i === all.length - 1 ? 'right' : 'left' }}>{h}</div>
        ))}
      </div>

      {isLoading ? (
        <LoadingRows rows={8} height={34} />
      ) : isError && !queue ? (
        <NotLoaded what="cases" error={error} again={() => void refetch()} />
      ) : cases.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-tertiary)' }}>
          <FileText size={40} style={{ margin: '0 auto 12px', opacity: 0.3 }} />
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No cases</div>
          <div style={{ fontSize: 13 }}>{search ? 'No cases match your search' : 'Cases handed over by Documentation appear here'}</div>
        </div>
      ) : (
        cases.map(c => (
          <CaseRow key={c.id} docCase={c} setsDates={permissions.can('process:assign')} onOpen={() => setSelectedCaseId(c.id)} actions={rowActions(c)} />
        ))
      )}
      </>
      )}

      {/* Component panel (row click or ?component= deep link) */}
      <ContextPanel isOpen={!!componentId} onClose={closeComponent} width={1040} hideCloseButton ariaLabel="Component">
        {componentId && (
          <ComponentPanel selectionId={componentId} viewAll={viewAll} canAssign={permissions.can('process:assign')} engineOff={engineOff} onClose={closeComponent}
            onOpenCase={id => { closeComponent(); setSelectedCaseId(id); }} />
        )}
      </ContextPanel>

      {/* Detail panel */}
      <ContextPanel isOpen={!!openCase} onClose={() => setSelectedCaseId(null)} width={1040} hideCloseButton ariaLabel="Process case">
        {openCase && <ProcessCaseDetailPanel key={openCase.link} caseId={openCase.id} initialTab={openCase.tab} onClose={() => setSelectedCaseId(null)}
          onOpenComponent={id => { setSelectedCaseId(null); openComponent(id); }} />}
      </ContextPanel>

      {stillOpen && <OpenComponentsModal open={stillOpen} onClose={() => setStillOpen(null)} />}
      {returning && (
        <ReturnToDocumentationDialog
          docCase={returning}
          submitting={returnMut.isPending}
          onClose={() => setReturning(null)}
          onConfirm={(reasonCode, note) => returnMut.mutate({ id: returning.id, reasonCode, note })}
        />
      )}
    </div>
  );
};
