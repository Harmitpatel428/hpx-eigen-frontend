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
import type { JourneyData, Step } from '../domain/timetable';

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

// The section of components has tests of its own, ProcessComponents.test; here the firm has none.
vi.mock('../services/component-board.service', async (orig) => ({ ...(await orig<object>()), boardService: { board: vi.fn(async () => ({ oldLists: true })) } }));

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
/** Client c was won 20 days ago after 20 days, client d 60 days ago after 20; client e was lost. */
const JOURNEYS: JourneyData = {
  now: '2026-12-24T04:00:00.000Z', days: 90, named: null, journeys: [
    { id: 'a', name: 'Client a', value: 250000, created: 3, path: [[3, 'NEW']] },
    { id: 'b', name: 'Client b', value: 1000000, created: 50, path: [[50, 'NEW'], [44, 'FOLLOW_UP']] },
    { id: 'c', name: 'Client c', caseId: 'case-c', caseNumber: 'HPX-AAAA-0001', created: 40, won: 20, path: [[40, 'NEW'], [37, 'FOLLOW_UP'], [24, 'QUALIFIED'], [20, 'ACTIVE']] },
    { id: 'd', name: 'Client d', caseId: 'case-d', caseNumber: 'V4UB-AAAA-0002', created: 80, won: 60, path: [[80, 'NEW'], [60, 'ACTIVE'], [30, 'PENDING_PROCESS_REVIEW'], [25, 'TRANSFERRED_TO_PROCESS']] },
    { id: 'e', name: 'Client e', created: 30, lost: 1, path: [[30, 'NEW'], [10, 'DISQUALIFIED']] },
  ],
};
const EMPTY = { ...LINE, total: 0, late: 0, valueLate: 0, clients: [], overdue: { total: 0, items: [] } } as ClientLineData;

let line: ClientLineData | Error;
let metrics: object | Error;
let journeys: JourneyData | Error;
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
const board = () => within(screen.getByRole('region', { name: 'The last 90 days' }));
/** A figure above the timetable, and a station beside it. */
const figure = (title: string) => { const el = board().getByText(title).parentElement!; return { text: el.textContent, href: el.querySelector('a')!.getAttribute('href') }; };
const station = (label: string) => { const el = board().getByText(label, { selector: '.tt-station' }).closest('a')!; return { text: el.textContent!.trim(), href: el.getAttribute('href') }; };
const counts = () => Object.fromEntries([...document.querySelectorAll('.tt-stations li')].map(l => [l.querySelector('.tt-station')!.textContent, l.querySelector('.tt-count')!.textContent]));
const lineBox = () => screen.getByRole('listbox', { name: /^Clients in order of stage/ });
const journeyBox = () => screen.getByRole('listbox', { name: /^Journeys/ });
const drawn = () => waitFor(() => expect(journeyBox()).toBeTruthy());
const RICH = {
  ...LINE, valueLate: 1000000,
  clients: [client('a', 'Sales', 'NEW', 0, null, 250000), client('b', 'Sales', 'FOLLOW_UP', 23, null, 1000000), LINE.clients[2], LINE.clients[3]],
} as ClientLineData;
/** The timetable is drawn right after the headline and the line. */
const settled = () => waitFor(() => expect(document.querySelector('[aria-busy=true], .timetable[hidden]')).toBeNull());
const attention = () => within(screen.getByRole('region', { name: 'Needs attention' }));
const rows = () => attention().queryAllByRole('listitem').map(li => li.textContent!.match(/Client (\w)/)![1]);
const deepest = () => Math.max(...document.querySelector('.line-curve')!.getAttribute('d')!.split(/[ML]/).filter(Boolean).map(p => +p.split(' ')[1])) - 88;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 9, 30) });
  vi.clearAllMocks();
  sessionStorage.setItem('hpx:line-settled', '1');
  line = LINE; metrics = SALES; journeys = JOURNEYS;
  vi.mocked(get).mockImplementation(async (url: string) => {
    const r = url.endsWith('/line') ? line : url.endsWith('/journeys') ? journeys : metrics;
    if (r instanceof Error) throw r;
    return r as never;
  });
  vi.mocked(leadService.stageCounts).mockResolvedValue({ NEW: 1, FOLLOW_UP: 10 } as any);
  vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue(DOCS as any);
  vi.mocked(processService.getDashboard).mockResolvedValue(QUEUE as any);
  vi.mocked(processService.listMyComponents).mockResolvedValue([]);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('what shows follows permissions', () => {
  it('admin sees every figure and station once, each linked to its list', async () => {
    renderPage(ADMIN);
    await settled();
    expect(figure('Pipeline value')).toEqual({ text: expect.stringContaining('₹12,50,000'), href: '/leads?deal=no_value' });
    expect(board().getByRole('link', { name: '1 deal has no value' })).toBeTruthy();
    expect(figure('Active deals')).toEqual({ text: expect.stringContaining('4'), href: '/leads?deal=open' });
    expect(figure('Win rate')).toEqual({ text: expect.stringContaining('75%'), href: '/leads?deal=closed' });
    expect(figure('Average velocity')).toEqual({ text: expect.stringContaining('12.5 days'), href: '/leads?deal=won' });
    expect(station('New')).toEqual({ text: '4 New ₹12,50,000', href: '/leads?deal=open&stage=NEW' });
    // Leads already handed over keep their stage: more leads than open deals.
    expect(board().getByRole('link', { name: 'All 11 leads' }).parentElement!.textContent).toBe('All 11 leads, 10 Follow-Up (0 open)');
    expect(board().getByRole('link', { name: 'All 11 leads' }).getAttribute('href')).toBe('/leads');
    expect(board().getByRole('link', { name: '10 Follow-Up' }).getAttribute('href')).toBe('/leads?stage=FOLLOW_UP');
    expect(station('Active')).toEqual({ text: '6 Active', href: '/documentation?status=ACTIVE' });
    expect(station('Ready')).toEqual({ text: '2 Ready', href: '/documentation?status=DOCUMENTATION_READY' });
    expect(station('In progress')).toEqual({ text: '7 In progress', href: '/process?status=processing' });
    expect(station('Completed')).toEqual({ text: '2 Completed', href: '/process?status=completed' });
    expect(board().getByRole('link', { name: '4 past the case deadline' }).getAttribute('href')).toBe('/process?status=overdue');
    // The two pairs of captions count the same cases: each is one station, with the wider department's count and list.
    expect(station('Waiting for Process')).toEqual({ text: '5 Waiting for Process', href: '/process?status=incoming' });
    expect(station('Returned by Process')).toEqual({ text: '1 Returned by Process', href: '/documentation?status=RETURNED_TO_DOCUMENTATION' });
    await drawn();
    expect(asked().sort()).toEqual(['/api/v1/dashboard/journeys', '/api/v1/dashboard/line', '/api/v1/dashboard/metrics']); // each asked once
  });

  it('a Documentation role never asks for sales figures and sees no money', async () => {
    const { container } = renderPage(['doc:view']);
    await settled();
    await waitFor(() => expect(asked()).toEqual(['/api/v1/dashboard/line', '/api/v1/dashboard/journeys']));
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
    expect(board().getByRole('link', { name: '1 blocked' }).getAttribute('href')).toBe('/process?status=BLOCKED');
  });

  it('writes thousands the same way in every count', async () => {
    metrics = { ...SALES, wonCount: 1240, lostCount: 1100 };
    vi.mocked(documentationService.getDashboardKPIs).mockResolvedValue({ ...DOCS, overdueStages: 1234, atRiskStages: 1050 } as any);
    renderPage(ADMIN);
    await settled();
    expect(figure('Win rate').text).toContain('1,240 won, 1,100 lost in 90 days');
    expect(board().getByRole('link', { name: '1,234 stages late, 1,050 at risk' })).toBeTruthy();
  });

  it.each([
    [{ QUALIFIED: 5 }, 'All 6 leads, 5 Qualified (0 open)'],
    [{ QUALIFIED: 5, CONVERTED: 5 }, '11 leads, 5 Qualified, 5 Converted'],
    [{ FOLLOW_UP: 5, QUALIFIED: 5, CONVERTED: 5 }, '16 leads, 5 Follow-Up, 5 Qualified, 5 Converted'],
  ])('on desktop the Sales note names every link: %o', async (more, text) => {
    vi.mocked(leadService.stageCounts).mockResolvedValue({ NEW: 1, ...more } as any);
    renderPage(ADMIN);
    await settled();
    const sales = document.querySelector('.tt-dept')!;
    expect([sales.querySelector('span')!.textContent, sales.querySelectorAll('a').length]).toEqual([text, 1 + Object.keys(more).length]);
  });

  it.each([
    [27, 15, 4, 'All 27 leads, 15 Qualified (4 open)'],
    [444, 44, 4, 'All 444 leads, 44 Qualified (4 open)'], // 36 characters
    [444, 444, 4, '444 leads, 444 Qualified'], // 37
    [1466, 1104, 4, '1,466 leads, 1,104 Qualified'],
  ])('on desktop the Sales note says how many are still open, and is shortened before a figure can be cut: %i leads, %i, %i', async (total, qualified, open, text) => {
    metrics = { ...SALES, pipelineByStage: [{ stage: 'NEW', count: total - qualified, value: 0 }, { stage: 'QUALIFIED', count: open, value: 0 }] };
    vi.mocked(leadService.stageCounts).mockResolvedValue({ NEW: total - qualified, QUALIFIED: qualified } as any);
    renderPage(ADMIN);
    await settled();
    expect(document.querySelector('.tt-dept > span')!.textContent).toBe(text);
    expect(station('Qualified').text).toBe(`${open} Qualified`);
  });

  it.each([[1, 2], [2, 1]])('on desktop a header is as high as its note was laid out, and a font that comes later moves nothing: %i lines, then %i', async (lines, later) => {
    const laidOut = (n: number) => vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.textContent!.startsWith('100 leads') ? 20 * n : 20; });
    const heads = () => [...document.querySelectorAll<HTMLElement>('.tt-dept')].map(h => h.style.height);
    let answer!: (j: JourneyData) => void;
    journeys = new Promise(r => { answer = r; }) as any;
    metrics = { ...SALES, pipelineByStage: [{ stage: 'NEW', count: 82, value: 0 }] };
    vi.mocked(leadService.stageCounts).mockResolvedValue({ NEW: 82, QUALIFIED: 15, CONVERTED: 3 } as any);
    laidOut(lines);
    renderPage(ADMIN);
    await settled();
    expect(document.querySelector('.tt-dept > span')!.textContent).toBe('100 leads, 15 Qualified, 3 Converted');
    expect(heads()).toEqual([`${20 * lines}px`, '20px', '20px']);
    laidOut(later);
    answer(JOURNEYS);
    await drawn();
    expect(heads()).toEqual([`${20 * lines}px`, '20px', '20px']);
  });

  it.each([
    ['', 88], ['QUALIFIED', 88], ['QUALIFIED CONVERTED', 128], ['FOLLOW_UP QUALIFIED CONVERTED', 168], ['CALL_BACK_REQUESTED QUALIFIED', 148], // that name takes a line more
  ])('on a phone the Sales note has room for a finger on every link, from the first moment its rows show: %s', async (stages, height) => {
    const more = stages.split(' ').filter(Boolean);
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    let answer!: (by: any) => void;
    vi.mocked(leadService.stageCounts).mockReturnValue(new Promise(r => { answer = r; }));
    renderPage(ADMIN);
    await waitFor(() => expect(figure('Win rate').text).toContain('75%'));
    expect(document.querySelector('.tt-dept')).toBeNull();
    answer({ NEW: 1, ...Object.fromEntries(more.map(s => [s, 5])) });
    await settled();
    const sales = document.querySelector<HTMLElement>('.tt-dept')!;
    expect([sales.querySelectorAll('a').length, sales.style.height]).toEqual([1 + more.length, `${height}px`]);
  });

  it('figures without any client list: the sentence comes from the figures and no client is asked for', async () => {
    renderPage(['opportunity:view']);
    await waitFor(() => expect(headline()).toBe('Good morning. Your active pipeline is currently sitting at ₹12,50,000.'));
    expect(asked()).toEqual(['/api/v1/dashboard/metrics']);
    expect(station('New').text).toBe('4 New ₹12,50,000');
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
    expect(figure('Pipeline value').text).toContain(shown);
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
    expect(figure('Win rate').text).toContain('0%');
    expect(figure('Average velocity').text).toContain('No won deals yet');
  });
});

describe('the line', () => {
  it('is one tab stop: arrows move client by client, Enter opens the client', async () => {
    renderPage(ADMIN);
    await settled();
    const box = lineBox();
    expect(document.querySelectorAll('.client-line [tabindex="0"], .client-line a, .client-line button')).toHaveLength(1);
    fireEvent.keyDown(box, { key: 'End' });
    expect(within(box).getByRole('option').textContent).toBe('Client d. Process, In progress. 2 days late. Nothing planned');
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
    ['Home', 'ArrowRight', 'ArrowRight', 'Enter'].forEach(key => fireEvent.keyDown(lineBox(), { key }));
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
    fireEvent.click(within(screen.getByRole('heading', { level: 1 })).getByRole('button', { name: '₹12,50,000' }));
    expect([pressed(), money(), document.querySelectorAll('.line-mark.is-late').length]).toEqual([['Value'], 2, 0]);
    expect(document.querySelector('.line-first')!.textContent).toBe('Client b ₹10,00,000');
    await waitFor(() => expect(Math.abs(deepest() - waiting)).toBeGreaterThan(1), { timeout: 2000 });
    fireEvent.keyDown(lineBox(), { key: 'Home' });
    expect(within(lineBox()).getByRole('option').textContent).toBe('Client a. Sales, New. ₹2,50,000. On time. Nothing planned');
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
    fireEvent.click(attention().getByRole('button', { name: /^Mark Done: Client b/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }));
    await waitFor(() => expect(screen.queryByText(/of the pipeline is with late clients/)).toBeNull());
  });
});

describe('Done', () => {
  const done = (id: string) => fireEvent.click(attention().getByRole('button', { name: new RegExp(`^Mark Done: Client ${id}`) }));

  it('takes the row away at once and lightens the line, before the server answers', async () => {
    let answer!: () => void; // every save ends: one left open would still count as running in the next test
    vi.mocked(documentationService.completeActivity).mockReturnValue(new Promise(r => { answer = r as () => void; }));
    renderPage(ADMIN);
    await settled();
    const before = deepest();
    done('c');
    expect(rows()).toEqual(['b', 'd']);
    expect(documentationService.completeActivity).toHaveBeenCalledWith('t-c', undefined);
    await waitFor(() => expect(deepest()).toBeLessThan(before * 0.95), { timeout: 2000 });
    answer();
  });

  it('a failed save brings back the row and the line, and leaves another save alone', async () => {
    let fail!: (e: Error) => void, answer!: () => void;
    vi.mocked(documentationService.completeActivity).mockReturnValue(new Promise((_, r) => { fail = r; }));
    vi.mocked(processService.completeActivity).mockReturnValue(new Promise(r => { answer = r as () => void; }));
    renderPage(ADMIN);
    await settled();
    done('c'); done('d');
    expect(rows()).toEqual(['b']);
    fail(new Error('boom'));
    await waitFor(() => expect(rows()).toEqual(['b', 'c']));
    expect(toast.error).toHaveBeenCalledWith('The follow-up with Client c was not saved. It is back on the list.');
    answer();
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

describe('the timetable', () => {
  const story = () => document.querySelector('.tt-story')!.textContent;
  const mode = () => document.querySelector('.timetable')!.getAttribute('data-mode');
  const lines = (kind: string) => [...document.querySelectorAll<SVGPathElement>(`.tt-lines.is-${kind} > path:not([class*="is-now"], .is-undated, .is-back, .is-end)`)];

  it('draws one line per client and tells each journey in a table', async () => {
    renderPage(ADMIN);
    await drawn();
    expect(['open', 'won', 'lost', 'case'].map(k => lines(k).length)).toEqual([2, 2, 1, 0]);
    expect(within(screen.getByRole('table', { name: 'Each client over the last 90 days' })).getAllByRole('row').map(r => r.textContent)).toEqual([
      'ClientNowJourney', 'Client aNewNew for 3 days so far.', 'Client bFollow-UpNew for 6 days, Follow-Up for 44 days so far.',
      'Client cActiveNew for 3 days, Follow-Up for 13 days, Qualified for 4 days, Documentation for 20 days so far. Won in 20 days.',
      'Client dIn progressNew for 20 days, Documentation for 30 days, Waiting for Process for 5 days, Process for 25 days so far. Won in 20 days.',
      'Client eDisqualifiedNew for 20 days, disqualified 10 days ago.',
    ]);
  });

  it('says which clients the table holds when not all have a name', async () => {
    journeys = { ...JOURNEYS, named: 1, journeys: [JOURNEYS.journeys[0], { path: [[30, 'NEW']] }, { path: [[20, 'NEW']] }] };
    renderPage(ADMIN);
    await drawn();
    expect(within(screen.getByRole('table', { name: /^1 of 3 clients, those marked .* over the last 90 days$/ })).getAllByRole('row')).toHaveLength(2);
  });

  it('says on the drawing what happened, and which move has no date', async () => {
    const late = (id: string, path: JourneyData['journeys'][number]['path']) => ({ id, name: `Client ${id}`, caseId: `case-${id}`, created: path[0][0], won: path[1][0], path });
    journeys = { ...JOURNEYS, journeys: [...JOURNEYS.journeys,
      late('f', [[85, 'NEW'], [70, 'ACTIVE'], [50, 'PENDING_PROCESS_REVIEW'], [35, 'RETURNED_TO_DOCUMENTATION']]),
      late('g', [[88, 'NEW'], [75, 'ACTIVE'], [45, 'CLOSED']]), late('h', [[70, 'NEW'], [50, 'ACTIVE'], [0, 'DOCUMENTATION_READY', 1]]),
      late('i', [[84, 'NEW'], [66, 'ACTIVE'], [55, 'TRANSFERRED_TO_PROCESS'], [15, 'COMPLETED']]), late('j', [[82, 'NEW'], [62, 'ACTIVE'], [2, 'QUALIFIED']])] };
    renderPage(ADMIN);
    await drawn();
    expect([...new Set([...document.querySelectorAll('.tt-name')].map(t => t.textContent))].sort())
      .toEqual(['closed', 'completed', 'date not recorded', 'lost', 'returned by Process', 'returned to Sales', 'won']);
  });

  it('the figures work the drawing: thickness by value, closed deals only, one shared start', async () => {
    renderPage(ADMIN);
    await drawn();
    const press = (name: string) => fireEvent.click(board().getByRole('button', { name }));
    press('₹12,50,000');
    expect([mode(), lines('open').map(l => l.style.strokeWidth)]).toEqual(['value', ['4.5', '12']]);
    press('75%');
    expect(mode()).toBe('closed');
    expect([...document.querySelectorAll('.tt-name')].map(t => t.textContent).sort()).toEqual(['Client c, won', 'Client d, won', 'Client e, lost']);
    press('12.5 days');
    expect(mode()).toBe('velocity');
    expect(lines('won').map(l => l.getAttribute('d')!.split('L').at(-1)!.startsWith('0 '))).toEqual([true, true]);
    expect(board().getByText('12.5 days on average')).toBeTruthy();
    press('12.5 days');
    expect(mode()).toBe('all');
  });

  it('names the quickest and the slowest win; one between them says its days', async () => {
    const won = (id: string, created: number, at: number) => ({ id, name: `Client ${id}`, caseId: `case-${id}`, created, won: at, path: [[created, 'NEW'], [at, 'ACTIVE']] as Step[] });
    journeys = { ...JOURNEYS, journeys: [won('q', 15, 10), won('m', 40, 20), won('s', 70, 30)] };
    renderPage(ADMIN);
    await drawn();
    fireEvent.click(board().getByRole('button', { name: '12.5 days' }));
    expect([...document.querySelectorAll('.tt-name:not(.is-average)')].map(t => t.textContent).sort()).toEqual(['20 days', 'Client q, 5 days', 'Client s, 40 days']);
  });

  it('lets only the ends speak past six lengths, clear of the dots that say nothing', async () => {
    const won = (name: string, length: number) => ({ id: name, name, caseId: `case-${name}`, created: length + 10, won: 10, path: [[length + 10, 'NEW'], [10, 'ACTIVE']] as Step[] });
    journeys = { ...JOURNEYS, journeys: [won('Client q', 30), ...[31, 32, 33, 34, 35, 36].map(n => won(`Client ${n}`, n)), won('Nirmal Pharma Works', 50), won('Vayu Textile Works', 50)] };
    renderPage(ADMIN);
    await drawn();
    fireEvent.click(board().getByRole('button', { name: '12.5 days' }));
    // The quickest stands left of its dot: the six others are to its right. The slowest two have room for one name.
    expect([...document.querySelectorAll('.tt-name:not(.is-average)')].map(t => [t.textContent, t.getAttribute('text-anchor')]).sort())
      .toEqual([['Client q, 30 days', 'end'], ['Nirmal Pharma Works +1, 50 days', 'start']]);
  });

  it('keeps words off the dots where other cases arrived', async () => {
    const kase = (id: string, path: Step[]) => ({ id, name: `Client ${id}`, caseId: `case-${id}`, created: path[0][0], won: path[1][0], path });
    journeys = { ...JOURNEYS, journeys: [kase('f', [[80, 'NEW'], [60, 'ACTIVE'], [50, 'WITH_PROCESS'], [30, 'CLOSED']]), kase('g', [[70, 'NEW'], [66, 'ACTIVE'], [27, 'WITH_PROCESS']])] };
    renderPage(['doc:view']);
    await drawn();
    // Client g was accepted by Process three days after f was closed: right of f's mark, so the word goes left.
    expect(board().getByText('closed').getAttribute('text-anchor')).toBe('end');
  });

  it('Rewind counts who stood where that day, dims what is only known for today, and keeps the day until told otherwise', async () => {
    renderPage(ADMIN);
    await drawn();
    const now = counts(), slider = screen.getByRole('slider', { name: 'Day shown' });
    expect([slider.getAttribute('aria-valuetext')!.startsWith('Today. '), figure('Active deals').text]).toEqual([true, '4Active dealsSee open deals']);
    ['PageDown', 'PageDown', 'PageDown', 'ArrowLeft'].forEach(key => fireEvent.keyDown(slider, { key }));
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^02\/12\/2026\. /);
    // 22 days ago c was still Qualified, e still New, a not yet a client.
    expect(counts()).toEqual({ ...now, New: '4', Qualified: '1', Active: '5', Disqualified: '0' });
    expect(document.querySelector('.tt-figures')!.className).toContain('is-past');
    expect(document.querySelectorAll('.tt-stations li a')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Back to today' }));
    expect(counts()).toEqual(now);
  });

  it('on a narrow screen a swipe goes back in time, the scroll of a window that just got wider does not', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(232);
    renderPage(ADMIN);
    await settled();
    await waitFor(() => expect(document.querySelectorAll('.tt-lines path').length).toBeGreaterThan(0));
    const plot = document.querySelector('.tt-plot')!, past = () => screen.queryByRole('button', { name: 'Back to today' });
    plot.scrollLeft = 0;
    // The browser pushes the drawing to its start before the page hears that the width changed.
    width.mockReturnValue(900);
    fireEvent.scroll(plot);
    expect(past()).toBeNull();
    width.mockReturnValue(232);
    fireEvent.scroll(plot);
    expect(past()).toBeTruthy();
  });

  it('a Sales role sees its wins of 90 days, and no made-up number of them on an earlier day', async () => {
    journeys = { ...JOURNEYS, journeys: [JOURNEYS.journeys[0], { id: 'c', name: 'Client c', created: 40, won: 20, path: [[40, 'NEW'], [20, 'WON']] }] };
    renderPage(['opportunity:view', 'lead:view']);
    await drawn();
    expect(counts()).toMatchObject({ New: '4', 'Won in 90 days': '3' });
    const slider = screen.getByRole('slider', { name: 'Day shown' });
    fireEvent.keyDown(slider, { key: 'PageDown' });
    expect(counts()).toMatchObject({ New: '3', 'Won in 90 days': '' });
    expect(slider.getAttribute('aria-valuetext')).not.toContain('Won');
  });

  it('a client picked on either drawing lights up on both', async () => {
    renderPage(ADMIN);
    await drawn();
    fireEvent.keyDown(journeyBox(), { key: 'End' });
    const option = within(journeyBox()).getByRole('option');
    expect([option.getAttribute('aria-posinset'), option.getAttribute('aria-setsize')]).toEqual(['5', '5']);
    expect(story()).toBe('Client d: New for 20 days, Documentation for 30 days, Waiting for Process for 5 days, Process for 25 days so far. Won in 20 days.');
    const at = (i: number) => document.querySelectorAll('.line-mark')[i].getAttribute('cx');
    expect(document.querySelector('.line-ring')!.getAttribute('cx')).toBe(at(3));
    fireEvent.keyDown(journeyBox(), { key: ' ' });
    expect(screen.getAllByRole('link', { name: 'Open client' }).at(-1)!.getAttribute('href')).toBe('/process?caseId=case-d');
    fireEvent.keyDown(lineBox(), { key: 'Home' });
    expect(story()).toMatch(/^Client a: New for 3 days so far\./);
    fireEvent.keyDown(lineBox(), { key: 'Escape' });
    expect(story()).toMatch(/^Client d: /); // still pinned
  });

  it('a Case ID lights its journey whatever letters are in front, and Open case opens it as before', async () => {
    renderPage(ADMIN);
    await drawn();
    const box = screen.getByLabelText('Open a case in the Client Portal');
    fireEvent.change(box, { target: { value: 'hpx-aaaa-0002' } });
    expect(screen.getByText('Lit below')).toBeTruthy();
    expect(story()).toMatch(/^Client d: /);
    fireEvent.change(box, { target: { value: 'HPX-ZZZZ-0009' } });
    expect(screen.getByText('Not drawn below')).toBeTruthy();
    expect(document.querySelector('.tt-pick')).toBeNull();
    // The portal is a page of its own, so the browser loads it: /client-portal?id=HPX-ZZZZ-0009
    const form = box.closest('form')!;
    expect([form.getAttribute('action'), form.method, box.getAttribute('name'), (box as HTMLInputElement).value]).toEqual(['/client-portal', 'get', 'id', 'HPX-ZZZZ-0009']);
    expect(fireEvent.submit(form)).toBe(true);
    fireEvent.change(box, { target: { value: 'HPX-ZZ' } });
    expect((screen.getByRole('button', { name: 'Open case' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('without a client there is a first step instead of an empty drawing', async () => {
    line = EMPTY; journeys = { ...JOURNEYS, journeys: [] };
    renderPage(ADMIN);
    expect(await screen.findByText('A line starts here with your first client')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
  });
});

describe('failures stay in their section', () => {
  it('one failed section keeps the others, and Retry recovers it', async () => {
    metrics = new Error('boom');
    renderPage(ADMIN);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load the Sales figures'));
    expect(station('Active').text).toContain('6');
    metrics = SALES;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(figure('Active deals').text).toContain('4'));
  });

  it('while a failed section is asked again, the rows, links and lines of the others stay', async () => {
    vi.mocked(documentationService.getDashboardKPIs).mockRejectedValueOnce(new Error('boom')).mockReturnValueOnce(new Promise(() => {}));
    renderPage(ADMIN);
    await drawn();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(station('New').text).toContain('4');
    expect(station('In progress').text).toContain('7');
    expect(journeyBox()).toBeTruthy();
  });

  it('claims no open deals in the Sales note while nobody knows how many there are', async () => {
    metrics = new Error('boom'); line = new Error('boom');
    vi.mocked(leadService.stageCounts).mockResolvedValue({ FOLLOW_UP: 10 } as any);
    renderPage(ADMIN);
    expect((await screen.findByRole('link', { name: 'All 10 leads' })).parentElement!.textContent).toBe('All 10 leads, 10 Follow-Up');
  });

  it('a failed history keeps the counts, and Retry draws the lines', async () => {
    journeys = new Error('boom');
    renderPage(ADMIN);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Could not load how each client moved'));
    expect(station('Active').text).toContain('6');
    journeys = JOURNEYS;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await drawn();
  });

  it('a failed line keeps the figures', async () => {
    line = new Error('boom');
    renderPage(ADMIN);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('your clients and overdue follow-ups'));
    await waitFor(() => expect(figure('Active deals').text).toContain('4'));
  });
});
