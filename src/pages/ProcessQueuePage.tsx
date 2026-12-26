import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { KpiCard } from '../components/dashboard/KpiCard';
import { CaseDocumentsList, DocStatusChip, FileActions } from '../components/process/CaseDocumentsList';
import { ProgressBar } from '../components/ui/ProgressBar';
import { EmptyState, LoadingRows } from '../components/EmptyState';
import { useCaseEngineSettings } from '../hooks/useCaseFields';
import { caseDocumentRows } from '../utils/caseDocuments';
import { buildPendingNames } from '../utils/pendingReminder';
import { caseRollup, fractionFromStatuses } from '../utils/componentProgress';
import { ProcessActivitiesPanel } from '../components/process/ProcessActivitiesPanel';
import { processService, processKeys, invalidateComponentData, type ProcessActivity, type StageAction } from '../services/process.service';
import { extractApiError } from '../utils/extractApiError';
import { resolveDisplayContact, displayName, formatDateTime, formatDateDMY } from '../utils/crm';
import { PROCESS_RETURN_REASON_LABELS } from '../types';
import type { MyComponentRow, ComponentDetail, ComponentProcessStatus, DocCase, DocCaseDocument, ProcessReturnReason, SelectedPolicyComponent } from '../types';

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
          {submitting ? 'Returning…' : 'Return to Documentation'}
        </button>
      </div>
    </Modal>
  );
}

// ─── Case detail panel (ContextPanel) ─────────────────────────────────────────
type DetailTab = 'overview' | 'components' | 'timeline' | 'stages' | 'requirements' | 'documents' | 'notes' | 'activities';

/** Toast a failed save. If the server refused it, our copy is stale (reassigned, completed, frozen): reload it. */
const onSaveError = (refresh: () => void) => (e: unknown) => {
  const { message, status } = extractApiError(e);
  toast.error(message);
  if (status && status < 500) refresh();
};

const loadError = (what: string, error: unknown) => (
  <p role="alert" style={{ fontSize: 13, color: 'var(--color-danger)' }}>Could not load {what}: {extractApiError(error).message}</p>
);

// ─── Per-case Process activity feed (Phase 1b) ────────────────────────────────
// scheduledAt => PENDING follow-up; empty => COMPLETED log entry (mirrors Doc semantics).
function ProcessActivitiesTab({ caseId }: { caseId: string }) {
  const { permissions } = useAuth();
  const canWrite = permissions.can('process:activity:write');
  const qc = useQueryClient();
  const [type, setType] = useState('FOLLOW_UP');
  const [subject, setSubject] = useState('');
  const [when, setWhen] = useState('');

  const { data: acts = [], isLoading, error } = useQuery({
    queryKey: processKeys.activities(caseId),
    queryFn: () => processService.listCaseActivities(caseId),
    staleTime: 10_000,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: processKeys.activities(caseId) });
  const addMut = useMutation({
    mutationFn: () => processService.createCaseActivity(caseId, { type, subject: subject.trim(), scheduledAt: when ? new Date(when).toISOString() : undefined }), // the input is local time without a zone
    onSuccess: () => { setSubject(''); setWhen(''); invalidate(); },
    onError: (e) => toast.error(extractApiError(e).message),
  });
  const doneMut = useMutation({
    mutationFn: (id: string) => processService.completeActivity(id),
    onSuccess: () => invalidate(),
    onError: onSaveError(invalidate),
  });

  const actorName = (a: ProcessActivity) => a.actor ? `${a.actor.firstName ?? ''} ${a.actor.lastName ?? ''}`.trim() : '';
  const fmt = (s: string | null) => s ? formatDateTime(s) : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {canWrite && (
        <form onSubmit={e => { e.preventDefault(); if (subject.trim()) addMut.mutate(); }}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="input" value={type} onChange={e => setType(e.target.value)} style={{ width: 120 }} aria-label="Activity type">
            {['FOLLOW_UP', 'CALL', 'MEETING', 'NOTE', 'OTHER'].map(t => <option key={t} value={t}>{readable(t)}</option>)}
          </select>
          <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Subject…" value={subject} onChange={e => setSubject(e.target.value)} aria-label="Activity subject" />
          <input className="input" type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="Schedule (optional)" style={{ width: 190 }} />
          <button type="submit" className="btn btn-primary" disabled={!subject.trim() || addMut.isPending}>{addMut.isPending ? 'Adding…' : 'Add'}</button>
        </form>
      )}
      {isLoading ? (
        <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>Loading activities…</p>
      ) : error && acts.length === 0 ? loadError('activities', error) : acts.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>No Process activities on this case yet.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {acts.map(a => (
            <div key={a.id} className="surface" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 8 }}>
              <Clock size={14} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{a.subject}</div>
                <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>
                  {readable(a.type)}
                  {a.state === 'PENDING' && a.scheduledAt ? ` · due ${fmt(a.scheduledAt)}` : a.completedAt ? ` · done ${fmt(a.completedAt)}` : ''}
                  {actorName(a) ? ` · ${actorName(a)}` : ''}
                </div>
              </div>
              {a.state === 'PENDING'
                ? (canWrite
                  ? <button type="button" className="btn btn-ghost" disabled={doneMut.isPending} onClick={() => doneMut.mutate(a.id)}>Complete</button>
                  : <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Pending</span>)
                : <span style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>Done</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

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

// ─── Stages tab (Case Operations Engine, Phase 1c) ────────────────────────────
const STAGE_META: Record<string, { label: string; color: string }> = {
  PENDING: { label: 'Pending', color: 'var(--text-tertiary)' },
  READY: { label: 'Ready', color: '#475569' },
  IN_PROGRESS: { label: 'In progress', color: '#2563eb' },
  WAITING_EXTERNAL: { label: 'Waiting on external', color: '#d97706' },
  BLOCKED: { label: 'Blocked', color: '#dc2626' },
  COMPLETED: { label: 'Completed', color: '#059669' },
  SKIPPED: { label: 'Skipped', color: 'var(--text-tertiary)' },
};
const SLA_COLOR: Record<string, string> = { ON_TRACK: '#059669', AT_RISK: '#d97706', OVERDUE: '#dc2626' };

// Stage actions offered per status, gated by the Phase-1c perms (backend re-enforces).
function stageActions(status: string, can: (p: string) => boolean): { action: StageAction; label: string }[] {
  switch (status) {
    case 'READY': return can('case-stage:start') ? [{ action: 'start', label: 'Start' }] : [];
    case 'IN_PROGRESS': return [
      ...(can('case-stage:complete') ? [{ action: 'complete' as const, label: 'Complete' }] : []),
      ...(can('case-stage:pause') ? [{ action: 'pause' as const, label: 'Pause' }] : []),
    ];
    case 'WAITING_EXTERNAL': return can('case-stage:resume') ? [{ action: 'resume', label: 'Resume' }] : [];
    case 'BLOCKED': return can('sla:unlock') ? [{ action: 'unlock', label: 'Unlock' }] : [];
    case 'COMPLETED': case 'SKIPPED': return can('case-stage:reopen') ? [{ action: 'reopen', label: 'Reopen' }] : [];
    default: return [];
  }
}

function InitializeTimeline({ caseId }: { caseId: string }) {
  const { permissions } = useAuth();
  const canManage = permissions.can('case-timeline:manage');
  const qc = useQueryClient();
  const [typeId, setTypeId] = useState('');
  const { data: types = [] } = useQuery({
    queryKey: ['process-case-types'],
    queryFn: () => processService.listCaseTypes(),
    enabled: canManage,
    retry: false,
  });
  const activeTypes = types.filter(t => t.status === 'ACTIVE');
  const initMut = useMutation({
    mutationFn: () => processService.initializeTimeline(caseId, typeId),
    onSuccess: () => { toast.success('Timeline initialized'); qc.invalidateQueries({ queryKey: processKeys.timeline(caseId) }); },
    onError: (e) => toast.error(extractApiError(e).message),
  });
  if (!canManage) return <div className="surface" style={{ padding: 16, fontSize: 13, color: 'var(--text-tertiary)', borderRadius: 8 }}>No timeline yet. A Process Manager can initialize one.</div>;
  return (
    <div className="surface" style={{ padding: 16, borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>No timeline yet</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <select className="input" value={typeId} onChange={e => setTypeId(e.target.value)} style={{ minWidth: 200 }} aria-label="Case type">
          <option value="">Select a case type…</option>
          {activeTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button type="button" className="btn btn-primary" disabled={!typeId || initMut.isPending} onClick={() => initMut.mutate()}>
          {initMut.isPending ? 'Initializing…' : 'Initialize timeline'}
        </button>
      </div>
      {activeTypes.length === 0 && <div style={{ fontSize: 11, color: 'var(--text-tertiary)' }}>No active case types are configured for this tenant.</div>}
    </div>
  );
}

function StagesTab({ caseId }: { caseId: string }) {
  const { permissions } = useAuth();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: processKeys.timeline(caseId),
    queryFn: () => processService.getTimeline(caseId),
    retry: false,
  });
  const httpStatus = (error as { response?: { status?: number } } | null)?.response?.status;
  const actMut = useMutation({
    mutationFn: ({ stageId, action }: { stageId: string; action: StageAction }) => processService.stageAction(caseId, stageId, action),
    onSuccess: () => qc.invalidateQueries({ queryKey: processKeys.timeline(caseId) }),
    onError: onSaveError(() => qc.invalidateQueries({ queryKey: processKeys.timeline(caseId) })),
  });

  if (isLoading) return <p style={{ fontSize: 13, color: 'var(--text-tertiary)' }}>Loading stages…</p>;
  // Engine disabled for the tenant → degrade gracefully (Q6).
  if (httpStatus === 403) return <div className="surface" style={{ padding: 16, fontSize: 13, color: 'var(--text-tertiary)', borderRadius: 8 }}>Stage tracking isn’t enabled for this tenant.</div>;
  if (error && httpStatus !== 404) return loadError('stages', error);
  if (!data?.timeline) return <InitializeTimeline caseId={caseId} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {data.stages.map(s => {
        const meta = STAGE_META[s.status] ?? STAGE_META.PENDING;
        const actions = stageActions(s.status, (p) => permissions.can(p));
        return (
          <div key={s.id} className="surface" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{s.label || s.key}</div>
              <div style={{ fontSize: 11, color: meta.color }}>
                {meta.label}
                {s.slaState && SLA_COLOR[s.slaState] ? <span style={{ color: SLA_COLOR[s.slaState], marginLeft: 6 }}>● {readable(s.slaState)}</span> : null}
              </div>
            </div>
            {actions.map(a => (
              <button key={a.action} type="button" className="btn btn-ghost" disabled={actMut.isPending}
                onClick={() => actMut.mutate({ stageId: s.id, action: a.action })}>{a.label}</button>
            ))}
          </div>
        );
      })}
    </div>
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

function ComponentStatusButton({ sel, onDone, received, total }: { sel: SelectedPolicyComponent; onDone: () => void; received: number; total: number }) {
  const cfg = STATUS_BTN[sel.processStatus ?? 'NOT_STARTED'];
  const mut = useMutation({
    mutationFn: () => processService.componentAction(sel.selectionId, cfg.action),
    onSuccess: onDone,
    onError: onSaveError(onDone),
  });
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 'var(--space-2)' }}>
      <button type="button" className={`btn ${cfg.cls}`} style={{ height: 24, padding: '0 10px', fontSize: 12 }} disabled={mut.isPending} onClick={() => mut.mutate()}>
        {cfg.label}
      </button>
      {cfg.action === 'complete' && received < total && <span style={MICRO}>{notReceived(total - received)}</span>}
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
function ProcessCaseDetailPanel({ caseId, initialTab = 'overview', onClose }: { caseId: string; initialTab?: DetailTab; onClose: () => void }) {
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

  if (!caseId || (isError && !docCase)) return <Unavailable actionLabel="Back to cases" onAction={onClose} />;
  if (isLoading || !docCase) {
    return (
      <div style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200 }}>
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-gray-900" />
      </div>
    );
  }

  const sm = CASE_STATUS_META[docCase.status] ?? CASE_STATUS_META.ACTIVE;
  const companyName = docCase.lead.company || 'Company not set';
  const personName = `${docCase.lead.firstName} ${docCase.lead.lastName}`.trim();
  const contact = resolveDisplayContact(docCase.lead, []);
  const requirements = docCase.documents ?? [];
  const documentRows = caseDocumentRows(requirements, docCase.uploadedDocuments ?? []);
  const notes = docCase.caseNotes ?? [];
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
  const provenance = (d: DocCaseDocument) => d.componentSources?.length
    ? `↳ ${d.componentSources.map(s => `${s.componentName} (${assigneeBySel.get(s.policyComponentId) ?? 'Unassigned'})`).join(' · ')}`
    : '↳ Manually added';

  const TABS: DetailTab[] = [
    'overview', ...(engineOn ? ['components' as const] : []), 'timeline', 'stages', 'requirements', 'documents', 'notes', 'activities',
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
    : t === 'stages' ? 'Stages'
    : t === 'requirements' ? `Requirements (${requirements.length})`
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
        <div role="tablist" aria-label="Case sections" onKeyDown={onTabKeyDown} style={{ display: 'flex', borderBottom: '1px solid var(--border-medium)', overflowX: 'auto' }}>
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
      <div role="tabpanel" id={`process-panel-${tab}`} aria-labelledby={`process-tab-${tab}`} tabIndex={0} style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-6)' }}>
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
                renderExpanded={sel => {
                  const linked = requirements.filter(d => d.componentSources?.some(s => s.policyComponentId === sel.selectionId));
                  const received = linked.filter(d => d.processRequirementStatus === 'RECEIVED_BY_PROCESS').length;
                  return (
                    <div style={{ marginTop: 'var(--space-2)' }}>
                      {linked.map(d => <RequirementRow key={d.id} caseId={caseId} d={d} readOnly={frozen} micro={provenance(d)} />)}
                      {phase === 'window' && <ComponentStatusButton sel={sel} onDone={refreshCase} received={received} total={linked.length} />}
                    </div>
                  );
                }}
              />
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

        {tab === 'requirements' && (
          <div>
            <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Requirements</h3>
            {requirements.length === 0 ? (
              <div className="surface" style={{ textAlign: 'center', padding: 'var(--space-8) 0', borderRadius: 'var(--radius-md)', color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>No requirements</div>
            ) : requirements.map(d => (
              <RequirementRow key={d.id} caseId={caseId} d={d} readOnly={frozen} micro={engineOn ? provenance(d) : undefined} />
            ))}
          </div>
        )}

        {tab === 'documents' && (
          <CaseDocumentsList caseId={caseId} rows={documentRows} pendingCount={buildPendingNames(requirements).length} fileCount={docCase.uploadedDocuments?.length ?? 0} />
        )}

        {tab === 'notes' && (
          <div>
            <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-3)' }}>Notes</h3>
            {notes.length === 0 ? (
              <div className="surface" style={{ textAlign: 'center', padding: 'var(--space-8) 0', borderRadius: 'var(--radius-md)', color: 'var(--text-tertiary)', fontSize: 'var(--text-xs)' }}>No notes</div>
            ) : notes.map(n => (
              <div key={n.id} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 10, fontWeight: 600, color: n.noteType === 'CUSTOMER' ? '#111827' : '#475569' }}>
                    {n.noteType === 'CUSTOMER' ? 'Client-visible' : 'Internal'}
                  </span>
                  <span style={{ fontSize: 10, color: 'var(--text-tertiary)' }}>{relativeTime(n.createdAt)}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5, padding: '8px 12px', background: 'var(--bg-subtle)', borderRadius: 8 }}>{n.content}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'stages' && <StagesTab caseId={caseId} />}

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

function ComponentPanel({ selectionId, viewAll, engineOff, onClose, onOpenCase }: {
  selectionId: string; viewAll: boolean; engineOff: boolean; onClose: () => void; onOpenCase: (caseId: string) => void;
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
  const subtitle = [d.policyName, d.case.company, d.case.caseNumber].filter(Boolean).join(' · ');

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
      <div style={{ padding: 'var(--space-6)', flexShrink: 0 }}>
        <div className="sm-wrap" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
          <h2 title={d.componentName} className="type-h1 sm-line sm-text" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{d.componentName}</h2>
          <ComponentStatusChip status={d.processStatus} />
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', marginTop: 'var(--space-4)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {total === 0 ? <span style={MICRO}>No requirements</span> : (
              <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total}
                label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />
            )}
          </div>
          {total > 0 && <span style={MICRO}>requirements received</span>}
          {canAct && (
            <button type="button" className={`btn ${cfg.cls}`} disabled={mut.isPending} onClick={() => mut.mutate()}>{cfg.label}</button>
          )}
        </div>
        {canAct && cfg.action === 'complete' && received < total && (
          <div style={{ ...MICRO, marginTop: 'var(--space-2)', textAlign: 'right' }}>{notReceived(total - received)}</div>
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
      </div>
    </div>
  );
}

// top: -32 cancels <main>'s 32px top padding so the header pins flush under the TopBar, as on /documentation.
const LIST_HEADER: React.CSSProperties = {
  gap: 12, padding: '6px 12px', position: 'sticky', top: -32, zIndex: 2,
  background: 'var(--bg-app)', borderBottom: '1px solid var(--border-medium)',
};

const COMP_GRID = 'minmax(180px,1.6fr) minmax(160px,1.4fr) 110px 150px 48px 16px';
const COMP_ORDER: Record<ComponentProcessStatus, number> = { NOT_STARTED: 0, IN_PROGRESS: 1, COMPLETED: 2 };
type CompFilter = '' | ComponentProcessStatus | 'BLOCKED';
const COMP_PILLS: { key: CompFilter; label: string; color: string; bg: string }[] = [
  { key: '',            label: 'All',         color: 'var(--text-primary)', bg: 'var(--bg-muted)' },
  { key: 'NOT_STARTED', label: 'Not started', color: '#475569', bg: 'rgba(71,85,105,0.1)' },
  { key: 'IN_PROGRESS', label: 'In progress', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  { key: 'COMPLETED',   label: 'Completed',   color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  { key: 'BLOCKED',     label: 'Blocked',     color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
];
const isBlocked = (r: MyComponentRow) => r.requirementStatuses.includes('BLOCKED');

// caseId (from a ?caseId= link) only narrows rows the server already scoped to this user.
function MyComponentsView({ caseId, onClearCase, onOpen }: { caseId: string | null; onClearCase: () => void; onOpen: (selectionId: string) => void }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  // ?status= comes from the Overview cards.
  const [filter, setFilter] = useState<CompFilter>(() => COMP_PILLS.find(p => p.key === params.get('status'))?.key ?? '');
  const [search, setSearch] = useState('');
  const { data, isLoading, isFetching, isError, error } = useQuery({
    queryKey: processKeys.myComponents(),
    queryFn: () => processService.listMyComponents(),
    staleTime: 15_000,
  });
  // The link usually announces a new assignment, which a cached list wouldn't have yet.
  useEffect(() => { if (caseId) void qc.invalidateQueries({ queryKey: processKeys.myComponents() }); }, [caseId, qc]);
  const all = useMemo(() => (data ?? []).filter(r => caseId === null || r.case.id === caseId).sort((a, b) =>
    (a.case.frozen ? 3 : 0) + COMP_ORDER[a.processStatus] - ((b.case.frozen ? 3 : 0) + COMP_ORDER[b.processStatus])), [data, caseId]);

  const count = (k: CompFilter) => k === '' ? all.length : k === 'BLOCKED' ? all.filter(isBlocked).length : all.filter(r => r.processStatus === k).length;
  const q = search.trim().toLowerCase();
  const rows = all.filter(r =>
    (filter === '' || (filter === 'BLOCKED' ? isBlocked(r) : r.processStatus === filter)) &&
    (!q || [r.case.company, r.case.caseNumber, r.policyName, r.componentName].some(v => v?.toLowerCase().includes(q))));

  if (isLoading) return <LoadingRows rows={5} />;
  if (isError) return <p role="alert" style={{ fontSize: 13, color: 'var(--color-danger)', padding: '20px 12px' }}>Could not load your components: {extractApiError(error).message}</p>;
  if (all.length === 0) {
    if (caseId === null) return <EmptyState title="Nothing assigned to you yet" />;
    if (isFetching && UUID_RE.test(caseId)) return <LoadingRows rows={5} />;
    return <Unavailable actionLabel="Show all my components" onAction={onClearCase} />;
  }
  const caseLabel = all[0].case.caseNumber ?? all[0].case.company ?? 'one case';

  return (
    <>
      {caseId !== null && (
        <button type="button" className="btn btn-secondary" onClick={onClearCase} aria-label={`Show all cases (now: ${caseLabel})`}
          style={{ height: 24, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 'var(--space-4)' }}>
          Case {caseLabel} <X size={12} aria-hidden="true" />
        </button>
      )}
      <div style={TILES}>
        <Tile label="Not started" value={count('NOT_STARTED')} />
        <Tile label="In progress" value={count('IN_PROGRESS')} />
        <Tile label="Completed" value={count('COMPLETED')} />
        <Tile label="Blocked" value={count('BLOCKED')} />
      </div>
      <div style={{ display: 'flex', gap: 6, padding: 6, marginBottom: 'var(--space-4)', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {COMP_PILLS.map(p => {
          const active = filter === p.key;
          const n = count(p.key);
          return (
            <button key={p.key} type="button" aria-pressed={active} onClick={() => setFilter(active ? '' : p.key)}
              className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: p.color, background: p.bg, borderColor: p.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: p.color, opacity: 1 } : undefined} />
              {p.label}
              {n > 0 && <span className="stage-pill-count">{n}</span>}
            </button>
          );
        })}
      </div>
      <div style={{ marginBottom: 'var(--space-3)', position: 'relative', width: 190 }}>
        <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)', pointerEvents: 'none' }} />
        <input className="input" style={{ width: '100%', paddingLeft: 30, height: 28, fontSize: 13 }}
          placeholder="Search components…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search components" />
      </div>
      <div className="sm-hide" style={{ display: 'grid', gridTemplateColumns: COMP_GRID, ...LIST_HEADER }}>
        {['Case', 'Policy · Component', 'Status', 'Received', '', ''].map((h, i) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)' }}>{h}</div>
        ))}
      </div>
      {rows.map(r => {
        const { received, total, blocked } = fractionFromStatuses(r.requirementStatuses);
        const ellipsis = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } as const;
        return (
          <div key={r.selectionId} className="dense-row sm-wrap" role="button" tabIndex={0}
            onClick={() => onOpen(r.selectionId)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(r.selectionId); } }}
            style={{ display: 'grid', gridTemplateColumns: COMP_GRID, alignItems: 'center', gap: 12, cursor: 'pointer', padding: '8px 12px', borderBottom: '1px solid var(--border-light)' }}>
            <div className="sm-name" style={{ minWidth: 0 }}>
              <div title={r.case.company ?? undefined} style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', ...ellipsis }}>{r.case.company || 'Company not set'}</div>
              {r.case.caseNumber && <div style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--text-tertiary)', ...ellipsis }}>{r.case.caseNumber}</div>}
            </div>
            <div className="sm-name" style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', ...ellipsis }}>{r.policyName}</div>
              <div style={{ fontSize: 13, color: 'var(--text-primary)', ...ellipsis }}>{r.componentName}</div>
            </div>
            <div><ComponentStatusChip status={r.processStatus} /></div>
            <div>
              {total === 0 ? <span style={MICRO}>No requirements</span>
                : <ProgressBar pct={Math.round((received / total) * 100)} ready={received === total}
                    label={`${received}/${total}`} ariaValueText={`${received} of ${total} requirements received`} />}
              {r.case.frozen && <div style={MICRO}>Case complete</div>}
            </div>
            <span aria-label={blocked > 0 ? `${blocked} blocked` : undefined} style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-danger)' }}>
              {blocked > 0 ? `⚠ ${blocked}` : null}
            </span>
            <ChevronRight size={14} style={{ color: 'var(--text-tertiary)' }} />
          </div>
        );
      })}
    </>
  );
}

const TILES: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 'var(--space-4)', marginBottom: 'var(--space-6)' };

// ─── KPI tile ─────────────────────────────────────────────────────────────────
const Tile: React.FC<{ label: string; value: number | string }> = ({ label, value }) => (
  <div data-testid={`kpi-${label.toLowerCase()}`}><KpiCard title={label} value={value} /></div>
);

// ─── Dense case row ───────────────────────────────────────────────────────────
const CASE_GRID = 'minmax(200px,1.8fr) minmax(130px,1fr) minmax(120px,1fr) 160px';

function CaseRow({ docCase, onOpen, actions }: { docCase: DocCase; onOpen: () => void; actions: React.ReactNode }) {
  return (
    <div className="dense-row sm-wrap" onClick={onOpen}
      style={{
        display: 'grid', gridTemplateColumns: CASE_GRID, alignItems: 'center', gap: 12,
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

// ─── Page ─────────────────────────────────────────────────────────────────────
export const ProcessQueuePage: React.FC = () => {
  const { permissions } = useAuth();
  const qc = useQueryClient();
  const [returning, setReturning] = useState<DocCase | null>(null);
  const viewAll = permissions.can('process:case:view-all');
  const [chosenView, setView] = useState<'cases' | 'components' | 'activities'>('cases');
  useDueLink(() => setView('activities'));
  const view = viewAll ? chosenView : 'components';
  const viewTabs = useRef<Array<HTMLButtonElement | null>>([]);
  const VIEWS = ['cases', 'components', 'activities'] as const;
  const VIEW_LABEL = { cases: 'Cases', components: 'My components', activities: 'Activities' };
  const onViewKeyDown = (e: React.KeyboardEvent) => {
    const i = VIEWS.indexOf(view as typeof VIEWS[number]);
    const ni = e.key === 'ArrowRight' ? (i + 1) % VIEWS.length : e.key === 'ArrowLeft' ? (i - 1 + VIEWS.length) % VIEWS.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? VIEWS.length - 1 : -1;
    if (ni < 0) return;
    e.preventDefault();
    setView(VIEWS[ni]);
    viewTabs.current[ni]?.focus();
  };
  const engineQ = useCaseEngineSettings();
  const engineOff = !engineQ.isLoading && !engineQ.data?.caseOperationsEngineEnabled;
  const [params, setParams] = useSearchParams();
  const componentId = params.get('component');
  const dropParam = (key: string) => setParams(prev => { const n = new URLSearchParams(prev); n.delete(key); return n; }, { replace: true });
  const closeComponent = () => dropParam('component');
  const openComponent = (id: string) => setParams(prev => { const n = new URLSearchParams(prev); n.set('component', id); return n; });
  // ?status= comes from the Overview cards; an unknown value means no filter.
  const [statusBucket, setStatusBucket] = useState(() => PILL_DEFS.find(p => p.key === params.get('status'))?.key ?? '');
  const [rawSearch, setRawSearch] = useState('');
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

  // 400ms debounce — matches Documentation / Leads pages.
  useEffect(() => {
    const t = setTimeout(() => setSearch(rawSearch), 400);
    return () => clearTimeout(t);
  }, [rawSearch]);

  const { data: queue, isLoading, isError, error } = useQuery({
    queryKey: processKeys.cases({ status: statusBucket || undefined, search: search || undefined }),
    queryFn: () => processService.listCases({ status: statusBucket || undefined, search: search || undefined, pageSize: 50 }),
    staleTime: 15_000,
    enabled: viewAll,
  });
  const cases = queue?.cases ?? [];

  // KPI tiles + pill badges from the dedicated dashboard endpoint (single source).
  const { data: dash, isError: dashError } = useQuery({
    queryKey: processKeys.dashboard(),
    queryFn: () => processService.getDashboard(),
    staleTime: 30_000,
    enabled: viewAll,
  });
  const counts = dash;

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

  const completeMut = useMutation({
    mutationFn: (id: string) => processService.complete(id),
    onSuccess: () => { toast.success('Case marked complete'); invalidate(); },
    onError: (err) => { toast.error(extractApiError(err).message); invalidate(); },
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
    <div>
      <div style={{ marginBottom: 'var(--space-5)' }}>
        <h1 className="type-title" style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em' }}>
          {view === 'activities' ? 'Activities' : 'Process'}
        </h1>
        {view === 'cases' && counts && (
          <p className="type-body" style={{ fontSize: 13, color: 'var(--text-tertiary)', marginTop: 3 }}>
            {counts.incoming + counts.processing + counts.completed + counts.returned} total · {counts.incoming} incoming
          </p>
        )}
      </div>

      {viewAll ? (
        <div role="tablist" aria-label="Process view" onKeyDown={onViewKeyDown} style={{ display: 'flex', gap: 4, marginBottom: 'var(--space-3)' }}>
          {VIEWS.map((v, i) => (
            <button key={v} ref={el => { viewTabs.current[i] = el; }} type="button" role="tab" aria-selected={view === v}
              tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}
              style={{
                height: 28, padding: '0 14px', fontSize: 13, fontWeight: view === v ? 600 : 450,
                background: view === v ? 'var(--bg-muted)' : 'transparent',
                color: view === v ? 'var(--text-primary)' : 'var(--text-tertiary)',
                border: '1px solid var(--border-medium)', borderRadius: 6, cursor: 'pointer',
              }}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      ) : (
        <h2 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 'var(--space-4)' }}>My components</h2>
      )}

      {view === 'activities' ? <ProcessActivitiesPanel onOpenCase={setSelectedCaseId} />
      : view === 'components' ? (
        engineOff
          ? <EmptyState title="Component work isn't enabled for this organization" />
          : <MyComponentsView caseId={viewAll ? null : linkedCaseId} onClearCase={() => dropParam('caseId')} onOpen={openComponent} />
      ) : (
      <>
      {/* KPI tiles */}
      <div style={TILES}>
        <Tile label="Incoming"   value={dashError ? '—' : counts?.incoming ?? 0} />
        <Tile label="Processing" value={dashError ? '—' : counts?.processing ?? 0} />
        <Tile label="Completed"  value={dashError ? '—' : counts?.completed ?? 0} />
        <Tile label="Returned"   value={dashError ? '—' : counts?.returned ?? 0} />
        <Tile label="Overdue"    value={dashError ? '—' : counts?.overdue ?? 0} />
      </div>

      {/* Operational metrics — last 30 days (Phase 2b) */}
      {report && (
        <>
          <h2 style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', marginBottom: 'var(--space-2)' }}>Last 30 days</h2>
          <div style={TILES}>
            <Tile label="Median time in process" value={report.timeInProcess.sampleCount ? `${report.timeInProcess.medianDays}d` : '—'} />
            <Tile label="Completed"        value={report.completedInWindow} />
            <Tile label="Blocked requirements"   value={report.blockedRequirements} />
            <Tile label="Blocked cases"          value={report.blockedCases} />
          </div>
        </>
      )}

      {/* Filter pills */}
      <div style={{ display: 'flex', gap: 6, padding: 6, marginBottom: 'var(--space-4)', overflowX: 'auto', scrollbarWidth: 'none' }}>
        {PILL_DEFS.map(pill => {
          const active = statusBucket === pill.key;
          const count = pill.countKey ? counts?.[pill.countKey] ?? 0 : undefined;
          return (
            <button key={pill.key} type="button" aria-pressed={active}
              onClick={() => setStatusBucket(active ? '' : pill.key)}
              className={`stage-pill${active ? ' stage-pill--active' : ''}`}
              style={active ? { color: pill.color, background: pill.bg, borderColor: pill.color } : undefined}>
              <span className="stage-pill-dot" style={active ? { background: pill.color, opacity: 1 } : undefined} />
              {pill.label}
              {count !== undefined && count > 0 && <span className="stage-pill-count">{count}</span>}
            </button>
          );
        })}
      </div>

      {/* Search */}
      <div style={{ marginBottom: 'var(--space-3)', position: 'relative', width: 190 }}>
        <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)', pointerEvents: 'none' }} />
        <input className="input" style={{ width: '100%', paddingLeft: 30, height: 28, fontSize: 13 }}
          placeholder="Search cases…" value={rawSearch} onChange={e => setRawSearch(e.target.value)} aria-label="Search process cases" />
      </div>

      {/* List header */}
      <div className="sm-hide" style={{ display: 'grid', gridTemplateColumns: CASE_GRID, ...LIST_HEADER }}>
        {['Lead', 'Status', 'Assigned', ''].map((h, i) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.02em', color: 'var(--text-tertiary)', textAlign: i === 3 ? 'right' : 'left' }}>{h}</div>
        ))}
      </div>

      {isLoading ? (
        <div style={{ padding: '40px 0', textAlign: 'center' }}>
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-200 border-t-gray-900 mx-auto" />
        </div>
      ) : isError ? (
        <p role="alert" style={{ fontSize: 13, color: '#dc2626', padding: '20px 12px' }}>
          Could not load the Process queue: {extractApiError(error).message}
        </p>
      ) : cases.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-tertiary)' }}>
          <FileText size={40} style={{ margin: '0 auto 12px', opacity: 0.3 }} />
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No cases</div>
          <div style={{ fontSize: 13 }}>{rawSearch ? 'No cases match your search' : 'Cases handed over by Documentation appear here'}</div>
        </div>
      ) : (
        cases.map(c => (
          <CaseRow key={c.id} docCase={c} onOpen={() => setSelectedCaseId(c.id)} actions={rowActions(c)} />
        ))
      )}
      </>
      )}

      {/* Component panel (row click or ?component= deep link) */}
      <ContextPanel isOpen={!!componentId} onClose={closeComponent} width={1040} hideCloseButton ariaLabel="Component">
        {componentId && (
          <ComponentPanel selectionId={componentId} viewAll={viewAll} engineOff={engineOff} onClose={closeComponent}
            onOpenCase={id => { closeComponent(); setSelectedCaseId(id); }} />
        )}
      </ContextPanel>

      {/* Detail panel */}
      <ContextPanel isOpen={!!openCase} onClose={() => setSelectedCaseId(null)} width={1040} hideCloseButton ariaLabel="Process case">
        {openCase && <ProcessCaseDetailPanel key={openCase.link} caseId={openCase.id} initialTab={openCase.tab} onClose={() => setSelectedCaseId(null)} />}
      </ContextPanel>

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
