import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DocumentationPage } from './DocumentationPage';
import { documentationService } from '../services/documentation.service';
import { leadService } from '../services/lead.service';
import { leadContactsService } from '../services/lead-contacts.service';
import { waChannelsService } from '../services/wa-channels.service';
import { handoffService } from '../services/handoff.service';
import { api } from '../services/api';
import type { DocCase } from '../types';

// Document date live echo + DD/MM/YYYY on a requirement row (drives the real
// DocumentationPage via ?caseId= deep link, same pattern as the R8 test).

vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Only doc:verify is granted; mandate:view stays off so MandateSection returns null.
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (p: string) => p === 'doc:verify' } }),
}));

vi.mock('../services/documentation.service', () => ({
  documentationService: {
    getCase: vi.fn(),
    listCases: vi.fn(),
    getDashboardKPIs: vi.fn(),
    listPresets: vi.fn(),
    verifyDocument: vi.fn(),
  },
}));

vi.mock('../services/lead.service', () => ({
  leadService: { findById: vi.fn() },
}));

vi.mock('../services/lead-contacts.service', () => ({
  leadContactsService: { list: vi.fn() },
}));

vi.mock('../services/wa-channels.service', () => ({
  waChannelsService: { list: vi.fn() },
}));

vi.mock('../services/handoff.service', () => ({
  handoffService: { getIncoming: vi.fn() },
}));

// Covers the direct `await import('../services/api')` the leads query in
// DocumentationPage makes, and doubles as a safety net for any other
// (unmocked) service module that reaches the same real file via `./api`.
vi.mock('../services/api', () => ({
  api: { get: vi.fn() },
}));

function buildCase(doc: Record<string, unknown>): DocCase {
  return {
    id: 'case-1', leadId: 'lead-1', caseNumber: null, status: 'ACTIVE', priority: 0,
    totalDocs: 1, receivedDocs: 0, verifiedDocs: 0, approvedDocs: 0, rejectedDocs: 0,
    mandatoryDocs: 0, mandatoryApproved: 0, completionPercent: 0, isReady: false,
    dueDate: null, closedAt: null, closedReason: null, returnCount: 0,
    portalEnabled: false, portalActivatedAt: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdBy: 'user-1',
    lead: { id: 'lead-1', firstName: 'Test', lastName: 'Lead', company: 'Acme Inc', email: 'l@example.com', phone: '9990001111' },
    preset: null,
    documents: [{
      id: 'req-1', name: 'PAN Card', description: null, isMandatory: false, isBlocking: false,
      requireDate: false, requireNote: false, status: 'REQUESTED',
      receivedAt: null, verifiedAt: null, expiryDate: null, rejectionReason: null,
      verificationRemarks: null, storageRefs: [], ...doc,
    }],
    uploadedDocuments: [],
  } as unknown as DocCase;
}

async function openRequirement(docOverrides: Record<string, unknown>) {
  vi.mocked(documentationService.getCase).mockResolvedValue(buildCase(docOverrides));
  vi.mocked(documentationService.listCases).mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 50 } as any);
  vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue({
    totalCases: 0, activeCases: 0, readyCases: 0, transferredCases: 0,
    pendingVerification: 0, overdueDocCount: 0, rejectedDocs: 0, todayActivity: 0,
  });
  vi.mocked(documentationService.listPresets).mockResolvedValue([]);
  vi.mocked(documentationService.verifyDocument).mockResolvedValue({} as any);
  vi.mocked(handoffService.getIncoming).mockResolvedValue([]);
  vi.mocked(leadService.findById).mockResolvedValue({ id: 'lead-1', firstName: 'Test', lastName: 'Lead' } as any);
  vi.mocked(leadContactsService.list).mockResolvedValue([]);
  vi.mocked(waChannelsService.list).mockResolvedValue([]);
  vi.mocked(api.get).mockResolvedValue({ data: { data: [] } } as any);

  const user = userEvent.setup();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/documentation?caseId=case-1']}>
        <DocumentationPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('tab', { name: /^Documents/ }));
  await user.click(await screen.findByText('PAN Card'));
  return user;
}

describe('DocumentationPage - Document date echo and DD/MM/YYYY', () => {
  beforeEach(() => vi.clearAllMocks());

  it('echoes the entered date live in DD/MM/YYYY before Approve, and clears with the input', async () => {
    const user = await openRequirement({ requireDate: true, status: 'UNDER_VERIFICATION' });
    const input = (await screen.findByLabelText('Document date')) as HTMLInputElement;

    expect(screen.queryByText('20/12/2026')).toBeNull();
    await user.type(input, '2026-12-20');
    expect(screen.getByText('20/12/2026')).toBeTruthy();
    expect(documentationService.verifyDocument).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, '2026-02-01');
    expect(screen.getByText('01/02/2026')).toBeTruthy();
    expect(screen.queryByText('20/12/2026')).toBeNull();

    await user.clear(input);
    expect(screen.queryByText('01/02/2026')).toBeNull();
  });

  it('echoes a picker-style atomic value commit (native setter + input/change) before Approve, and clears', async () => {
    await openRequirement({ requireDate: true, status: 'UNDER_VERIFICATION' });
    const input = (await screen.findByLabelText('Document date')) as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

    expect(screen.queryByText('20/12/2026')).toBeNull();
    act(() => {
      setValue.call(input, '2026-12-20');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screen.getByText('20/12/2026')).toBeTruthy();
    expect(documentationService.verifyDocument).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(false);

    act(() => {
      setValue.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(screen.queryByText('20/12/2026')).toBeNull();
  });

  it('sends the ISO date unchanged when Approve is clicked', async () => {
    const user = await openRequirement({ requireDate: true, status: 'UNDER_VERIFICATION' });
    await user.type(await screen.findByLabelText('Document date'), '2026-12-20');
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(documentationService.verifyDocument).toHaveBeenCalledWith(
      'req-1', 'APPROVED', undefined, undefined, '2026-12-20',
    );
  });

  it('shows the persisted document date (UTC midnight) as DD/MM/YYYY on an approved requirement', async () => {
    await openRequirement({
      status: 'APPROVED',
      metadataValues: { documentDate: '2026-12-20T00:00:00.000Z' },
    });
    const label = await screen.findByText('Document date:');
    expect((label.parentElement as HTMLElement).textContent).toContain('20/12/2026');
  });
});
