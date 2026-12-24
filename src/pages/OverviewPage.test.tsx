import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverviewPage } from './OverviewPage';
import { get } from '../auth/services/api';
import { leadService } from '../services/lead.service';
import { leadActivityService } from '../services/lead-activity.service';
import { documentationService } from '../services/documentation.service';
import { processService } from '../services/process.service';
import { toast } from '../components/notifications/notify';
import type { ClientLineData } from '../hooks/useClientLine';

let granted: string[] = [];
vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ permissions: { can: (p: string) => granted.includes(p) } }),
}));
vi.mock('../auth/services/api', async (orig) => ({ ...(await orig<object>()), get: vi.fn() }));
vi.mock('../components/notifications/notify', () => ({ toast: { error: vi.fn() } }));
vi.mock('../services/lead.service', () => ({ leadService: { stageCounts: vi.fn() } }));
vi.mock('../services/lead-activity.service', () => ({ leadActivityService: { markComplete: vi.fn(), create: vi.fn() } }));
vi.mock('../services/documentation.service', () => ({ documentationService: { getDashboardKPIs: vi.fn(), completeActivity: vi.fn() } }));
vi.mock('../services/process.service', async (orig) => ({
  ...(await orig<object>()),
  processService: { getDashboard: vi.fn(), listMyComponents: vi.fn(), completeActivity: vi.fn() },
}));

const SALES = {
  pipelineValue: 1250000, activeDeals: 4, dealsWithoutValue: 1, wonCount: 3, lostCount: 1, winRate: 75,
  avgVelocityDays: 12.5, currency: 'INR', pipelineByStage: [{ stage: 'NEW', count: 4, value: 1250000 }],
};
const DOCS = { activeCases: 6, readyCases: 2, pendingProcessReview: 3, returnedToDocumentation: 1, overdueStages: 0, atRiskStages: 0 };
const QUEUE = { incoming: 5, processing: 7, completed: 2, returned: 1, overdue: 4 };

const client = (id: string, dept: string, stage: string, late = 0, next: object | null = null, value = 0) =>
  ({ id, name: `Client ${id}`, dept, stage, caseId: dept === 'Sales' ? null : `case-${id}`, late, next, value });
const item = (id: string | null, clientId: string, dept: string, daysLate: number, needsDate = false) => ({
  id, dept, clientId, caseId: dept === 'Sales' ? null : `case-${clientId}`, name: `Client ${clientId}`, subject: `Call ${clientId}`,
  due: '2026-12-01T00:00:00.000Z', dateOnly: true, daysLate, needsDate,
});
const LINE = {
  departments: ['Sales', 'Documentation', 'Process'], total: 4, late: 3, valueLate: 0, groups: [], nextUp: null,
  clients: [client('a', 'Sales', 'NEW'), client('b', 'Sales', 'FOLLOW_UP', 23), client('c', 'Documentation', 'ACTIVE', 9), client('d', 'Process', 'TRANSFERRED_TO_PROCESS', 2)],
  overdue: { total: 3, items: [item('t-b', 'b', 'Sales', 23, true), item('t-c', 'c', 'Documentation', 9), item('t-d', 'd', 'Process', 2)] },
} as unknown as ClientLineData;
const EMPTY = { ...LINE, total: 0, late: 0, valueLate: 0, clients: [], overdue: { total: 0, items: [] } } as ClientLineData;

let line: ClientLineData | Error;
let metrics: object | Error;
const VIEW = ['opportunity:view', 'lead:view', 'doc:view', 'process:view', 'process:case:view-all'];
const ADMIN = [...VIEW, 'lead:edit', 'doc:edit', 'process:activity:write', 'lead:create'];

let path = '';
const Where = () => { const l = useLocation(); path = l.pathname + l.search; return null; };
function renderPage(permissions: string[]) {
  granted = permissions;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><OverviewPage /><Where /></MemoryRouter></QueryClientProvider>);
}
const asked = () => vi.mocked(get).mock.calls.map(c => c[0]);
const headline = () => screen.getByRole('heading', { level: 1 }).textContent;
const figure = (section: string, title: string) => {
  const el = within(screen.getByRole('region', { name: section })).getByText(title).closest('a')!;
  return { text: el.textContent, href: el.getAttribute('href') };
};
const RICH = {
  ...LINE, valueLate: 1000000,
  clients: [client('a', 'Sales', 'NEW', 0, null, 250000), client('b', 'Sales', 'FOLLOW_UP', 23, null, 1000000), LINE.clients[2], LINE.clients[3]],
} as ClientLineData;
const settled = () => waitFor(() => expect(document.querySelector('[aria-busy=true]')).toBeNull());
const attention = () => within(screen.getByRole('region', { name: 'Needs attention' }));
const rows = () => attention().queryAllByRole('listitem').map(li => li.textContent!.match(/Client (\w)/)![1]);
const deepest = () => Math.max(...document.querySelector('.line-curve')!.getAttribute('d')!.split(/[ML]/).filter(Boolean).map(p => +p.split(' ')[1])) - 88;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 9, 30) });
  vi.clearAllMocks();
  sessionStorage.setItem('hpx:line-settled', '1');
  line = LINE; metrics = SALES;
  vi.mocked(get).mockImplementation(async (url: string) => {
    const r = url.endsWith('/line') ? line : metrics;
    if (r instanceof Error) throw r;
    return r as never;
  });
  vi.mocked(leadService.stageCounts).mockResolvedValue({ NEW: 1, FOLLOW_UP: 10 } as any);
  vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue(DOCS as any);
  vi.mocked(processService.getDashboard).mockResolvedValue(QUEUE as any);
  vi.mocked(processService.listMyComponents).mockResolvedValue([]);
});

afterEach(() => { vi.useRealTimers(); });

describe('what shows follows permissions', () => {
  it('admin sees all twelve figures and the stage counts, each linked to its list', async () => {
    renderPage(ADMIN);
    await settled();
    expect(figure('Sales', 'Pipeline value')).toEqual({ text: expect.stringContaining('₹12,50,000'), href: '/leads?deal=open' });
    expect(figure('Sales', 'Active deals')).toEqual({ text: expect.stringContaining('4'), href: '/leads?deal=open' });
    expect(figure('Sales', 'Win rate')).toEqual({ text: expect.stringContaining('75%'), href: '/leads?deal=closed' });
    expect(figure('Sales', 'Average velocity')).toEqual({ text: expect.stringContaining('12.5 days'), href: '/leads?deal=won' });
    expect(screen.getByText('1 deal has no value').getAttribute('href')).toBe('/leads?deal=no_value');
    const doc = { 'Active cases': ['6', 'ACTIVE'], Ready: ['2', 'DOCUMENTATION_READY'], 'With Process': ['3', 'PENDING_PROCESS_REVIEW'], 'Returned by Process': ['1', 'RETURNED_TO_DOCUMENTATION'] };
    for (const [t, [n, s]] of Object.entries(doc)) expect(figure('Documentation', t)).toEqual({ text: n + t, href: `/documentation?status=${s}` });
    const proc = { Incoming: ['5', 'incoming'], 'In progress': ['7', 'processing'], Returned: ['1', 'returned'], 'Past the case deadline': ['4', 'overdue'] };
    for (const [t, [n, s]] of Object.entries(proc)) expect(figure('Process', t)).toEqual({ text: expect.stringContaining(n + t), href: `/process?status=${s}` });
    expect(asked().sort()).toEqual(['/api/v1/dashboard/line', '/api/v1/dashboard/metrics']); // each asked once
    const stages = within(screen.getByRole('region', { name: 'Leads by stage' }));
    expect(stages.getByText('11 total')).toBeTruthy();
    expect(stages.getAllByRole('link').map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Follow-Up 10', '/leads?stage=FOLLOW_UP'], ['New 1', '/leads?stage=NEW']]);
  });

  it('a Documentation role never asks for sales figures and sees no money', async () => {
    const { container } = renderPage(['doc:view']);
    await settled();
    expect(asked()).toEqual(['/api/v1/dashboard/line']);
    expect(leadService.stageCounts).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('₹');
    expect(headline()).toBe('Good morning.Client b has waited 23 days.');
  });

  it('a Process Executive counts own components, not the queue', async () => {
    vi.mocked(processService.listMyComponents).mockResolvedValue([
      { processStatus: 'IN_PROGRESS', requirementStatuses: ['BLOCKED'] }, { processStatus: 'COMPLETED', requirementStatuses: [] },
    ] as any);
    renderPage(['process:view']);
    await settled();
    expect(processService.getDashboard).not.toHaveBeenCalled();
    expect(figure('Process', 'Blocked')).toEqual({ text: '1Blocked', href: '/process?status=BLOCKED' });
  });

  it('figures without any client list: the sentence comes from the figures and no client is asked for', async () => {
    renderPage(['opportunity:view']);
    await waitFor(() => expect(headline()).toBe('Good morning. Your active pipeline is currently sitting at ₹12,50,000.'));
    expect(asked()).not.toContain('/api/v1/dashboard/line');
  });

  it('a role with none of the permissions gets a next step and no request', async () => {
    renderPage([]);
    expect(await screen.findByText(/Ask your administrator/)).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });

  it('without edit rights there is no Done', async () => {
    renderPage(VIEW);
    await settled();
    expect(rows()).toEqual(['b', 'c', 'd']);
    expect(attention().queryByRole('button', { name: /^Done/ })).toBeNull();
  });
});

describe('the sentence is true', () => {
  it('names the longest wait and opens that record', async () => {
    renderPage(ADMIN);
    await waitFor(() => expect(headline()).toBe('Good morning. Your active pipeline is currently sitting at ₹12,50,000.Client b has waited 23 days.'));
    expect(screen.getByRole('link', { name: 'Open client' }).getAttribute('href')).toBe('/leads?leadId=b');
    expect(screen.getByText('The follow-up was due 01/12/2026. 2 more are overdue.')).toBeTruthy();
  });

  it('with nothing overdue it names the next follow-up; with none planned or no clients it says so', async () => {
    const next = client('n', 'Documentation', 'ACTIVE', 0, { subject: 'Call', due: '2036-01-09T00:00:00.000Z', dateOnly: true });
    line = { ...EMPTY, total: 1, clients: [next], nextUp: next } as any;
    const a = renderPage(ADMIN);
    await waitFor(() => expect(headline()).toMatch(/Client n is next, due on 09\/01\/2036\.$/));
    expect(screen.getByRole('link', { name: 'Open client' }).getAttribute('href')).toBe('/documentation?caseId=case-n');
    expect(deepest()).toBe(0);
    a.unmount();
    line = { ...EMPTY, total: 2, clients: [client('a', 'Sales', 'NEW'), client('e', 'Sales', 'NEW')] } as any;
    const b = renderPage(ADMIN);
    await waitFor(() => expect(headline()).toMatch(/No follow-up is planned for your 2 clients\.$/));
    b.unmount();
    line = EMPTY; metrics = { ...SALES, pipelineValue: 0, activeDeals: 0, dealsWithoutValue: 0 };
    renderPage(ADMIN);
    await waitFor(() => expect(headline()).toBe('Good morning. Your active pipeline is empty.'));
    expect(await screen.findByRole('link', { name: 'Go to Sales' })).toBeTruthy();
  });

  it.each([
    [{ pipelineValue: 0, dealsWithoutValue: 4 }, 'No values yet', 'Good morning. Your active pipeline is currently sitting at 4 deals.'],
    [{ pipelineValue: 0, activeDeals: 0, dealsWithoutValue: 0 }, 'No open deals', 'Good morning. Your active pipeline is empty.'],
  ])('never shows ₹0 for a missing value (%o)', async (change, shown, sentence) => {
    metrics = { ...SALES, ...change };
    const { container } = renderPage(['opportunity:view']);
    await waitFor(() => expect(headline()).toBe(sentence));
    expect(figure('Sales', 'Pipeline value').text).toContain(shown);
    expect(container.textContent).not.toContain('₹0');
  });

  it('keeps "nothing closed yet" apart from a real 0%', async () => {
    metrics = { ...SALES, wonCount: 0, lostCount: 0, winRate: null, avgVelocityDays: null };
    const a = renderPage(['opportunity:view']);
    await settled();
    expect(screen.getAllByText('No closed deals yet')).toHaveLength(2);
    a.unmount();
    metrics = { ...SALES, wonCount: 0, lostCount: 2, winRate: 0, avgVelocityDays: null };
    renderPage(['opportunity:view']);
    await settled();
    expect(figure('Sales', 'Win rate').text).toContain('0%');
    expect(figure('Sales', 'Average velocity').text).toContain('No won deals yet');
  });
});

describe('the line', () => {
  it('is one tab stop: arrows move client by client, Enter opens the client', async () => {
    renderPage(ADMIN);
    await settled();
    const box = screen.getByRole('listbox');
    expect(document.querySelectorAll('.client-line [tabindex="0"], .client-line a, .client-line button')).toHaveLength(1);
    fireEvent.keyDown(box, { key: 'End' });
    expect(screen.getByRole('option').textContent).toBe('Client d. Process, In progress. 2 days late. Nothing planned');
    fireEvent.keyDown(box, { key: 'ArrowLeft' });
    expect(box.getAttribute('aria-activedescendant')).toBe('line-c');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(path).toBe('/documentation?caseId=case-c');
  });

  it('has a text list of every client, groups included', async () => {
    line = { ...LINE, total: 340, groups: [{ dept: 'Sales', stage: 'FOLLOW_UP', at: 2, count: 336, late: 4, weight: 6 }] } as any;
    renderPage(ADMIN);
    await settled();
    expect(within(screen.getByRole('list', { name: 'Clients on the line' })).getAllByRole('listitem').map(l => l.textContent!.split('.')[0]))
      .toEqual(['Client a', 'Client b', '336 clients', 'Client c', 'Client d']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Home' });
    ['ArrowRight', 'ArrowRight', 'Enter'].forEach(key => fireEvent.keyDown(screen.getByRole('listbox'), { key }));
    expect(path).toBe('/leads?stage=FOLLOW_UP');
  });
});

describe('the money on the line', () => {
  const pressed = () => within(screen.getByRole('group', { name: 'What the line shows' })).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);
  const money = () => document.querySelectorAll('.line-mark.is-money').length;

  it('pressing the amount weighs the line by value; pressing the days goes back', async () => {
    line = RICH;
    renderPage(ADMIN);
    await settled();
    expect(screen.getByText('₹10,00,000', { selector: '.overview-next *' }).parentElement!.textContent).toBe('₹10,00,000 of the pipeline is with late clients.');
    expect([pressed(), money(), document.querySelectorAll('.line-mark.is-late').length]).toEqual([['Waiting'], 0, 3]);
    expect(attention().getAllByRole('link').map(a => a.querySelector('.is-money')?.textContent)).toEqual(['₹10,00,000', undefined, undefined]);
    const waiting = deepest();
    fireEvent.click(screen.getByRole('button', { name: '₹12,50,000' }));
    expect([pressed(), money(), document.querySelectorAll('.line-mark.is-late').length]).toEqual([['Value'], 2, 0]);
    expect(document.querySelector('.line-first')!.textContent).toBe('Client b ₹10,00,000');
    await waitFor(() => expect(Math.abs(deepest() - waiting)).toBeGreaterThan(1), { timeout: 2000 });
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Home' });
    expect(screen.getByRole('option').textContent).toBe('Client a. Sales, New. ₹2,50,000. On time. Nothing planned');
    fireEvent.click(screen.getByRole('button', { name: '23 days' }));
    expect([pressed(), money()]).toEqual([['Waiting'], 0]);
  });

  it('offers no switch while no deal has a value, and links to the deals that need one', async () => {
    metrics = { ...SALES, pipelineValue: 0, dealsWithoutValue: 4 };
    renderPage(ADMIN);
    await settled();
    expect(screen.queryByRole('group', { name: 'What the line shows' })).toBeNull();
    expect(screen.queryByRole('button', { name: '23 days' })).toBeNull();
    expect(screen.getByText(/deals have no value yet/).textContent).toBe('The 4 deals have no value yet. Add values');
    expect(screen.getByRole('link', { name: 'Add values' }).getAttribute('href')).toBe('/leads?deal=no_value');
  });

  it('a finished follow-up takes its money off the late total', async () => {
    line = RICH;
    vi.mocked(leadActivityService.markComplete).mockResolvedValue({} as any);
    renderPage(ADMIN);
    await settled();
    fireEvent.click(attention().getByRole('button', { name: /^Done: Client b/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    await waitFor(() => expect(screen.queryByText(/of the pipeline is with late clients/)).toBeNull());
  });
});

describe('Done', () => {
  const done = (id: string) => fireEvent.click(attention().getByRole('button', { name: new RegExp(`^Done: Client ${id}`) }));

  it('takes the row away at once and lightens the line, before the server answers', async () => {
    vi.mocked(documentationService.completeActivity).mockReturnValue(new Promise(() => {}));
    renderPage(ADMIN);
    await settled();
    const before = deepest();
    done('c');
    expect(rows()).toEqual(['b', 'd']);
    expect(documentationService.completeActivity).toHaveBeenCalledWith('t-c', undefined);
    await waitFor(() => expect(deepest()).toBeLessThan(before * 0.95), { timeout: 2000 });
  });

  it('a failed save brings back the row and the line, and leaves another save alone', async () => {
    let fail!: (e: Error) => void;
    vi.mocked(documentationService.completeActivity).mockReturnValue(new Promise((_, r) => { fail = r; }));
    vi.mocked(processService.completeActivity).mockReturnValue(new Promise(() => {}));
    renderPage(ADMIN);
    await settled();
    done('c'); done('d');
    expect(rows()).toEqual(['b']);
    fail(new Error('boom'));
    await waitFor(() => expect(rows()).toEqual(['b', 'c']));
    expect(toast.error).toHaveBeenCalledWith('The follow-up with Client c was not saved. It is back on the list.');
  });

  it('a Sales follow-up asks for the next date first', async () => {
    vi.mocked(leadActivityService.markComplete).mockResolvedValue({} as any);
    renderPage(ADMIN);
    await settled();
    done('b');
    expect(rows()).toEqual(['b', 'c', 'd']);
    expect(leadActivityService.markComplete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'In a week' }));
    expect(rows()).toEqual(['c', 'd']);
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(Date.now() + 7 * 86_400_000);
    expect(leadActivityService.markComplete).toHaveBeenCalledWith('t-b', { nextFollowUp: day });
    await waitFor(() => expect(headline()).toMatch(/Client c has waited 9 days\.$/));
  });

  it('a follow-up date without a task is replaced by a new follow-up', async () => {
    line = { ...LINE, overdue: { total: 1, items: [item(null, 'b', 'Sales', 23, true)] } } as any;
    vi.mocked(leadActivityService.create).mockResolvedValue({} as any);
    renderPage(ADMIN);
    await settled();
    done('b');
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    expect(leadActivityService.create).toHaveBeenCalledWith(expect.objectContaining({ leadId: 'b', type: 'FOLLOW_UP_SCHEDULED', scheduledAt: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }));
  });
});

describe('failures stay in their section', () => {
  it('one failed section keeps the others, and Retry recovers it', async () => {
    metrics = new Error('boom');
    renderPage(ADMIN);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('We could not load the Sales figures'));
    expect(figure('Documentation', 'Active cases').text).toContain('6');
    metrics = SALES;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(figure('Sales', 'Active deals').text).toContain('4'));
  });

  it('a failed line keeps the figures', async () => {
    line = new Error('boom');
    renderPage(ADMIN);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('your clients and overdue follow-ups'));
    await waitFor(() => expect(figure('Sales', 'Active deals').text).toContain('4'));
  });
});
