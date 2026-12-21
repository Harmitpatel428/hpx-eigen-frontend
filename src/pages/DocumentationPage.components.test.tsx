import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Link } from 'react-router-dom';
import { DocumentationPage } from './DocumentationPage';
import { documentationService } from '../services/documentation.service';
import { leadService } from '../services/lead.service';
import { leadContactsService } from '../services/lead-contacts.service';
import { waChannelsService } from '../services/wa-channels.service';
import { handoffService } from '../services/handoff.service';
import type { DocCase, DocCasePolicyAssignment } from '../types';

// Component list on the Documentation case: phases, Process visibility, load-error state.

const h = vi.hoisted(() => ({ perms: new Set<string>() }));

vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (p: string) => h.perms.has(p) } }),
}));
vi.mock('../components/mandate/MandateSection', () => ({ MandateSection: () => <div>MANDATE_MARKER</div> }));
vi.mock('../services/documentation.service', () => ({
  documentationService: { getCase: vi.fn(), listCases: vi.fn(), getDashboardKPIs: vi.fn(), listPresets: vi.fn() },
}));
vi.mock('../services/lead.service', () => ({ leadService: { findById: vi.fn() } }));
vi.mock('../services/lead-contacts.service', () => ({ leadContactsService: { list: vi.fn() } }));
vi.mock('../services/wa-channels.service', () => ({ waChannelsService: { list: vi.fn() } }));
vi.mock('../services/handoff.service', () => ({ handoffService: { getIncoming: vi.fn() } }));
vi.mock('../services/api', () => ({ api: { get: vi.fn() } }));
vi.mock('../hooks/useCaseFields', () => ({ useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: true } }) }));
vi.mock('../hooks/useCaseTypes', () => ({ useCaseTypes: () => ({ data: [] }) }));
vi.mock('../hooks/useCaseWorkspace', () => ({
  useAssignCaseType: () => ({ mutate: vi.fn(), isPending: false }),
  useAssignPolicies: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null }),
}));

const comp = (id: string, name: string, extra: object = {}) => ({
  selectionId: id, componentId: `c-${id}`, displayOrder: 0,
  component: { id: `c-${id}`, name, description: null, isMandatory: false, displayOrder: 0, isActive: true, deletedAt: null },
  ...extra,
});

const assignment = (components: unknown[]): DocCasePolicyAssignment[] => [{
  id: 'pa-1', caseTypeId: 'ct-1', proposalDate: null, actualDate: null, displayOrder: 0, isPrimary: true, derived: false,
  caseType: { id: 'ct-1', name: 'Aatmanirbhar Bharat 2022', key: 'anb', status: 'ACTIVE', deletedAt: null },
  components,
}] as unknown as DocCasePolicyAssignment[];

const assigned = assignment([comp('s1', 'Power Connection Charges', {
  assignee: { id: 'u1', firstName: 'Asha', lastName: 'Rao', emailHandle: 'asha', eligible: true },
  processStatus: 'IN_PROGRESS',
})]);

// One requirement linked to s1 (received) and one linked but blocked -> 1/2, 1 blocked.
const docs = [
  { id: 'd1', status: 'PENDING', isMandatory: false, processRequirementStatus: 'RECEIVED_BY_PROCESS', componentSources: [{ policyComponentId: 's1' }] },
  { id: 'd2', status: 'PENDING', isMandatory: false, processRequirementStatus: 'BLOCKED', componentSources: [{ policyComponentId: 's1' }] },
];

function setup(over: Record<string, unknown> = {}, policies = assigned, url = '/documentation?caseId=case-1') {
  vi.mocked(documentationService.getCase).mockResolvedValue({
    id: 'case-1', leadId: 'lead-1', caseNumber: null, status: 'TRANSFERRED_TO_PROCESS', processHandoffState: 'ACCEPTED',
    priority: 0, totalDocs: 0, receivedDocs: 0, verifiedDocs: 0, approvedDocs: 0, rejectedDocs: 0,
    mandatoryDocs: 0, mandatoryApproved: 0, completionPercent: 0, isReady: false,
    dueDate: null, closedAt: null, closedReason: null, returnCount: 0, portalEnabled: false,
    portalActivatedAt: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    createdBy: 'user-1', caseTypeId: null, policyAssignments: policies,
    lead: { id: 'lead-1', firstName: 'Test', lastName: 'Lead', company: 'Acme Inc', email: 'l@e.com', phone: '9990001111' },
    preset: null, documents: docs, uploadedDocuments: [],
    ...over,
  } as unknown as DocCase);
  vi.mocked(documentationService.listCases).mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 50 } as any);
  vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue({} as any);
  vi.mocked(documentationService.listPresets).mockResolvedValue([]);
  vi.mocked(handoffService.getIncoming).mockResolvedValue([]);
  vi.mocked(leadService.findById).mockResolvedValue({ id: 'lead-1', firstName: 'Test', lastName: 'Lead' } as any);
  vi.mocked(leadContactsService.list).mockResolvedValue([]);
  vi.mocked(waChannelsService.list).mockResolvedValue([]);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Link to="/documentation?caseId=case-1">test-open-case-1</Link>
        <DocumentationPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

describe('CaseDetailPanel — component list', () => {
  beforeEach(() => { vi.clearAllMocks(); h.perms = new Set(['doc:view']); });

  it('post-handoff Doc viewer sees assignee, chip and fraction, no blocked, no actions', async () => {
    setup();
    await screen.findByText('Power Connection Charges');
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
    expect(screen.getByText('1/2')).toBeTruthy();
    expect(screen.queryByText('⚠ 1')).toBeNull();
    expect(screen.queryByRole('button', { name: /Assign Power|Reassign Power/ })).toBeNull();
  });

  it('process:assign holder sees Assign in the window', async () => {
    h.perms = new Set(['doc:view', 'process:view', 'process:assign']);
    setup();
    await screen.findByText('Power Connection Charges');
    expect(screen.getByRole('button', { name: 'Reassign Power Connection Charges' })).toBeTruthy();
    expect(screen.getByText('⚠ 1')).toBeTruthy();
  });

  it('pending shows the handoff line', async () => {
    setup({ status: 'PENDING_PROCESS_REVIEW', processHandoffState: 'PENDING_REVIEW' });
    await screen.findByText('Handed to Process — components are assigned after Process accepts.');
    expect(screen.queryByText('1/2')).toBeNull();
  });

  it('frozen suffix "· Process complete"', async () => {
    setup({ processHandoffState: 'COMPLETED' });
    await screen.findByText('Power Connection Charges');
    expect(screen.getByText(/· Process complete/)).toBeTruthy();
  });

  it('a failed background refetch keeps the loaded case visible', async () => {
    const { qc } = setup();
    await screen.findByText('Power Connection Charges');
    vi.mocked(documentationService.getCase).mockRejectedValue({ response: { status: 500 } });
    await act(async () => {
      await qc.refetchQueries({ queryKey: ['doc-case', 'case-1'] });
      await new Promise(r => setTimeout(r, 20)); // react-query notifies observers on a setTimeout(0) batch
    });
    expect(qc.getQueryState(['doc-case', 'case-1'])?.status).toBe('error');
    expect(screen.getByText('Power Connection Charges')).toBeTruthy();
    expect(screen.queryByText('This item is unavailable')).toBeNull();
  });

  it('navigating to ?caseId= while already on /documentation opens the case', async () => {
    setup({}, assigned, '/documentation');
    await screen.findByText('test-open-case-1');
    expect(screen.queryByText('Power Connection Charges')).toBeNull();
    fireEvent.click(screen.getByText('test-open-case-1'));
    expect(await screen.findByText('Power Connection Charges')).toBeTruthy();
  });

  it('legacy entry shows "No components selected"', async () => {
    setup({}, assignment([]));
    await screen.findByText('No components selected');
  });

  it('case fetch failure renders "This item is unavailable" instead of a spinner', async () => {
    vi.mocked(documentationService.getCase).mockRejectedValue({ response: { status: 404 } });
    vi.mocked(documentationService.listCases).mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 50 } as any);
    vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue({} as any);
    vi.mocked(documentationService.listPresets).mockResolvedValue([]);
    vi.mocked(handoffService.getIncoming).mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/documentation?caseId=case-1']}>
          <DocumentationPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('This item is unavailable');
    expect(screen.getByText('It may have been reassigned, or you may not have access.')).toBeTruthy();
  });
});
