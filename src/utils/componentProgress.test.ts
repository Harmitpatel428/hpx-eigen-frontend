import { describe, it, expect } from 'vitest';
import { componentFraction, caseRollup } from './componentProgress';
import type { DocCaseDocument } from '../types';

const doc = (status: string | null, sel: string[]) =>
  ({
    processRequirementStatus: status,
    componentSources: sel.map((policyComponentId) => ({ policyComponentId })),
  }) as unknown as DocCaseDocument;

const docs = [
  doc('RECEIVED_BY_PROCESS', ['selA', 'selB']),
  doc('BLOCKED', ['selA']),
  doc(null, []),
];

describe('componentProgress', () => {
  it('shared requirement counts in both components', () => {
    expect(componentFraction(docs, 'selA')).toEqual({ received: 1, total: 2, blocked: 1 });
    expect(componentFraction(docs, 'selB')).toEqual({ received: 1, total: 1, blocked: 0 });
  });

  it('caseRollup counts a shared requirement once and excludes manual', () => {
    expect(caseRollup(docs)).toEqual({
      received: 1,
      total: 2,
      manual: { RECEIVED_BY_PROCESS: 0, PENDING_EXTERNAL: 0, BLOCKED: 0, NONE: 1 },
    });
  });

  it('deleted sources are ignored: a doc with componentSources [] is manual', () => {
    const r = caseRollup([doc('BLOCKED', [])]);
    expect(r.total).toBe(0);
    expect(r.manual.BLOCKED).toBe(1);
  });
});
