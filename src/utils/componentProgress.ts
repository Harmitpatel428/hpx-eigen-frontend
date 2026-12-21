import type { DocCaseDocument } from '../types';

// Received fraction: x = RECEIVED_BY_PROCESS, y = linked requirements. Linkage is only via
// componentSources[].policyComponentId; a doc with no sources is manual.
export function fractionFromStatuses(statuses: (string | null)[]) {
  return {
    received: statuses.filter((s) => s === 'RECEIVED_BY_PROCESS').length,
    total: statuses.length,
    blocked: statuses.filter((s) => s === 'BLOCKED').length,
  };
}

export function componentFraction(documents: DocCaseDocument[], selectionId: string) {
  return fractionFromStatuses(
    documents
      .filter((d) => d.componentSources?.some((s) => s.policyComponentId === selectionId))
      .map((d) => d.processRequirementStatus ?? null),
  );
}

// Each requirement counts once, however many components share it; manual ones are tallied apart.
export function caseRollup(documents: DocCaseDocument[]) {
  const linked = documents.filter((d) => d.componentSources?.length);
  const manual = { RECEIVED_BY_PROCESS: 0, PENDING_EXTERNAL: 0, BLOCKED: 0, NONE: 0 };
  for (const d of documents) {
    if (!d.componentSources?.length) manual[d.processRequirementStatus ?? 'NONE']++;
  }
  const { received, total } = fractionFromStatuses(linked.map((d) => d.processRequirementStatus ?? null));
  return { received, total, manual };
}
