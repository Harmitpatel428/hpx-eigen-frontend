import { toast } from '../notifications/notify';
import { extractApiError } from '../../utils/extractApiError';
import type { Bucket } from '../../services/component-board.service';
import type { DocCase } from '../../types';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CASE_STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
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

export const assignedName = (c: DocCase) =>
  [c.assignedUser?.firstName, c.assignedUser?.lastName].filter(Boolean).join(' ') || c.assignedUser?.emailHandle || '—';

/** Toast a failed save. If the server refused it, our copy is stale (reassigned, completed, frozen): reload it. */
export const onSaveError = (refresh: () => void) => (e: unknown) => {
  const { message, status } = extractApiError(e);
  toast.error(message);
  if (status && status < 500) refresh();
};

/** The pills over cases; the keys match the counts of the dashboard. */
export const BUCKETS: { key?: Bucket; label: string; color: string; bg: string }[] = [
  { label: 'All', color: 'var(--text-primary)', bg: 'var(--bg-muted)' },
  { key: 'incoming', label: 'Incoming', color: '#d97706', bg: 'rgba(245,158,11,0.1)' },
  { key: 'processing', label: 'Processing', color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  { key: 'completed', label: 'Completed', color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  { key: 'returned', label: 'Returned', color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
  { key: 'overdue', label: 'Overdue', color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
];

/** What this person may do with a whole case, and how. */
export interface CaseActions { accept: boolean; return: boolean; complete: boolean; busy: boolean; onAccept: (caseId: string) => void; onReturn: (c: DocCase) => void; onComplete: (caseId: string, done?: () => void) => void }
