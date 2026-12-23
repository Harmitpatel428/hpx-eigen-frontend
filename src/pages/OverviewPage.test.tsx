import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverviewPage } from './OverviewPage';
import { get } from '../auth/services/api';
import { leadService } from '../services/lead.service';
import { leadActivityService } from '../services/lead-activity.service';
import { documentationService } from '../services/documentation.service';
import { processService } from '../services/process.service';

let granted: string[] = [];
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (p: string) => granted.includes(p) } }),
}));
vi.mock('../auth/services/api', async (orig) => ({ ...(await orig<object>()), get: vi.fn() }));
vi.mock('../services/lead.service', () => ({ leadService: { stageCounts: vi.fn() } }));
vi.mock('../services/lead-activity.service', () => ({ leadActivityService: { findAll: vi.fn() } }));
vi.mock('../services/documentation.service', () => ({ documentationService: { getDashboardKPIs: vi.fn(), listActivities: vi.fn() } }));
vi.mock('../services/process.service', async (orig) => ({
  ...(await orig<object>()),
  processService: { getDashboard: vi.fn(), listMyComponents: vi.fn(), listGlobalActivities: vi.fn() },
}));

// recharts needs ResizeObserver, absent in jsdom.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const SALES = {
  pipelineValue: 1250000, activeDeals: 4, dealsWithoutValue: 1, wonCount: 3, lostCount: 1, winRate: 75,
  avgVelocityDays: 12.5, currency: 'INR', pipelineByStage: [{ stage: 'NEW', count: 4, value: 1250000 }],
};
const DOCS = { activeCases: 6, readyCases: 2, pendingProcessReview: 3, returnedToDocumentation: 1, overdueStages: 0, atRiskStages: 0 };
const QUEUE = { incoming: 5, processing: 7, completed: 2, returned: 1, overdue: 4 };
const empty = { data: [], total: 0, page: 1, pageSize: 5 };
const activity = (id: string, scheduledAt: string, extra = {}) => ({ id, subject: `Call ${id}`, scheduledAt, ...extra });

const ADMIN = ['opportunity:view', 'lead:view', 'doc:view', 'process:view', 'process:case:view-all'];

function renderPage(permissions: string[]) {
  granted = permissions;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><OverviewPage /></MemoryRouter></QueryClientProvider>);
}
const card = (section: string, title: string) => {
  const el = within(screen.getByRole('region', { name: section })).getByText(title).closest('a')!;
  return { text: el.textContent, href: el.getAttribute('href') };
};
const settled = () => waitFor(() => {
  expect(screen.getByText(/^Good (morning|afternoon|evening)/)).toBeTruthy();
  expect(document.querySelector('.animate-pulse')).toBeNull();
});

// The sections are lazy; load them first so a slow import is not mistaken for a slow page.
beforeAll(() => Promise.all([
  import('../components/dashboard/SalesDashboard'), import('../components/dashboard/DocumentationDashboard'), import('../components/dashboard/ProcessDashboard'),
]), 60_000);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(get).mockResolvedValue(SALES as any);
  vi.mocked(leadService.stageCounts).mockResolvedValue({} as any);
  vi.mocked(leadActivityService.findAll).mockResolvedValue(empty as any);
  vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue(DOCS as any);
  vi.mocked(documentationService.listActivities).mockResolvedValue(empty as any);
  vi.mocked(processService.getDashboard).mockResolvedValue(QUEUE as any);
  vi.mocked(processService.listMyComponents).mockResolvedValue([]);
  vi.mocked(processService.listGlobalActivities).mockResolvedValue(empty as any);
});

describe('OverviewPage — sections follow permissions', () => {
  it('admin sees every section, one heading, and each card links to its list', async () => {
    renderPage(ADMIN);
    await settled();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(card('Sales', 'Pipeline Value')).toEqual({ text: expect.stringContaining('₹12,50,000'), href: '/leads?deal=open' });
    expect(card('Sales', 'Active Deals').href).toBe('/leads?deal=open');
    expect(card('Sales', 'Win Rate')).toEqual({ text: expect.stringContaining('75%'), href: '/leads?deal=closed' });
    expect(card('Sales', 'Avg Velocity')).toEqual({ text: expect.stringContaining('12.5 days'), href: '/leads?deal=won' });
    expect(screen.getByText('1 deal has no value').getAttribute('href')).toBe('/leads?deal=no_value');
    expect(card('Documentation', 'Returned by Process').href).toBe('/documentation?status=RETURNED_TO_DOCUMENTATION');
    expect(card('Process', 'Overdue')).toEqual({ text: expect.stringContaining('4'), href: '/process?status=overdue' });
  });

  it('a Documentation role never asks for sales figures and sees no money', async () => {
    const { container } = renderPage(['doc:view']);
    await settled();
    expect(get).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('₹');
    expect(card('Documentation', 'Active cases').text).toContain('6');
  });

  it('a Process Executive counts own components, not the queue', async () => {
    vi.mocked(processService.listMyComponents).mockResolvedValue([
      { processStatus: 'IN_PROGRESS', requirementStatuses: ['BLOCKED'] }, { processStatus: 'COMPLETED', requirementStatuses: [] },
    ] as any);
    const { container } = renderPage(['process:view']);
    await settled();
    expect(processService.getDashboard).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(card('Process', 'Blocked')).toEqual({ text: expect.stringContaining('1'), href: '/process?status=BLOCKED' });
    expect(container.textContent).not.toContain('₹');
  });

  it('a role with none of the permissions gets a next step and no request', async () => {
    renderPage([]);
    expect(await screen.findByText(/Ask your administrator/)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('OverviewPage — unknown is not zero', () => {
  it('shows "No closed deals yet" when nothing has closed', async () => {
    vi.mocked(get).mockResolvedValue({ ...SALES, wonCount: 0, lostCount: 0, winRate: null, avgVelocityDays: null } as any);
    renderPage(['opportunity:view']);
    await settled();
    expect(screen.getAllByText('No closed deals yet')).toHaveLength(2);
  });

  it('shows a real 0% when deals closed and none were won', async () => {
    vi.mocked(get).mockResolvedValue({ ...SALES, wonCount: 0, lostCount: 2, winRate: 0, avgVelocityDays: null } as any);
    renderPage(['opportunity:view']);
    await settled();
    expect(card('Sales', 'Win Rate').text).toContain('0%');
    expect(card('Sales', 'Avg Velocity').text).toContain('No won deals yet');
  });

  it('keeps the pipeline sentence at ₹0, and says when that is because values are missing', async () => {
    vi.mocked(get).mockResolvedValue({ ...SALES, pipelineValue: 0, dealsWithoutValue: 4 } as any);
    renderPage(['opportunity:view']);
    await settled();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good \w+\. Your active pipeline is currently sitting at ₹0\.$/);
    expect(card('Sales', 'Pipeline Value').text).toContain('No values yet');
    expect(screen.getByText('4 deals have no value')).toBeTruthy();
  });

  it('keeps the pipeline sentence when there are no deals at all', async () => {
    vi.mocked(get).mockResolvedValue({ ...SALES, pipelineValue: 0, activeDeals: 0, dealsWithoutValue: 0, pipelineByStage: [] } as any);
    renderPage(['opportunity:view']);
    await settled();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Your active pipeline is currently sitting at ₹0.');
  });
});

describe('OverviewPage — failures stay in their section', () => {
  it('one failed section keeps the others, and Retry recovers it', async () => {
    vi.mocked(get).mockRejectedValueOnce(new Error('boom'));
    renderPage(ADMIN);
    await settled();
    expect(screen.getByRole('alert').textContent).toContain('We could not load the Sales figures');
    expect(card('Documentation', 'Active cases').text).toContain('6');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(card('Sales', 'Active Deals').text).toContain('4'));
  });

  it('asks for stage counts without waiting for the sales figures', async () => {
    vi.mocked(get).mockReturnValue(new Promise(() => {}));
    renderPage(['opportunity:view', 'lead:view']);
    await waitFor(() => expect(leadService.stageCounts).toHaveBeenCalledTimes(1));
  });
});

describe('Needs attention', () => {
  it('merges departments, oldest five first, and says how many there are', async () => {
    vi.mocked(leadActivityService.findAll).mockResolvedValue({ ...empty, total: 9, data: [
      activity('s1', '2026-12-01T00:00:00Z', { lead: { company: 'Acme' } }), activity('s2', '2026-12-03T00:00:00Z'), activity('s3', '2026-12-05T00:00:00Z'),
    ] } as any);
    vi.mocked(documentationService.listActivities).mockResolvedValue({ ...empty, total: 2, data: [
      activity('d1', '2026-12-02T00:00:00Z', { caseId: 'c1' }), activity('d2', '2026-12-06T00:00:00Z', { caseId: 'c2' }),
    ] } as any);
    vi.mocked(processService.listGlobalActivities).mockResolvedValue({ ...empty, total: 1, data: [
      activity('p1', '2026-12-04T00:00:00Z', { case: { id: 'c3', caseNumber: 'C-3' } }),
    ] } as any);
    renderPage(ADMIN);
    await settled();
    const list = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(list).getAllByRole('listitem').map(li => li.textContent!.match(/Call (\w\d)/)![1])).toEqual(['s1', 'd1', 's2', 'p1', 's3']);
    expect(within(list).getByText('Oldest 5 of 12 overdue follow-ups')).toBeTruthy();
    expect(within(list).getByText('C-3').closest('a')!.getAttribute('href')).toBe('/process?caseId=c3');
  });

  it('names the list that failed and still shows the rest', async () => {
    vi.mocked(documentationService.listActivities).mockRejectedValue(new Error('boom'));
    vi.mocked(leadActivityService.findAll).mockResolvedValue({ ...empty, total: 1, data: [activity('s1', '2026-12-01T00:00:00Z')] } as any);
    renderPage(ADMIN);
    await settled();
    const list = screen.getByRole('region', { name: 'Needs attention' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByRole('alert').textContent).toContain('Documentation');
  });
});
