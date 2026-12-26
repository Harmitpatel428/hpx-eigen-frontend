// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { api } from './api';
import { getPortalPreview } from './portal.service';

vi.mock('./api', () => ({ api: { get: vi.fn() } }));

describe('getPortalPreview', () => {
  it('asks as staff, by Case ID, and hands the file on with caseNumber as caseId', async () => {
    const file = {
      caseNumber: 'HPX-7K3M-92QD', clientName: 'Arun Sharma', company: null, status: 'ACTIVE',
      mandateStatus: 'PENDING', portalActive: true, portalActivatedAt: '2026-01-01T00:00:00Z', progressStages: [], notes: [],
      documents: [{ id: 'd1', name: 'KYC Form', status: 'AWAITING_REVIEW', receivedAt: null }],
    };
    vi.mocked(api.get).mockResolvedValue({ data: { success: true, data: file } } as never);
    expect(await getPortalPreview('HPX-7K3M-92QD')).toEqual({ ...file, caseId: 'HPX-7K3M-92QD' });
    expect(api.get).toHaveBeenCalledWith('/api/v1/portal/preview/HPX-7K3M-92QD');
  });
});
