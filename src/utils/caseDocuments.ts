import type { CaseDocument, DocCaseDocument } from '../types';

export interface CaseDocumentRow {
  id: string;
  name: string;
  status: string;
  /** Newest linked file; null = nothing uploaded. Never the requirement's own receivedAt, which is only set on one status. */
  uploadedAt: string | null;
  kind: 'requirement' | 'file';
}

/** Required documents (each once), then uploaded files that belong to none of them. */
export function caseDocumentRows(requirements: DocCaseDocument[], files: CaseDocument[]): CaseDocumentRow[] {
  const newest = new Map<string, string>();
  for (const f of files) {
    if (f.requirementId && f.createdAt > (newest.get(f.requirementId) ?? '')) newest.set(f.requirementId, f.createdAt);
  }
  const ids = new Set(requirements.map(d => d.id));
  return [
    ...requirements.map(d => ({ id: d.id, name: d.name, status: d.status, uploadedAt: newest.get(d.id) ?? null, kind: 'requirement' as const })),
    ...files.filter(f => !f.requirementId || !ids.has(f.requirementId))
      .map(f => ({ id: f.id, name: f.name, status: f.status, uploadedAt: f.createdAt, kind: 'file' as const })),
  ];
}
