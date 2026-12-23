import { useState } from 'react';
import { Download, Eye, FileText } from 'lucide-react';
import { EmptyState } from '../EmptyState';
import { toast } from '../notifications/notify';
import { saveDocument } from '../../hooks/useDocumentBlob';
import { formatDateDMY } from '../../utils/crm';
import type { CaseDocumentRow } from '../../utils/caseDocuments';

const DOC_STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  REQUESTED:          { label: 'Requested',          color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  PENDING_COLLECTION: { label: 'Collection Pending', color: '#d97706', bg: 'rgba(245,158,11,0.1)' },
  RECEIVED:           { label: 'Received',           color: '#2563eb', bg: 'rgba(37,99,235,0.1)' },
  UNDER_VERIFICATION: { label: 'Under Verification', color: '#475569', bg: 'rgba(71,85,105,0.1)' },
  APPROVED:           { label: 'Approved',           color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  MANAGER_APPROVED:   { label: 'Manager Approved',   color: '#059669', bg: 'rgba(5,150,105,0.1)' },
  REJECTED:           { label: 'Rejected',           color: '#dc2626', bg: 'rgba(220,38,38,0.1)' },
  RE_REQUESTED:       { label: 'Re-Requested',       color: '#ea580c', bg: 'rgba(234,88,12,0.1)' },
  EXPIRED:            { label: 'Expired',            color: '#9ca3af', bg: 'rgba(156,163,175,0.1)' },
  NOT_APPLICABLE:     { label: 'N/A',                color: '#9ca3af', bg: 'rgba(156,163,175,0.1)' },
  WAIVED:             { label: 'Waived',             color: '#0891b2', bg: 'rgba(8,145,178,0.1)' },
};

export function DocStatusChip({ status }: { status: string }) {
  const m = DOC_STATUS_META[status] ?? { label: status, color: '#6b7280', bg: 'rgba(107,114,128,0.1)' };
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 7px',
      borderRadius: 'var(--radius-full)', fontSize: 10, fontWeight: 600, background: m.bg, color: m.color, flexShrink: 0,
    }}>
      {m.label}
    </span>
  );
}

const ACTIONS: React.CSSProperties = { width: 184, flexShrink: 0, display: 'flex', justifyContent: 'flex-end', gap: 4 };
const ACTION: React.CSSProperties = { height: 24, paddingInline: 8, fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 };

function FileActions({ fileId, name }: { fileId: string; name: string }) {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await saveDocument('process-file', fileId); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <div style={ACTIONS}>
      <button type="button" className="btn btn-ghost" style={ACTION} aria-label={`View ${name}`}
        onClick={() => window.open(`/documents/process-file/${encodeURIComponent(fileId)}/preview`, '_blank', 'noopener')}>
        <Eye size={12} /> View
      </button>
      <button type="button" className="btn btn-ghost" style={ACTION} aria-label={`Download ${name}`} disabled={saving} onClick={save}>
        <Download size={12} /> {saving ? 'Downloading…' : 'Download'}
      </button>
    </div>
  );
}

function Rows({ rows }: { rows: CaseDocumentRow[] }) {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map(r => (
        <li key={r.id} className="sm-wrap" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', padding: 'var(--space-2) var(--space-3)', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-md)', marginBottom: 'var(--space-1)' }}>
          <FileText size={13} aria-hidden="true" style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
          <span title={r.name} className="sm-name sm-text" style={{ flex: 1, minWidth: 0, fontSize: 13, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
          <DocStatusChip status={r.status} />
          <span style={{ width: 124, flexShrink: 0, textAlign: 'right', fontSize: 12, color: r.uploadedAt ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
            {r.uploadedAt ? `Uploaded ${formatDateDMY(r.uploadedAt)}` : 'Not uploaded'}
          </span>
          {r.fileId ? <FileActions fileId={r.fileId} name={r.name} /> : <span className="sm-hide" style={ACTIONS} />}
        </li>
      ))}
    </ul>
  );
}

// Documentation owns these documents: Process can open and save them, never change them.
export function CaseDocumentsList({ rows }: { rows: CaseDocumentRow[] }) {
  if (rows.length === 0) return <EmptyState title="No documents" />;
  const files = rows.filter(r => r.kind === 'file');
  return (
    <>
      <Rows rows={rows.filter(r => r.kind === 'requirement')} />
      {files.length > 0 && (
        <>
          <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-tertiary)', margin: 'var(--space-4) 0 var(--space-2)' }}>Other files</h4>
          <Rows rows={files} />
        </>
      )}
    </>
  );
}
