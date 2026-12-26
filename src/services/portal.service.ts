import type { PortalCaseView } from '../types';

/** What staff see of a client's file. The client's own page is src/portal. */
export async function getPortalPreview(caseId: string): Promise<PortalCaseView> {
  const { api } = await import('./api');
  const res = await api.get(`/api/v1/portal/preview/${encodeURIComponent(caseId)}`);
  return mapCaseView((res.data as any).data);
}

/**
 * The backend case-view projection keys the case by `caseNumber` and omits
 * `clientVisible` (it already returns only client-visible documents). Map it
 * onto the FE PortalCaseView the screens read: `caseId`, and clientVisible:true
 * so the view's redundant visibility filter keeps every returned doc.
 */
function mapCaseView(raw: any): PortalCaseView {
  // Backend keys the case by `caseNumber`; the FE reads `caseId`. Documents already arrive scoped to
  // client-visible with the 3-category `status`, so they pass through unchanged.
  return { ...raw, caseId: raw.caseId ?? raw.caseNumber, documents: raw.documents ?? [] };
}
