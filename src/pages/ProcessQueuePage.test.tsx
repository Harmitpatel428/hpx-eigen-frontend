import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProcessQueuePage } from './ProcessQueuePage';
import { processService } from '../services/process.service';

let granted: string[] = [];
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (s: string) => granted.includes(s) } }),
}));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
let engineOn = true;
vi.mock('../hooks/useCaseFields', () => ({
  useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: engineOn } }),
}));
vi.mock('../services/process.service', () => ({
  processKeys: {
    cases: (p = {}) => ['process-cases', p],
    case: (id: string) => ['process-case', id],
    dashboard: () => ['process-dashboard'],
    reports: () => ['process-reports'],
    activities: (id: string) => ['process-activities', id],
  },
  processService: {
    listCases: vi.fn(),
    getDashboard: vi.fn(),
    getReportsSummary: vi.fn(),
    getCase: vi.fn().mockResolvedValue({}),
    accept: vi.fn().mockResolvedValue({}),
    complete: vi.fn().mockResolvedValue({}),
    assignCase: vi.fn().mockResolvedValue({}),
    returnToDocumentation: vi.fn().mockResolvedValue({}),
    listGlobalActivities: vi.fn().mockResolvedValue({ data: [], total: 0 }),
    completeActivity: vi.fn().mockResolvedValue({}),
    createCaseActivity: vi.fn().mockResolvedValue({}),
    listCaseActivities: vi.fn().mockResolvedValue([]),
    componentAction: vi.fn().mockResolvedValue({}),
  },
}));

const aCase = {
  id: 'c1',
  caseNumber: 'HPX-0001-0001',
  status: 'PENDING_PROCESS_REVIEW',
  lead: { id: 'l1', firstName: 'Asha', lastName: 'Rao', company: 'Rao Exports' },
  assignedUser: { id: 'u9', firstName: 'Jane', lastName: 'Advisor' },
};

const COUNTS = { incoming: 4, processing: 7, completed: 3, returned: 2, overdue: 1 };
const REPORT = {
  window: { from: '', to: '' },
  timeInProcess: { avgDays: 3, medianDays: 3, sampleCount: 2 },
  completedInWindow: 3, blockedRequirements: 2, blockedCases: 1, overdueCases: 1,
  stageCycleTime: [],
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><ProcessQueuePage /></MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
  vi.mocked(processService.listCases).mockResolvedValue({ cases: [aCase], counts: COUNTS } as never);
  vi.mocked(processService.getDashboard).mockResolvedValue(COUNTS as never);
  vi.mocked(processService.getReportsSummary).mockResolvedValue(REPORT as never);
  vi.mocked(processService.listGlobalActivities).mockResolvedValue({ data: [], total: 0 } as never);
  granted = ['process:view', 'process:accept', 'process:return', 'process:assign', 'process:case:view-all'];
  engineOn = true;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('ProcessQueuePage', () => {
  it('shows KPI tiles and the queue row', async () => {
    renderPage();
    expect(await screen.findByText('Rao Exports')).toBeTruthy();
    expect(screen.getByText(/HPX-0001-0001/)).toBeTruthy();
    for (const [label, n] of [['incoming', '4'], ['processing', '7'], ['returned', '2'], ['overdue', '1']]) {
      await waitFor(() => expect(screen.getByTestId(`kpi-${label}`).textContent).toContain(n));
    }
  });

  it('Activities tab loads the dept-wide feed with the role default filter', async () => {
    granted = ['process:view', 'process:accept', 'process:return', 'process:assign']; // non-view-all → defaultFilter MINE
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Activities' }));
    await waitFor(() => expect(processService.listGlobalActivities).toHaveBeenCalledWith('MINE'));
  });

  it('Activities tab defaults a view-all manager to ALL', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Activities' }));
    await waitFor(() => expect(processService.listGlobalActivities).toHaveBeenCalledWith('ALL'));
  });

  describe('row actions follow permissions', () => {
    it('shows Accept and Return when granted', async () => {
      renderPage();
      expect(await screen.findByRole('button', { name: 'Accept' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Return' })).toBeTruthy();
    });

    it('hides Accept and Return when not granted', async () => {
      granted = ['process:view'];
      renderPage();
      await screen.findByText('Rao Exports');
      expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Return' })).toBeNull();
    });

    it('maps Accept to process:accept only (Return hidden)', async () => {
      granted = ['process:view', 'process:accept', 'process:case:view-all'];
      renderPage();
      expect(await screen.findByRole('button', { name: 'Accept' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Return' })).toBeNull();
    });

    it('maps Return to process:return only (Accept hidden)', async () => {
      granted = ['process:view', 'process:return'];
      renderPage();
      expect(await screen.findByRole('button', { name: 'Return' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    });

    it('Accept calls the service with the case id', async () => {
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Accept' }));
      await waitFor(() => expect(processService.accept).toHaveBeenCalledWith('c1'));
    });
  });

  describe('failure handling', () => {
    it('shows an error state, not the empty-queue message, when the list fails to load', async () => {
      vi.mocked(processService.listCases).mockRejectedValue({ response: { status: 403, data: { message: 'Forbidden' } } });
      renderPage();
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toContain('Forbidden');
      expect(screen.queryByText('No cases in this view.')).toBeNull();
    });

    it('shows "—" tiles when the dashboard counts fail to load', async () => {
      vi.mocked(processService.getDashboard).mockRejectedValue({ response: { status: 403, data: { message: 'Nope' } } });
      renderPage();
      await screen.findByText('Rao Exports');
      await waitFor(() => expect(screen.getByTestId('kpi-incoming').textContent).toContain('—'));
    });
  });

  describe('return dialog (client-side mirror of checkReturnReason)', () => {
    const openDialog = async () => {
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Return' }));
      const confirm = screen.getByRole('button', { name: 'Return to Documentation' }) as HTMLButtonElement;
      const reason = screen.getByLabelText('Reason') as HTMLSelectElement;
      const note = screen.getByLabelText(/Note/) as HTMLTextAreaElement;
      return { confirm, reason, note };
    };

    it('disables confirm for OTHER with an empty note', async () => {
      const { confirm, reason } = await openDialog();
      fireEvent.change(reason, { target: { value: 'OTHER' } });
      expect(confirm.disabled).toBe(true);
    });

    it('treats a whitespace-only note as empty for OTHER', async () => {
      const { confirm, reason, note } = await openDialog();
      fireEvent.change(reason, { target: { value: 'OTHER' } });
      fireEvent.change(note, { target: { value: '   ' } });
      expect(confirm.disabled).toBe(true);
    });

    it('enables confirm for OTHER once a note is entered', async () => {
      const { confirm, reason, note } = await openDialog();
      fireEvent.change(reason, { target: { value: 'OTHER' } });
      fireEvent.change(note, { target: { value: 'Needs a call with the client' } });
      expect(confirm.disabled).toBe(false);
    });

    it('enables confirm for a non-OTHER reason with an empty note, and submits it', async () => {
      const { confirm, reason } = await openDialog();
      fireEvent.change(reason, { target: { value: 'DATA_MISMATCH' } });
      expect(confirm.disabled).toBe(false);
      fireEvent.click(confirm);
      await waitFor(() =>
        expect(processService.returnToDocumentation).toHaveBeenCalledWith('c1', 'DATA_MISMATCH', ''));
    });
  });

  describe('Manager case view — components', () => {
    const user = (id: string, firstName: string, lastName: string, eligible = true) =>
      ({ id, firstName, lastName, emailHandle: firstName.toLowerCase(), eligible });
    const comp = (selectionId: string, name: string, assignee: ReturnType<typeof user> | null, processStatus = 'NOT_STARTED') =>
      ({ selectionId, componentId: `k-${selectionId}`, displayOrder: 0, component: { id: `k-${selectionId}`, name, isMandatory: true }, assignee, processStatus });
    const src = (selectionId: string, componentName: string) => ({ id: `s-${selectionId}`, componentId: `k-${selectionId}`, componentName, policyComponentId: selectionId });
    const req = (id: string, name: string, sources: unknown[], processRequirementStatus: string | null) =>
      ({ id, name, isMandatory: true, status: 'RECEIVED', processRequirementStatus, componentSources: sources });

    const detail = (over: Record<string, unknown> = {}, comps = [
      comp('sel1', 'Power Connection Charges', user('u1', 'Ravi', 'Kumar'), 'IN_PROGRESS'),
      comp('sel2', 'Electric City Duty', null),
    ]) => ({
      ...aCase,
      status: 'TRANSFERRED_TO_PROCESS',
      processHandoffState: 'ACCEPTED',
      policyAssignments: [{ id: 'pa1', caseTypeId: 't1', isPrimary: true, caseType: { id: 't1', name: 'Power Policy' }, components: comps }],
      documents: [
        req('d1', 'Electricity bill', [src('sel1', 'Power Connection Charges'), src('sel2', 'Electric City Duty')], 'RECEIVED_BY_PROCESS'),
        req('d2', 'Meter photo', [src('sel1', 'Power Connection Charges')], null),
        req('d3', 'Board resolution', [], null),
      ],
      ...over,
    });
    const open = async (d = detail()) => {
      vi.mocked(processService.getCase).mockResolvedValue(d as never);
      renderPage();
      fireEvent.click(await screen.findByText('Rao Exports'));
      await screen.findByRole('tab', { name: 'Overview' });
    };

    it('Accept hidden without view-all', async () => {
      granted = ['process:view', 'process:accept', 'process:return'];
      renderPage();
      await screen.findByText('Rao Exports');
      expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    });

    it('Components tab lists components and rollup reads "Component requirements received 1/2" with a separate manual line', async () => {
      await open();
      expect(screen.getByText('Component requirements received')).toBeTruthy();
      expect(screen.getByText('1/2')).toBeTruthy();
      expect(screen.getByText('shared requirements counted once')).toBeTruthy();
      expect(screen.getByText('Manually added requirements')).toBeTruthy();
      expect(screen.getByText(/1 — 1 no Process status/)).toBeTruthy();
      expect(screen.getByText('not included in the fraction above')).toBeTruthy();
      expect(screen.getByText(/0 completed · 1 in progress · 1 not started/)).toBeTruthy();
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      expect(await screen.findByText('Power Connection Charges')).toBeTruthy();
      expect(screen.getByText('Electric City Duty')).toBeTruthy();
      // expanding shows linked requirements and the status action
      fireEvent.click(screen.getByRole('button', { name: 'Power Connection Charges' }));
      expect(await screen.findByText('Meter photo')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Mark complete' }));
      await waitFor(() => expect(processService.componentAction).toHaveBeenCalledWith('sel1', 'complete'));
      expect(screen.getByText('1 requirements not yet received')).toBeTruthy();
    });

    it('Requirements rows show component provenance and "Manually added"', async () => {
      await open();
      fireEvent.click(screen.getByRole('tab', { name: /^Requirements/ }));
      expect(await screen.findByText('↳ Power Connection Charges (Ravi Kumar) · Electric City Duty (Unassigned)')).toBeTruthy();
      expect(screen.getByText('↳ Power Connection Charges (Ravi Kumar)')).toBeTruthy();
      expect(screen.getByText('↳ Manually added')).toBeTruthy();
    });

    it('frozen case: Components tab banner, no actions, no View link', async () => {
      await open(detail({ processHandoffState: 'COMPLETED' }));
      expect(screen.queryByRole('button', { name: /View/ })).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      expect(await screen.findByText('Process complete — components are read-only.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^(Assign|Reassign)/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Power Connection Charges' }));
      await screen.findByText('Meter photo');
      expect(screen.queryByRole('button', { name: 'Mark complete' })).toBeNull();
      expect(screen.queryByRole('combobox', { name: 'Process status' })).toBeNull();
    });

    it('Not eligible owner flag', async () => {
      await open(detail({ ownerEligible: false }));
      expect(screen.getByText('Not eligible owner')).toBeTruthy();
    });

    it('rollup shows "Needs reassignment: 1" for an ineligible assignee', async () => {
      await open(detail({}, [
        comp('sel1', 'Power Connection Charges', user('u1', 'Ravi', 'Kumar', false), 'IN_PROGRESS'),
        comp('sel2', 'Electric City Duty', user('u2', 'Meera', 'Shah')),
      ]));
      expect(screen.getByText('Needs reassignment')).toBeTruthy();
      expect(screen.getByText('Needs reassignment').parentElement?.textContent).toContain('1');
      fireEvent.click(screen.getByRole('button', { name: /View/ }));
      expect(await screen.findByText('Power Connection Charges')).toBeTruthy();
    });

    it('engine flag off hides the Components tab and rollup', async () => {
      engineOn = false;
      await open();
      expect(screen.queryByRole('tab', { name: /^Components/ })).toBeNull();
      expect(screen.queryByText('Component requirements received')).toBeNull();
    });

    it('arrow keys move between case tabs', async () => {
      await open();
      const overview = screen.getByRole('tab', { name: 'Overview' });
      expect(overview.getAttribute('tabindex')).toBe('0');
      fireEvent.keyDown(overview, { key: 'ArrowRight' });
      const comps = await screen.findByRole('tab', { name: 'Components (2)' });
      expect(comps.getAttribute('aria-selected')).toBe('true');
      expect(comps.getAttribute('tabindex')).toBe('0');
      fireEvent.keyDown(comps, { key: 'End' });
      expect(within(screen.getByRole('tablist', { name: 'Case sections' })).getByRole('tab', { name: 'Activities' }).getAttribute('aria-selected')).toBe('true');
    });
  });
});
