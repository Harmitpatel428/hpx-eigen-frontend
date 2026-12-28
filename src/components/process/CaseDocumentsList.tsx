import { useDeferredValue, useState } from 'react';
import { Busy } from '../../loading/Busy';
import { Download, Eye, FileText } from 'lucide-react';
import { DownloadAllButton } from '../documentation/DownloadAllButton';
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
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px',
      borderRadius: 'var(--radius-full)', fontSize: 11, fontWeight: 600, background: m.bg, color: m.color, flexShrink: 0,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'currentColor', flexShrink: 0 }} />
      {m.label}
    </span>
  );
}

const ACTIONS: React.CSSProperties = { width: 184, marginLeft: 'auto', flexShrink: 0, display: 'flex', justifyContent: 'flex-end', gap: 4 };
const ACTION: React.CSSProperties = { height: 24, paddingInline: 8, fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 };

/** View and Download for one stored file. Without a file it only holds the column's place. */
export function FileActions({ fileId, name }: { fileId: string | null; name: string }) {
  const [saving, setSaving] = useState(false);
  if (!fileId) return <span className="sm-hide" style={ACTIONS} />;
  const save = async () => {
    setSaving(true);
    try { await saveDocument('process-file', fileId); }
    catch (e) { toast.error((e as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <div style={ACTIONS}>
      <button type="button" className="btn btn-ghost" style={ACTION} aria-label={`View ${name}`}
        // e.detail 2 = the second click of a double click
        onClick={e => e.detail < 2 && window.open(
          `/documents/process-file/${encodeURIComponent(fileId)}/preview`, '_blank', 'noopener')}>
        <Eye size={12} /> View
      </button>
      <button type="button" className="btn btn-ghost" style={ACTION} aria-label={`Download ${name}`} disabled={saving} onClick={save}>
        <Busy on={saving} say="Downloading"><Download size={12} /> Download</Busy>
      </button>
    </div>
  );
}

/** A long list paints its first screens at once and fills in the rest right after. */
const FIRST_PAINT = 40;

// The two row looks of the Documentation case workspace: a bordered requirement, a filled file.
const LOOK: Record<CaseDocumentRow['kind'], { row: React.CSSProperties; name: React.CSSProperties; height: number }> = {
  requirement: { height: 46, name: { fontSize: 13, fontWeight: 500 }, row: { gap: 10, padding: '10px 14px', border: '1px solid var(--border-medium)', borderRadius: 'var(--radius-md)', marginBottom: 8 } },
  file:        { height: 36, name: { fontSize: 12 }, row: { gap: 8, padding: '6px 8px', background: 'var(--bg-subtle)', borderRadius: 8, marginBottom: 4 } },
};

function Rows({ rows: all }: { rows: CaseDocumentRow[] }) {
  const rows = useDeferredValue(all, all.slice(0, FIRST_PAINT));
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map(r => {
        const look = LOOK[r.kind];
        return (
          <li key={r.id} className="sm-wrap" style={{ display: 'flex', alignItems: 'center', contentVisibility: 'auto', containIntrinsicSize: `auto ${look.height}px`, ...look.row }}>
            {r.kind === 'requirement'
              ? <span role="img" aria-label={r.isMandatory ? 'Mandatory' : 'Optional'} title={r.isMandatory ? 'Mandatory' : 'Optional'}
                  style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: r.isMandatory ? '#dc2626' : '#9ca3af' }} />
              : <FileText size={13} aria-hidden="true" style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />}
            <span title={r.name} className="sm-name sm-text" style={{ flex: 1, minWidth: 0, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...look.name }}>{r.name}</span>
            <DocStatusChip status={r.status} />
            <span style={{ width: 124, flexShrink: 0, textAlign: 'right', fontSize: 11, color: r.uploadedAt ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
              {r.uploadedAt ? `Uploaded ${formatDateDMY(r.uploadedAt)}` : 'Not uploaded'}
            </span>
            <FileActions fileId={r.fileId} name={r.name} />
          </li>
        );
      })}
    </ul>
  );
}

// Documentation owns these documents: Process can open and save them, never change them.
export function CaseDocumentsList({ caseId, rows, pendingCount, fileCount }: {
  caseId: string; rows: CaseDocumentRow[]; pendingCount: number;
  /** Stored files, older ones of the same requirement included: what Download All will save. */
  fileCount: number;
}) {
  const files = rows.filter(r => r.kind === 'file');
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <h3 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Documents</h3>
        {rows.length > 0 && (
          <span style={{
            fontSize: 12, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
            color: pendingCount > 0 ? '#d97706' : '#059669',
            background: pendingCount > 0 ? 'rgba(245,158,11,0.1)' : 'rgba(5,150,105,0.1)',
          }}>
            {pendingCount > 0 ? `${pendingCount} Pending` : 'All documents received'}
          </span>
        )}
        <div style={{ marginLeft: 'auto' }}>
          <DownloadAllButton department="process" caseId={caseId} docCount={fileCount} />
        </div>
      </div>
      {rows.length === 0 && <EmptyState title="No documents yet">Documentation has not added any documents to this case.</EmptyState>}
      <Rows rows={rows.filter(r => r.kind === 'requirement')} />
      {files.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h4 style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-tertiary)', marginBottom: 8 }}>General documents</h4>
          <Rows rows={files} />
        </div>
      )}
    </>
  );
}
