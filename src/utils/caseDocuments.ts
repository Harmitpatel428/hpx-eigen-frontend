import type { CaseDocument, DocCaseDocument } from '../types';

export interface CaseDocumentRow {
  id: string;
  name: string;
  status: string;
  /** Newest linked file, the one to open; null = nothing uploaded. */
  fileId: string | null;
  /** When it was uploaded. Never the requirement's own receivedAt, which is only set on one status. */
  uploadedAt: string | null;
  kind: 'requirement' | 'file';
  isMandatory?: boolean;
}

/** Required documents (each once), then uploaded files that belong to none of them. */
export function caseDocumentRows(requirements: DocCaseDocument[], files: CaseDocument[]): CaseDocumentRow[] {
  const newest = new Map<string, CaseDocument>();
  for (const f of files) {
    if (f.requirementId && f.createdAt > (newest.get(f.requirementId)?.createdAt ?? '')) newest.set(f.requirementId, f);
  }
  const ids = new Set(requirements.map(d => d.id));
  return [
    ...requirements.map(d => ({ id: d.id, name: d.name, status: d.status, fileId: newest.get(d.id)?.id ?? null, uploadedAt: newest.get(d.id)?.createdAt ?? null, kind: 'requirement' as const, isMandatory: d.isMandatory })),
    ...files.filter(f => !f.requirementId || !ids.has(f.requirementId))
      .map(f => ({ id: f.id, name: f.name, status: f.status, fileId: f.id, uploadedAt: f.createdAt, kind: 'file' as const })),
  ];
}
