import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ProcessQueuePage } from './ProcessQueuePage';
import { processKeys, processService } from '../services/process.service';
import { toast } from '../components/notifications/notify';

let granted: string[] = [];
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, permissions: { can: (s: string) => granted.includes(s) } }),
}));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
let engineOn = true;
vi.mock('../hooks/useCaseFields', () => ({
  useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: engineOn } }),
}));
vi.mock('../services/process.service', async (importOriginal) => ({
  ...(({ invalidateComponentData, processKeys }) => ({ invalidateComponentData, processKeys }))(await importOriginal<typeof import('../services/process.service')>()),
  processService: {
    listCases: vi.fn(),
    getDashboard: vi.fn(),
    getReportsSummary: vi.fn(),
    getCase: vi.fn().mockResolvedValue({}),
    accept: vi.fn().mockResolvedValue({}),
    complete: vi.fn().mockResolvedValue({}),
    assignCase: vi.fn().mockResolvedValue({}),
    returnToDocumentation: vi.fn().mockResolvedValue({}),
    activityCounts: vi.fn().mockResolvedValue({ overdue: 0, dueToday: 0, upcoming: false, mine: 0, mineOverdue: false }),
    listGlobalActivities: vi.fn().mockResolvedValue({ data: [], total: 0 }),
    completeActivity: vi.fn().mockResolvedValue({}),
    createCaseActivity: vi.fn().mockResolvedValue({}),
    listCaseActivities: vi.fn().mockResolvedValue([]),
    componentAction: vi.fn().mockResolvedValue({}),
    listMyComponents: vi.fn().mockResolvedValue([]),
    officeCalendar: vi.fn(),
    acceptComponent: vi.fn(),
    nextStep: vi.fn(),
    deadlineList: vi.fn(),
    getComponent: vi.fn(),
    annotateRequirement: vi.fn().mockResolvedValue({}),
    componentCounts: vi.fn().mockResolvedValue({ lateCases: 0, needDates: 0, late: 0 }),
    componentHistory: vi.fn().mockResolvedValue([]),
    statusChoices: vi.fn(),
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

const CASE_ID = '7c1d2e3f-1111-4222-8333-444455556666';
const Url = () => <output data-testid="url">{useLocation().pathname + useLocation().search}</output>;
const url = () => screen.getByTestId('url').textContent;

let qc: QueryClient;
const renderPage = (url = '/process') =>
  render(
    <QueryClientProvider client={qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}><ProcessQueuePage /><Url /><Link to={`/process?caseId=${CASE_ID}`}>open link</Link><Link to="/process?due=late">open due</Link></MemoryRouter>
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
  it('shows the counts on the pills and the queue row', async () => {
    renderPage();
    expect(await screen.findByText('Rao Exports')).toBeTruthy();
    expect(screen.getByText(/HPX-0001-0001/)).toBeTruthy();
    for (const [label, n] of [['Incoming', '4'], ['Processing', '7'], ['Returned', '2'], ['Overdue', '1']]) {
      await waitFor(() => expect(screen.getByRole('button', { name: new RegExp(`^${label}`) }).textContent).toBe(label + n));
    }
  });

  it('Cases: the most urgent component of each lead, and the two new pills ask the server', async () => {
    const urgent = { selectionId: 's1', componentName: 'Capital Subsidy', assigned: true, processStatus: 'IN_PROGRESS', status: { name: 'Query Raised', stage: 'APPLICATION' }, deadline: { proposedDate: '2020-01-01', actualDate: '2020-01-05', version: 1 } };
    vi.mocked(processService.listCases).mockResolvedValue({ cases: [{ ...aCase, status: 'TRANSFERRED_TO_PROCESS', components: { open: 3, needDates: 2, urgent } }, { ...aCase, id: 'c2', components: null }], counts: COUNTS } as never);
    vi.mocked(processService.componentCounts).mockResolvedValue({ lateCases: 1, needDates: 4, late: 5 });
    renderPage();
    const cell = await screen.findByTestId('urgent');
    for (const text of ['Capital Subsidy', 'Query Raised', '+2 more open · 2 need dates', 'Overdue', 'Government date passed']) expect(cell.textContent).toContain(text);
    expect(screen.getByText('Not accepted yet')).toBeTruthy();
    const late = await screen.findByRole('button', { name: /^Late components/ });
    expect(late.textContent).toBe('Late components1');
    expect(screen.getByTestId('department-summary').textContent).toContain('5 late components');
    fireEvent.click(late);
    await waitFor(() => expect(processService.listCases).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'late-components' })));
  });

  it('a link to Late components without one still shows its pill, and accepting a case counts again', async () => {
    vi.mocked(processService.listCases).mockResolvedValue({ cases: [], counts: COUNTS } as never);
    renderPage('/process?status=late-components');
    expect((await screen.findByRole('button', { name: /^Late components/ })).getAttribute('aria-pressed')).toBe('true');
    vi.mocked(processService.listCases).mockResolvedValue({ cases: [{ ...aCase, components: null }], counts: COUNTS } as never);
    fireEvent.click(screen.getByRole('button', { name: /^Late components/ }));
    const spy = vi.spyOn(qc, 'invalidateQueries');
    vi.mocked(processService.accept).mockResolvedValue({} as never);
    fireEvent.click(await screen.findByRole('button', { name: /^Accept/ }));
    await waitFor(() => expect(spy.mock.calls.map(([f]) => JSON.stringify(f?.queryKey))).toContain(JSON.stringify(processKeys.componentCounts())));
  });

  it('non-view-all user gets My components only (no Cases, no Activities tab)', async () => {
    granted = ['process:view', 'process:accept', 'process:return', 'process:assign'];
    renderPage();
    expect(await screen.findByText('Nothing assigned to you yet')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Process');
    expect(screen.queryByRole('tablist', { name: 'Process view' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Activities' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Incoming/ })).toBeNull();
    expect(screen.queryByText(/^Last 30 days/)).toBeNull();
    expect(processService.listCases).not.toHaveBeenCalled();
    expect(processService.listGlobalActivities).not.toHaveBeenCalled();
  });

  it('view-all toggle is Cases · My components · Activities and supports arrow keys', async () => {
    renderPage();
    const tabs = screen.getAllByRole('tab', { name: /^(Cases|My components|Activities)$/ });
    expect(tabs.map(t => t.textContent)).toEqual(['Cases', 'My components', 'Activities']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('tabindex')).toBe('-1');
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByText('Nothing assigned to you yet')).toBeTruthy();
  });

  it('Activities tab defaults a view-all manager to ALL', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('tab', { name: 'Activities' }));
    await waitFor(() => expect(processService.listGlobalActivities).toHaveBeenCalledWith('ALL'));
  });

  it('a count in the account menu opens its list, every time, and leaves the saved tab alone', async () => {
    localStorage.setItem('hpx-process-activities-tab', 'UPCOMING');
    renderPage('/process?due=late');
    await waitFor(() => expect(processService.listGlobalActivities).toHaveBeenCalledWith('OVERDUE'));
    expect(processService.listGlobalActivities).not.toHaveBeenCalledWith('UPCOMING');
    expect(url()).toBe('/process');
    fireEvent.click(screen.getByRole('tab', { name: 'Cases' }));
    fireEvent.click(screen.getByRole('link', { name: 'open due' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Activities' }).getAttribute('aria-selected')).toBe('true'));
    expect(screen.getByRole('button', { name: /^Overdue/ }).className).toContain('stage-pill--active');
  });

  describe('row actions follow permissions', () => {
    it('shows Accept and Return when granted', async () => {
      renderPage();
      expect(await screen.findByRole('button', { name: 'Accept' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Return' })).toBeTruthy();
    });

    it('hides Accept and Return when not granted', async () => {
      granted = ['process:view', 'process:case:view-all'];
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
      granted = ['process:view', 'process:return', 'process:case:view-all'];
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
      expect(screen.queryByText('Cases handed over by Documentation appear here')).toBeNull();
    });

    it('shows no number, never 0, when the dashboard counts fail to load', async () => {
      vi.mocked(processService.getDashboard).mockRejectedValue({ response: { status: 403, data: { message: 'Nope' } } });
      renderPage();
      await screen.findByText('Rao Exports');
      await waitFor(() => expect(screen.getByTestId('department-summary').textContent).toContain('Not loaded'));
      expect(screen.getByRole('button', { name: /^Incoming/ }).textContent).toBe('Incoming');
    });
  });

  describe('deadlines on', () => {
    const calendar = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
    const empty = { day: '2027-01-18', counts: { decide: 2, soon: 0, undated: 1, closed: 0, late: 1, open: 3 }, total: 2, decided: 1, page: 1, pageSize: 50, complete: true, closed: null, mayClose: false, closers: [], then: null, calendar, lines: [] };
    const near = { componentName: 'Interest', state: 'DUE_SOON', actualDate: '2027-01-29', proposedDate: '2027-01-21', more: 2 };
    const on = (nearest: unknown = near) => vi.mocked(processService.listCases).mockResolvedValue({ cases: [{ ...aCase, nearest }], counts: COUNTS, deadlines: true } as never);
    beforeEach(() => { vi.mocked(processService.deadlineList).mockResolvedValue(empty as never); });

    it('the queue names the nearest component, its date by name, and how many more', async () => {
      on();
      renderPage();
      expect(await screen.findByText('Nearest deadline')).toBeTruthy();
      expect(screen.getByTestId('nearest').textContent).toBe('Due soon · InterestProposed Date 21/01/2027 · 2 more open');
      cleanup(); on({ ...near, state: 'PAST_PROPOSED', proposedDate: '2027-01-13', more: 0 });
      renderPage();
      expect((await screen.findByTestId('nearest')).textContent).toBe('Past Proposed · InterestActual Date 29/01/2027');
      cleanup(); on(null);
      renderPage();
      expect((await screen.findByTestId('nearest')).textContent).toBe('No open component');
    });
    it('the Deadlines tab has a dot while a line needs a decision, and the sentence leads to what is late', async () => {
      on();
      renderPage();
      expect(await screen.findByRole('img', { name: 'needs a decision' })).toBeTruthy();
      expect(processService.deadlineList).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: '1 component past the Actual Date' }));
      expect(screen.getByRole('tab', { name: /^Deadlines/ }).getAttribute('aria-selected')).toBe('true');
      expect(screen.getByTestId('department-summary').textContent).toContain('1 needs a decision today · 1 past the Actual Date · 1 undated');
    });
    it('a case that still has open components: the window lists them instead of a message', async () => {
      granted = [...granted, 'process:case:complete'];
      vi.mocked(processService.listCases).mockResolvedValue({ cases: [{ ...aCase, status: 'TRANSFERRED_TO_PROCESS', processHandoffState: 'ACCEPTED', nearest: near }], counts: COUNTS, deadlines: true } as never);
      vi.mocked(processService.complete).mockRejectedValueOnce({ isAxiosError: true, response: { status: 422, data: { code: 'COMPONENTS_OPEN', message: 'x', details: { open: [{ selectionId: 'a', componentName: 'Interest', clientName: 'Rao Exports', state: 'DUE_SOON', holderName: 'Meera Shah' }] } } } });
      renderPage();
      fireEvent.click(await screen.findByRole('button', { name: 'Complete' }));
      expect((await screen.findByRole('dialog', { name: 'This case cannot be completed yet' })).textContent).toContain('InterestDue soon. Held by Meera Shah');
      expect(toast.error).not.toHaveBeenCalled();
    });
    it('firm off: no tab, no column, no question about deadlines', async () => {
      renderPage();
      await screen.findByText('Rao Exports');
      expect(screen.queryByRole('tab', { name: /^Deadlines/ })).toBeNull();
      expect(screen.queryByText('Nearest deadline')).toBeNull();
      expect(processService.deadlineList).not.toHaveBeenCalled();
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

    describe('?caseId= link', () => {
      const selected = () => screen.getAllByRole('tab', { selected: true }).map(t => t.textContent);

      it('opens the case on Components and strips the parameter', async () => {
        vi.mocked(processService.getCase).mockResolvedValue(detail() as never);
        renderPage(`/process?caseId=${CASE_ID}`);
        expect(await screen.findByText('Power Connection Charges')).toBeTruthy();
        expect(processService.getCase).toHaveBeenCalledWith(CASE_ID);
        expect(selected()).toContain('Components (2)');
        expect(url()).toBe('/process');
      });

      it('followed again while that case is open on another tab, returns to Components', async () => {
        vi.mocked(processService.getCase).mockResolvedValue(detail() as never);
        renderPage(`/process?caseId=${CASE_ID}`);
        fireEvent.click(await screen.findByRole('tab', { name: 'Notes' }));
        expect(selected()).toContain('Notes');
        fireEvent.click(screen.getByText('open link'));
        await waitFor(() => expect(selected()).toContain('Components (2)'));
      });

      it('a normal row click still opens Overview', async () => {
        await open();
        expect(selected()).toContain('Overview');
      });

      it('engine off: falls back to Overview (there is no Components tab)', async () => {
        engineOn = false;
        vi.mocked(processService.getCase).mockResolvedValue(detail() as never);
        renderPage(`/process?caseId=${CASE_ID}`);
        await screen.findByRole('tab', { name: 'Overview' });
        expect(selected()).toContain('Overview');
        expect(screen.queryByText('Power Connection Charges')).toBeNull();
      });

      it.each(['not-a-uuid', ''])('malformed id "%s": unavailable, no request', async (id) => {
        renderPage(`/process?caseId=${id}`);
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
        expect(processService.getCase).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Back to cases' }));
        await waitFor(() => expect(screen.queryByText('This item is unavailable')).toBeNull());
      });

      it('a case that fails to load shows the same state instead of spinning forever', async () => {
        vi.mocked(processService.getCase).mockRejectedValue({ response: { status: 404 } });
        renderPage(`/process?caseId=${CASE_ID}`);
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
      });
    });

    it('shows both dates of a component once the firm has deadlines on, and nothing about them before', async () => {
      await open(detail({ deadlines: {
        safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [],
        bySelection: { sel1: { actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 } },
      } }));
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      expect(await screen.findByText('21/01/2027')).toBeTruthy();
      expect(screen.getByText('29/01/2027')).toBeTruthy();
      expect(screen.getByText('No Actual Date')).toBeTruthy();
      cleanup();
      await open(detail({ deadlines: null }));
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      expect(await screen.findByText('Electric City Duty')).toBeTruthy();
      expect(screen.queryByText(/Actual Date/)).toBeNull();
    });

    it('Accept hidden without view-all', async () => {
      granted = ['process:view', 'process:accept', 'process:return'];
      renderPage();
      await screen.findByText('Nothing assigned to you yet');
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
      expect(screen.getByText('1 requirement not yet received')).toBeTruthy();
    });

    it('with statuses: no Start beside Change status, and Mark complete asks first', async () => {
      await open(detail({ componentStatuses: { sel1: { status: null, usualNext: 'Registration', canChangeStatus: true }, sel2: { status: null, usualNext: 'Registration', canChangeStatus: true } } }));
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Power Connection Charges' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Mark complete' }));
      expect(await screen.findByRole('dialog', { name: 'Mark complete?' })).toBeTruthy();
      expect(processService.componentAction).not.toHaveBeenCalled();
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(screen.getByRole('button', { name: 'Electric City Duty' }));
      expect(screen.getAllByRole('button', { name: /^Change status/ })).toHaveLength(2);
      expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
    });

    it('a component status action invalidates the case, queue, component and Doc case keys', async () => {
      await open();
      const spy = vi.spyOn(qc, 'invalidateQueries');
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Power Connection Charges' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Mark complete' }));
      await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['process-case'] }));
      const keys = spy.mock.calls.map(([f]) => JSON.stringify(f?.queryKey));
      for (const k of [['process-cases'], ['process-component'], ['process-my-components'], ['doc-case']]) expect(keys).toContain(JSON.stringify(k));
    });

    it('returned-to-Documentation case lists component names without the accept banner', async () => {
      await open(detail({ status: 'RETURNED_TO_DOCUMENTATION', processHandoffState: 'RETURNED' }));
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      expect(await screen.findByText('Power Connection Charges')).toBeTruthy();
      expect(screen.queryByText('Assign after accepting')).toBeNull();
      expect(screen.queryByText('In progress')).toBeNull();
    });

    it('Documents tab lists required documents without files, from the already loaded case', async () => {
      await open();
      fireEvent.click(screen.getByRole('tab', { name: 'Documents (3)' }));
      expect(await screen.findByText('Meter photo')).toBeTruthy();
      expect(screen.getAllByText('Not uploaded')).toHaveLength(3);
      expect(processService.getCase).toHaveBeenCalledTimes(1);
    });

    describe('Activities tab', () => {
      it('saves a plan as a day with no time', async () => {
        granted = [...granted, 'process:activity:write'];
        await open();
        fireEvent.click(within(screen.getByRole('tablist', { name: 'Case sections' })).getByRole('tab', { name: 'Activities' }));
        fireEvent.change(await screen.findByLabelText('Activity subject'), { target: { value: 'Call bank' } });
        fireEvent.change(screen.getByLabelText('Due date (only for a plan)'), { target: { value: '2028-02-29' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(processService.createCaseActivity).toHaveBeenCalledWith('c1',
          { type: 'FOLLOW_UP', subject: 'Call bank', scheduledAt: '2028-02-29T00:00:00.000Z' }));
      });

      it('a feed that failed to load says so instead of "none yet"', async () => {
        vi.mocked(processService.listCaseActivities).mockRejectedValueOnce(new Error('boom'));
        await open();
        fireEvent.click(within(screen.getByRole('tablist', { name: 'Case sections' })).getByRole('tab', { name: 'Activities' }));
        expect((await screen.findByRole('alert')).textContent).toContain('These activities did not load');
        expect(screen.queryByText('Nothing logged yet')).toBeNull();
      });
    });

    it('has no Stages or Requirements tab; papers added by hand are under Components, with their Process status', async () => {
      granted = [...granted, 'process:requirement:annotate'];
      await open();
      const tabs = within(screen.getByRole('tablist', { name: 'Case sections' })).getAllByRole('tab').map(t => t.textContent);
      expect(tabs).toEqual(['Overview', 'Components (2)', 'History', 'Documents (3)', 'Notes', 'Activities']);
      fireEvent.click(screen.getByRole('tab', { name: 'Components (2)' }));
      const byHand = within((await screen.findByRole('heading', { name: 'Papers added by hand' })).parentElement!);
      expect(byHand.getByText('Board resolution')).toBeTruthy();
      expect(byHand.queryByText('Meter photo')).toBeNull();
      fireEvent.change(byHand.getByRole('combobox', { name: 'Process status' }), { target: { value: 'BLOCKED' } });
      await waitFor(() => expect(processService.annotateRequirement).toHaveBeenCalledWith('c1', 'd3', 'BLOCKED'));
      fireEvent.click(screen.getByRole('button', { name: 'Power Connection Charges' }));
      expect(await screen.findByText('↳ Power Connection Charges (Ravi Kumar) · Electric City Duty (Unassigned)')).toBeTruthy();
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

    it('a tab opens at its top, however far the one before was scrolled', async () => {
      await open();
      screen.getByRole('tabpanel').scrollTop = 900;
      fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
      expect(screen.getByRole('tabpanel').scrollTop).toBe(0);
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

  describe('Executive workspace — My components', () => {
    const UUID = '0b6f6c2e-1111-4222-8333-444455556666';
    const row = (selectionId: string, over: Record<string, unknown> = {}, caseOver: Record<string, unknown> = {}) => ({
      selectionId, componentName: 'Power Connection Charges', isMandatory: true, policyName: 'Atmanirbhar 2022 MSME',
      processStatus: 'IN_PROGRESS',
      case: { id: 'c1', caseNumber: 'HPX-7K2Q-91XA', company: 'GreenVolt Pvt Ltd', frozen: false, ...caseOver },
      requirementStatuses: ['RECEIVED_BY_PROCESS', 'RECEIVED_BY_PROCESS', 'RECEIVED_BY_PROCESS', 'BLOCKED', null],
      ...over,
    });
    const rows = () => [
      row('s1'),
      row('s2', { componentName: 'Electric City Duty', processStatus: 'NOT_STARTED', requirementStatuses: ['PENDING_EXTERNAL'] }, { company: 'GrantWise Foods', caseNumber: 'HPX-3MZP-0QDE' }),
      row('s3', { componentName: 'Interest Subsidy', processStatus: 'COMPLETED', requirementStatuses: ['RECEIVED_BY_PROCESS'] }, { company: 'Frozen Co', caseNumber: 'HPX-FRZN', frozen: true }),
    ];
    const reqs = (over: Record<string, unknown> = {}) => [
      { id: 'r1', name: 'Electricity bill', isMandatory: true, status: 'RECEIVED', processRequirementStatus: 'RECEIVED_BY_PROCESS',
        sharedWith: [{ componentName: 'Electric City Duty', assigneeName: 'Meera Shah' }, { componentName: 'Interest Subsidy', assigneeName: null }], ...over },
      { id: 'r2', name: 'Sanction letter', isMandatory: false, status: 'PENDING', processRequirementStatus: null, sharedWith: [] },
    ];
    const detail = (over: Record<string, unknown> = {}, caseOver: Record<string, unknown> = {}) => ({
      selectionId: UUID, componentName: 'Power Connection Charges', isMandatory: true, policyName: 'Atmanirbhar 2022 MSME',
      processStatus: 'NOT_STARTED', assignedAt: '2026-12-18T10:00:00.000Z',
      assignee: { id: 'u1', firstName: 'Me', lastName: 'Exec', emailHandle: 'me', eligible: true },
      case: { id: 'c1', caseNumber: 'HPX-7K2Q-91XA', company: 'GreenVolt Pvt Ltd', windowOpen: true, frozen: false, ...caseOver },
      requirements: reqs(), ...over,
    });
    beforeEach(() => {
      granted = ['process:view', 'process:requirement:annotate']; // Executive
      vi.mocked(processService.listMyComponents).mockResolvedValue(rows() as never);
    });

    it('My components: open ones first, completed ones and finished cases behind their own pill', async () => {
      renderPage();
      expect(await screen.findByText('GreenVolt Pvt Ltd')).toBeTruthy();
      expect(screen.getByText('HPX-7K2Q-91XA')).toBeTruthy();
      expect(screen.getAllByText('Atmanirbhar 2022 MSME').length).toBe(2);
      expect(screen.getByText('1 document blocked')).toBeTruthy();
      expect(screen.getByRole('button', { name: /^All open/ }).textContent).toBe('All open2');
      expect(screen.getByRole('button', { name: /^Blocked/ }).textContent).toBe('Blocked1');
      expect(screen.queryByText('Frozen Co')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^Completed/ }));
      expect(screen.getByText('Frozen Co')).toBeTruthy();
      expect(screen.queryByText('GreenVolt Pvt Ltd')).toBeNull();
    });

    describe('My pending work, with the firm’s own statuses', () => {
      const day = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
      const dated = (n: number) => ({ deadline: { proposedDate: day(n), actualDate: day(n + 5), version: 1 }, status: { name: `Status ${n}`, stage: 'CLAIM' }, claimCycle: 2, usualNext: 'Claim Approved', canChangeStatus: true });
      const work = () => [
        row('w1', dated(20), { company: 'On Track Co' }), row('w2', { canChangeStatus: true, usualNext: 'Documents' }, { company: 'No Dates Co' }), row('w3', dated(5), { company: 'Soon Co' }),
        row('w4', dated(0), { company: 'Today Co' }), row('w5', dated(-4), { company: 'Late Co' }), row('w6', { processStatus: 'NOT_STARTED', ...{ deadline: dated(1).deadline } }, { company: 'Plain Co' }),
      ];
      beforeEach(() => { vi.mocked(processService.listMyComponents).mockResolvedValue(work() as never); });
      const names = () => screen.getAllByTestId('pending-row').map(r => r.querySelector('button')!.textContent);

      it('late first, then due, then without dates, then on track; staff wait for dates and are never offered to set them', async () => {
        renderPage();
        await screen.findByText('Late Co');
        expect(names()).toEqual(['Late Co', 'Today Co', 'Plain Co', 'Soon Co', 'No Dates Co', 'On Track Co']);
        for (const [pill, n] of [['All open', 6], ['Overdue', 1], ['Due today', 1], ['Due in 7 days', 3], ['Waiting for dates', 1]]) expect(screen.getByRole('button', { name: new RegExp(`^${pill}`) }).textContent).toBe(`${pill}${n}`);
        expect(screen.queryByRole('button', { name: /Set dates/ })).toBeNull();
        const late = screen.getAllByTestId('pending-row')[0];
        for (const text of ['Overdue, 4 days late', 'Claim, cycle 2', 'Usual next: Claim Approved']) expect(late.textContent).toContain(text);
        expect(screen.getByRole('button', { name: 'Start work: Power Connection Charges, Plain Co' })).toBeTruthy(); // no status can be chosen there
        expect(screen.getByRole('button', { name: 'Change status: Power Connection Charges, Late Co' })).toBeTruthy();
        expect(screen.getByTestId('department-summary').textContent).toContain('6 open components');
        expect(screen.getByTestId('department-summary').textContent).toContain('1 overdue');
      });

      it('who gives out work can set the dates from the row', async () => {
        granted = ['process:view', 'process:assign'];
        renderPage();
        expect(await screen.findByRole('button', { name: 'Set dates: Power Connection Charges, No Dates Co' })).toBeTruthy();
        expect(screen.getAllByRole('button', { name: /^Set dates/ }).length).toBe(1);
      });

      it.each([['BLOCKED', 6], ['NOT_STARTED', 1], ['IN_PROGRESS', 5]])('a link from Overview with ?status=%s still opens its list', async (status, n) => {
        renderPage(`/process?status=${status}`);
        await screen.findAllByTestId('pending-row');
        expect(names().length).toBe(n);
      });
    });

    it('Blocked pill filters to components with blocked requirements', async () => {
      renderPage();
      await screen.findByText('GreenVolt Pvt Ltd');
      fireEvent.click(screen.getByRole('button', { name: /^Blocked/ }));
      expect(screen.getByText('GreenVolt Pvt Ltd')).toBeTruthy();
      expect(screen.queryByText('GrantWise Foods')).toBeNull();
    });

    it('search narrows rows client-side', async () => {
      renderPage();
      await screen.findByText('GreenVolt Pvt Ltd');
      fireEvent.change(screen.getByRole('textbox', { name: 'Search components' }), { target: { value: 'duty' } });
      expect(screen.queryByText('GreenVolt Pvt Ltd')).toBeNull();
      expect(screen.getByText('GrantWise Foods')).toBeTruthy();
    });

    describe('?caseId= link', () => {
      const mine = () => [
        row('s1', {}, { id: CASE_ID }), row('s2', { processStatus: 'NOT_STARTED' }, { id: CASE_ID }),
        row('s3', {}, { id: 'other', company: 'GrantWise Foods', caseNumber: 'HPX-3MZP-0QDE' }),
      ];

      it('shows only my components on that case; removing the chip shows all', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValue(mine() as never);
        renderPage(`/process?caseId=${CASE_ID}`);
        expect((await screen.findAllByText('GreenVolt Pvt Ltd')).length).toBe(2);
        expect(screen.queryByText('GrantWise Foods')).toBeNull();
        expect(screen.getByRole('button', { name: /^All open/ }).textContent).toBe('All open2');
        fireEvent.click(screen.getByRole('button', { name: 'Show all cases (now: HPX-7K2Q-91XA)' }));
        expect(await screen.findByText('GrantWise Foods')).toBeTruthy();
        expect(url()).toBe('/process');
        expect(processService.getCase).not.toHaveBeenCalled();
      });

      it.each([
        ['none of my components are on it', CASE_ID, () => [row('s3', {}, { id: 'other' })]],
        ['I have no components at all', CASE_ID, () => []],
        ['malformed id', 'not-a-uuid', mine],
      ])('%s: unavailable, with no case detail and no case request', async (_n, id, data) => {
        vi.mocked(processService.listMyComponents).mockResolvedValue(data() as never);
        renderPage(`/process?caseId=${id}`);
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/HPX-|GreenVolt|GrantWise/);
        expect(screen.queryByText(id)).toBeNull();
        expect(processService.getCase).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Show all my components' }));
        await waitFor(() => expect(screen.queryByText('This item is unavailable')).toBeNull());
      });

      it('refetches on arrival, so a just-assigned component is there', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValueOnce([row('s3', {}, { id: 'other', company: 'GrantWise Foods' })] as never);
        renderPage();
        await screen.findByText('GrantWise Foods');
        vi.mocked(processService.listMyComponents).mockResolvedValue(mine() as never);
        fireEvent.click(screen.getByText('open link'));
        expect((await screen.findAllByText('GreenVolt Pvt Ltd')).length).toBe(2);
      });

      it('opening and closing a component keeps the case filter', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValue([row(UUID, {}, { id: CASE_ID }), mine()[2]] as never);
        vi.mocked(processService.getComponent).mockResolvedValue(detail() as never);
        renderPage(`/process?caseId=${CASE_ID}`);
        fireEvent.click(await screen.findByText('GreenVolt Pvt Ltd'));
        await screen.findByText('Requirements');
        fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
        expect(url()).toBe(`/process?caseId=${CASE_ID}`);
        expect(screen.queryByText('GrantWise Foods')).toBeNull();
      });
    });

    it('zero components shows "Nothing assigned to you yet"', async () => {
      vi.mocked(processService.listMyComponents).mockResolvedValue([] as never);
      renderPage();
      expect(await screen.findByText('Nothing assigned to you yet')).toBeTruthy();
    });

    it('engine flag off shows "Component work isn\'t enabled for this organization"', async () => {
      engineOn = false;
      renderPage();
      expect(await screen.findByText("Component work isn't enabled for this organization")).toBeTruthy();
      expect(processService.listMyComponents).not.toHaveBeenCalled();
    });

    it('engine flag off: a ?component= deep link renders the unavailable state without a request', async () => {
      engineOn = false;
      renderPage(`/process?component=${UUID}`);
      expect(await screen.findByText('This item is unavailable')).toBeTruthy();
      expect(processService.getComponent).not.toHaveBeenCalled();
    });

    it('clicking a row opens the component panel', async () => {
      vi.mocked(processService.listMyComponents).mockResolvedValue([row(UUID)] as never);
      vi.mocked(processService.getComponent).mockResolvedValue(detail() as never);
      renderPage();
      fireEvent.click(await screen.findByText('GreenVolt Pvt Ltd'));
      await waitFor(() => expect(processService.getComponent).toHaveBeenCalledWith(UUID));
      expect(await screen.findByText('Requirements')).toBeTruthy();
    });

    describe('only the two dates (the old deadline rules are off)', () => {
      const deadline = { actualDate: '2020-01-29', proposedDate: '2020-01-21', version: 1 };
      it.each([['this server', {}], ['the server before it, which still sent empty holders', { holder: null, closing: null }]])('the list shows its rows and dates: %s', async (_n, extra) => {
        vi.mocked(processService.officeCalendar).mockResolvedValue(null);
        vi.mocked(processService.listMyComponents).mockResolvedValue([row('s1', { deadline, ...extra }), row('s2', { deadline: null, ...extra }, { company: 'Bare' })] as never);
        renderPage();
        expect(await screen.findByText('GreenVolt Pvt Ltd')).toBeTruthy();
        expect(screen.getByText('Bare')).toBeTruthy();
        expect(screen.getAllByText('21/01/2020').length).toBe(1);
        expect(screen.getByTestId('department-summary').textContent).toContain('1 overdue');
      });
      it('the list does not wait for an office calendar nobody needs', async () => {
        vi.mocked(processService.officeCalendar).mockClear();
        vi.mocked(processService.listMyComponents).mockResolvedValue([row('s1', { deadline })] as never);
        renderPage();
        await screen.findByText('GreenVolt Pvt Ltd');
        expect(processService.officeCalendar).not.toHaveBeenCalled();
      });
    });

    describe('deadlines on', () => {
      const calendar = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-05', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
      const hold = (over: object = {}) => ({ holderName: 'Me Exec', holding: true, byAssignee: true, answerBy: null, accepted: true, ask: null, refused: null, ...over });
      const dates = (actualDate: string, proposedDate: string | null) => ({ actualDate, proposedDate, version: 1 });
      const fresh = hold({ accepted: false, answerBy: '2027-01-05T18:30:00.000Z' });
      beforeEach(() => { vi.mocked(processService.officeCalendar).mockResolvedValue(calendar); vi.mocked(processService.acceptComponent).mockResolvedValue({} as never); });

      it('My components: the riskiest first, both dates and one note on each row', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValue([
          row('s1', { deadline: dates('2027-03-19', '2027-03-12'), holder: hold({ holding: false, byAssignee: false, holderName: 'Meera Shah' }) }, { company: 'Far' }),
          row('s2', { deadline: dates('2027-01-29', '2027-01-21'), holder: fresh }, { company: 'New' }), row('s3', { deadline: null, holder: hold() }, { company: 'Bare' }),
          row('s4', { deadline: dates('2027-01-04', '2026-12-28'), holder: hold() }, { company: 'Late' }), row('s5', { deadline: dates('2027-01-04', '2026-12-28'), holder: null, processStatus: 'COMPLETED' }, { company: 'Done' }),
        ] as never);
        renderPage();
        await screen.findByText('New for you.');
        expect(screen.getAllByText(/^(Far|New|Bare|Late|Done)$/).map(e => e.textContent)).toEqual(['Late', 'Bare', 'New', 'Far', 'Done']);
        expect(screen.getByText('New for you.').parentElement!.textContent).toBe('New for you. Press “I have it” by the end of 05/01/2027.');
        expect(screen.getByText('Meera Shah holds this now. You still do the work.')).toBeTruthy();
        expect(screen.getByTestId('department-summary').textContent).toContain('1 past the Actual Date');
      });
      it('when the office calendar does not load, it says so instead of loading for ever', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValue([row('s2', { deadline: dates('2027-01-29', '2027-01-21'), holder: fresh })] as never);
        vi.mocked(processService.officeCalendar).mockRejectedValue(new Error('No connection'));
        renderPage();
        expect((await screen.findByRole('alert')).textContent).toContain('Could not load your components');
      });
      it('"I have it" on the row: pressed without opening the panel', async () => {
        vi.mocked(processService.listMyComponents).mockResolvedValue([row('s2', { deadline: dates('2027-01-29', '2027-01-21'), holder: fresh })] as never);
        renderPage();
        fireEvent.click(await screen.findByRole('button', { name: 'I have it: Power Connection Charges, GreenVolt Pvt Ltd' }));
        await waitFor(() => expect(processService.acceptComponent).toHaveBeenCalledWith('s2'));
        expect(processService.getComponent).not.toHaveBeenCalled();
      });

      const open = async (over: object = {}) => {
        vi.mocked(processService.getComponent).mockResolvedValue(detail({ deadline: dates('2027-01-29', '2027-01-21'), holder: hold(), calendar, ...over }) as never);
        renderPage(`/process?component=${UUID}`);
        return screen.findByRole('dialog', { name: 'Component' }).then(async d => { await within(d).findByText('Our Proposed Date'); return within(d); });
      };
      it('panel: first "I have it" with both dates above it, then the work', async () => {
        const p = await open({ holder: fresh });
        expect(p.getByText('29/01/2027')).toBeTruthy();
        expect(p.queryByRole('button', { name: 'Start work' })).toBeNull();
        fireEvent.click(p.getByRole('button', { name: 'I have it' }));
        await waitFor(() => expect(processService.acceptComponent).toHaveBeenCalledWith(UUID));
      });
      it.each([[409, 'This component was changed meanwhile.'], [404, 'This component is not available.']])('"I have it" refused with %i: says so and loads again', async (status, message) => {
        const p = await open({ holder: fresh });
        vi.mocked(processService.acceptComponent).mockRejectedValueOnce({ isAxiosError: true, response: { status, data: { message } } });
        fireEvent.click(p.getByRole('button', { name: 'I have it' }));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
        await waitFor(() => expect(processService.getComponent).toHaveBeenCalledTimes(2));
      });
      it('panel: "Ask for more days" while a later day fits, a hint when none does, nothing while one is open', async () => {
        let p = await open();
        expect(p.getByRole('button', { name: 'Start work' })).toBeTruthy();
        fireEvent.click(p.getByRole('button', { name: 'Ask for more days' }));
        expect(await screen.findByText('Now 21/01/2027. The latest you can ask for is 26/01/2027.')).toBeTruthy();
        cleanup();
        p = await open({ deadline: dates('2027-01-29', '2027-01-26') });
        expect(p.queryByRole('button', { name: 'Ask for more days' })).toBeNull();
        expect(p.getByText('There is no later day to ask for: 3 safety days must stay before the Actual Date.')).toBeTruthy();
        cleanup();
        p = await open({ holder: hold({ ask: { day: '2027-01-25', reason: 'x', byName: 'Me', answererName: 'Meera Shah' } }) });
        expect(p.queryByRole('button', { name: 'Ask for more days' })).toBeNull();
        expect(p.getByText('You asked for 25/01/2027. Meera Shah has not answered yet.')).toBeTruthy();
      });
      it('panel: who must answer says what happens next, and the box goes away', async () => {
        const waits = { answerBy: '2027-01-05T18:30:00.000Z' };
        const p = await open({ holder: hold(waits), processStatus: 'IN_PROGRESS' });
        expect(p.getByText('Say what happens next by the end of 05/01/2027. A new paper counts too.')).toBeTruthy();
        expect(p.getByText(/^Any day up to 18\/01\/2027, when it becomes Due soon\.$/)).toBeTruthy();
        expect(p.getByText(/^requirements received, \d not yet$/)).toBeTruthy();
        expect(document.activeElement).not.toBe(p.getByLabelText('What happens next?')); // opening the panel must not open the keyboard of a phone
        fireEvent.change(p.getByLabelText('What happens next?'), { target: { value: 'Phone the bank' } });
        vi.mocked(processService.nextStep).mockResolvedValue({} as never);
        vi.mocked(processService.getComponent).mockResolvedValue(detail({ deadline: dates('2027-01-29', '2027-01-21'), holder: hold(), calendar }) as never);
        fireEvent.click(p.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(processService.nextStep).toHaveBeenCalledWith(UUID, 'Phone the bank', '2027-01-06'));
        await waitFor(() => expect(p.queryByLabelText('What happens next?')).toBeNull());
        expect(toast.success).toHaveBeenCalledWith('Next step saved for 06/01/2027');
      });
      it.each([
        ['nothing is asked', {}], ['somebody else holds it', { answerBy: '2027-01-05T18:30:00.000Z', holding: false, holderName: 'Meera Shah' }],
        ['"I have it" comes first', { answerBy: '2027-01-05T18:30:00.000Z', accepted: false }],
        ['the manager must answer a request', { answerBy: '2027-01-05T18:30:00.000Z', ask: { day: '2027-01-25', reason: 'x', byName: 'Me', answererName: 'Meera Shah' } }],
      ])('panel: no box when %s', async (_, over) => {
        const p = await open({ holder: hold(over) });
        expect(p.queryByLabelText('What happens next?')).toBeNull();
      });
      it('panel: "Enter filing" beside the first step; none without an Actual Date; never "Mark complete"', async () => {
        let p = await open({ holder: fresh });
        expect(p.getByRole('button', { name: 'Enter filing' }).className).toContain('btn-secondary');
        cleanup(); p = await open({ processStatus: 'IN_PROGRESS' });
        expect(p.getByRole('button', { name: 'Enter filing' }).className).toContain('btn-primary');
        expect(p.queryByRole('button', { name: 'Mark complete' })).toBeNull();
        cleanup(); p = await open({ deadline: null, processStatus: 'IN_PROGRESS' });
        expect(p.queryByRole('button', { name: /Enter filing|Mark complete/ })).toBeNull();
      });
      it('panel: filed, finished and stopped say so and have nothing to press', async () => {
        const filed = { on: '2027-01-05', number: 'GJ-1', byName: 'Me Exec', mine: true, late: false }, none = /Enter filing|Start work|Reopen|Ask for more|I have it/;
        let p = await open({ processStatus: 'IN_PROGRESS', closing: { filed, due: '2027-01-06' }, holder: hold({ holding: false, byAssignee: false, holderName: 'Meera Shah' }) });
        expect(p.getByText('You filed it. Meera Shah checks it. Filed 05/01/2027, number GJ-1.')).toBeTruthy();
        expect(p.getByText('Filed')).toBeTruthy();
        expect(p.queryByRole('button', { name: none })).toBeNull();
        cleanup(); p = await open({ processStatus: 'COMPLETED', holder: null, closing: { filed, checkedByName: 'Meera Shah', round: 1 } });
        expect(p.getByText('Filed 05/01/2027, number GJ-1. Checked by Meera Shah.')).toBeTruthy();
        expect(p.queryByRole('button', { name: none })).toBeNull();
        cleanup(); p = await open({ holder: null, closing: { stopped: { reason: 'Withdrew', agreedByName: 'Anand', late: false }, round: 1 } });
        expect(p.getByText('Stopped. Withdrew')).toBeTruthy();
        expect(p.queryByRole('button', { name: none })).toBeNull();
        cleanup(); p = await open({ holder: null, closing: { stopped: { reason: null, agreedByName: 'Anand', late: false }, round: 1 } });
        expect(p.getByText('Stopped.')).toBeTruthy();
      });
      it('panel: asked to agree to a stop, that answer comes first; the own filing is never offered to check', async () => {
        const until = '2027-01-05T18:30:00.000Z';
        let p = await open({ holder: hold({ answerBy: until }), closing: { stopAsked: { reason: 'Withdrew', byName: 'Anand Joshi', answererName: 'Me Exec', myTurn: true } } });
        expect(p.getByRole('button', { name: 'Answer request' })).toBeTruthy();
        expect(p.queryByLabelText('What happens next?')).toBeNull();
        cleanup(); p = await open({ processStatus: 'IN_PROGRESS', holder: hold(), closing: { filed: { on: '2027-01-05', number: 'GJ-1', byName: 'Me Exec', mine: true, late: false } } });
        expect(p.queryByRole('button', { name: 'Check filing' })).toBeNull();
        expect(p.getByText(/^You filed it\. Somebody else has to check it\./)).toBeTruthy();
      });
      it('panel: a refusal shows its reason; no history and no manager’s word for staff', async () => {
        const p = await open({ holder: hold({ refused: 'Visit the bank' }) });
        expect(p.getByText('No more days.').parentElement!.textContent).toBe('No more days. Visit the bank');
        expect(p.queryByRole('button', { name: /History/ })).toBeNull();
      });
    });

    describe('component panel', () => {
      const open = async (d: unknown) => {
        vi.mocked(processService.getComponent).mockResolvedValue(d as never);
        renderPage(`/process?component=${UUID}`);
        await screen.findByText('Requirements');
      };

      it('?component=<uuid> opens the panel', async () => {
        await open(detail());
        expect(processService.getComponent).toHaveBeenCalledWith(UUID);
        expect(screen.getByText('Atmanirbhar 2022 MSME · GreenVolt Pvt Ltd · HPX-7K2Q-91XA')).toBeTruthy();
        expect(screen.getByText('Assigned to you · since 18/12/2026')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Open case' })).toBeNull();
      });

      it('a requirement with a stored file can be opened and saved; one without offers neither', async () => {
        const [first, ...rest] = reqs();
        await open(detail({ requirements: [{ ...first, file: { id: 'f1', uploadedAt: '2026-12-20T10:00:00.000Z' } }, ...rest.map(r => ({ ...r, file: null }))] }));
        const tab = vi.spyOn(window, 'open').mockReturnValue(null);
        const views = screen.getAllByRole('button', { name: /^View / });
        expect(views.length).toBe(1);
        expect(screen.getAllByRole('button', { name: /^Download / }).length).toBe(1);
        fireEvent.click(views[0]);
        expect(tab).toHaveBeenCalledWith('/documents/process-file/f1/preview', '_blank', 'noopener');
        tab.mockRestore();
      });

      it('Start work → componentAction(start)', async () => {
        await open(detail());
        fireEvent.click(screen.getByRole('button', { name: 'Start work' }));
        await waitFor(() => expect(processService.componentAction).toHaveBeenCalledWith(UUID, 'start'));
      });

      it.each([
        ['status change', () => { vi.mocked(processService.componentAction).mockRejectedValueOnce({ response: { status: 404 } }); fireEvent.click(screen.getByRole('button', { name: 'Start work' })); }],
        ['annotation', () => { vi.mocked(processService.annotateRequirement).mockRejectedValueOnce({ response: { status: 404 } }); fireEvent.change(screen.getAllByRole('combobox', { name: 'Process status' })[1], { target: { value: 'BLOCKED' } }); }],
      ])('a refused %s reloads the component, so one reassigned away stops looking editable', async (_what, act) => {
        await open(detail());
        vi.mocked(processService.getComponent).mockRejectedValue({ response: { status: 404 } });
        act();
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
      });

      it('a save that never reached the server keeps the panel as it was', async () => {
        await open(detail());
        vi.mocked(processService.componentAction).mockRejectedValueOnce(new Error('Network Error'));
        fireEvent.click(screen.getByRole('button', { name: 'Start work' }));
        await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Network Error'));
        expect(processService.getComponent).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Start work' })).toBeTruthy();
      });

      it('in progress shows Mark complete with the not-received hint', async () => {
        await open(detail({ processStatus: 'IN_PROGRESS' }));
        expect(screen.getByRole('button', { name: 'Mark complete' })).toBeTruthy();
        expect(screen.getByText('1 requirement not yet received')).toBeTruthy();
      });

      it('Mark complete asks first, and names the result', async () => {
        vi.mocked(processService.statusChoices).mockResolvedValue({ status: null, statusId: null, version: 0, usualNextId: null, options: [], last: null, missing: 1, today: { proposedDate: null, actualDate: null, daysLate: null } });
        await open(detail({ processStatus: 'IN_PROGRESS' }));
        fireEvent.click(screen.getByRole('button', { name: 'Mark complete' }));
        expect((await screen.findByText(/The result is recorded/)).textContent).toContain('no dates.');
        const win = screen.getByRole('dialog', { name: 'Mark complete?' });
        expect(processService.componentAction).not.toHaveBeenCalled();
        fireEvent.click(within(win).getByRole('button', { name: 'Mark complete' }));
        await waitFor(() => expect(processService.componentAction).toHaveBeenCalledWith(UUID, 'complete', expect.any(Number)));
      });

      it('history and the reversal of a cycle are for managers', async () => {
        const second = detail({ processStatus: 'IN_PROGRESS', status: { name: 'Claim Documents', stage: 'CLAIM' }, claimCycle: 2, canChangeStatus: true });
        await open(second);
        expect(screen.queryByRole('button', { name: /Reverse|Set dates/ })).toBeNull();
        expect(screen.queryByRole('heading', { name: 'History' })).toBeNull();
        expect(processService.componentHistory).not.toHaveBeenCalled();
        cleanup();
        granted = ['process:view', 'process:assign', 'process:case:view-all'];
        await open(second);
        expect(screen.getByRole('button', { name: 'Reverse the start of cycle 2' })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Set dates' })).toBeTruthy();
        expect(await screen.findByRole('heading', { name: 'History' })).toBeTruthy();
      });

      it('completed component shows Reopen', async () => {
        await open(detail({ processStatus: 'COMPLETED' }));
        fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
        await waitFor(() => expect(processService.componentAction).toHaveBeenCalledWith(UUID, 'reopen'));
      });

      it('shared line names the other component and assignee', async () => {
        await open(detail());
        expect(screen.getByText('Shared with Electric City Duty (Meera Shah), Interest Subsidy (Unassigned) — a change here applies to all of them')).toBeTruthy();
      });

      it('annotating a requirement calls annotateRequirement with the case id', async () => {
        await open(detail());
        fireEvent.change(screen.getAllByRole('combobox', { name: 'Process status' })[1], { target: { value: 'BLOCKED' } });
        await waitFor(() => expect(processService.annotateRequirement).toHaveBeenCalledWith('c1', 'r2', 'BLOCKED'));
      });

      it('frozen: no status button, read-only labels', async () => {
        await open(detail({ processStatus: 'IN_PROGRESS' }, { frozen: true }));
        expect(screen.getByText('Process complete — this component is read-only.')).toBeTruthy();
        expect(screen.queryByRole('button', { name: /^(Start work|Mark complete|Reopen)$/ })).toBeNull();
        expect(screen.queryByRole('combobox', { name: 'Process status' })).toBeNull();
        expect(screen.getAllByText('Received').length).toBeGreaterThan(1); // doc chip + Process label
      });

      it('view-all viewer who is not the assignee gets the button and Open case', async () => {
        granted = ['process:view', 'process:case:view-all'];
        await open(detail({ assignee: null }));
        expect(screen.getByRole('button', { name: 'Start work' })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Open case' }));
        await waitFor(() => expect(processService.getCase).toHaveBeenCalledWith('c1'));
        expect(screen.queryByText('Requirements')).toBeNull();
      });

      it('non-assignee without view-all gets no status button', async () => {
        await open(detail({ assignee: { id: 'u2', firstName: 'X', lastName: 'Y', emailHandle: 'x', eligible: true } }));
        expect(screen.queryByRole('button', { name: 'Start work' })).toBeNull();
        expect(screen.queryByText(/^Assigned to you/)).toBeNull();
      });
    });

    describe('unavailable state', () => {
      it('?component=not-a-uuid shows "This item is unavailable" and never calls getComponent', async () => {
        renderPage('/process?component=not-a-uuid');
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
        expect(screen.getByText('It may have been reassigned, or you may not have access.')).toBeTruthy();
        expect(screen.queryByText('not-a-uuid')).toBeNull();
        expect(processService.getComponent).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Back to my components' }));
        await waitFor(() => expect(screen.queryByText('This item is unavailable')).toBeNull());
      });

      it('getComponent 404 shows the same unavailable state', async () => {
        vi.mocked(processService.getComponent).mockRejectedValue({ response: { status: 404 } });
        renderPage('/process?component=0b6f6c2e-1111-4222-8333-444455556666');
        expect(await screen.findByText('This item is unavailable')).toBeTruthy();
        expect(processService.getComponent).toHaveBeenCalledTimes(1);
      });
    });
  });
});
