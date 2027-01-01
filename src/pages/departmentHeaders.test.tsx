/** The Documentation and Process headers: one name and one sentence on every tab, and figures that are never made up. Sales: LeadsPage.header.test. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentationPage } from './DocumentationPage';
import { ProcessQueuePage } from './ProcessQueuePage';
import { api } from '../services/api';

let seesAll = true;
vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: (s: string) => seesAll || !s.endsWith('view-all'), canAny: () => true } }) }));
vi.mock('../hooks/useCaseFields', async original => ({ ...await original<object>(), useCaseEngineSettings: () => ({ data: { caseOperationsEngineEnabled: true } }) }));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const get = vi.mocked(api.get);

const NUMBERS = { n: 9, notOver: 8, waiting: 1, open: 7, late: 1, today: 1, week: 2, undated: 1, nobody: 1, blocked: 0, done: 1, recent: 1 };
const BOARD = { rows: [], total: 0, components: 0, cases: 0, groups: {}, page: 1, pageSize: 50, counts: NUMBERS, filters: [] };
let fail: string[], answers: Record<string, unknown>;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
  seesAll = true; fail = [];
  answers = {
    '/documentation/activities/counts': { overdue: 3, dueToday: 2, upcoming: true },
    '/process/activities/counts': { overdue: 2, dueToday: 1, upcoming: true, mine: 4, mineOverdue: true },
    '/documentation/dashboard': { totalCases: 86, activeCases: 52 },
    '/cases/incoming': [{ id: '1' }, { id: '2' }],
    '/process/dashboard': { incoming: 3, processing: 21, completed: 34, returned: 2, overdue: 0 },
    '/process/reports': { timeInProcess: { medianDays: 11, sampleCount: 9 }, completedInWindow: 14, blockedRequirements: 6, blockedCases: 2 },
    '/process/components': BOARD,
  };
  get.mockImplementation((async (url: string) => {
    if (fail.some(f => url.includes(f))) throw new Error('Network Error');
    const hit = Object.keys(answers).find(k => url.includes(k));
    return { data: hit ? { data: answers[hit] } : { data: [], total: 0 } };
  }) as never);
});
afterEach(cleanup);

const open = (Page: React.ComponentType) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>,
);
const sentence = () => screen.getByTestId('department-summary').textContent;
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const pill = (name: RegExp) => screen.getByRole('button', { name });
const asked = (part: string) => get.mock.calls.some(([url]) => String(url).includes(part));

describe('Documentation', () => {
  const all = '86 cases · 2 incoming · 3 overdue · 2 due today';
  it('keeps the name and the sentence on both tabs, and only the main button changes', async () => {
    open(DocumentationPage);
    await waitFor(() => expect(sentence()).toBe(all));
    expect(pill(/^New Case$/)).toBeTruthy();
    fireEvent.click(tab(/Activities/));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Documentation');
    expect(sentence()).toBe(all);
    expect(screen.queryByRole('button', { name: 'New Case' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Schedule' })).toBeTruthy();
  });
  it('opens the most urgent list when the tab is lit, with each figure on its own list', async () => {
    open(DocumentationPage);
    await screen.findByLabelText('has overdue work');
    fireEvent.click(tab(/Activities/));
    expect(pill(/^Overdue/).getAttribute('aria-pressed')).toBe('true');
    expect(within(pill(/^Overdue/)).getByText('3').className).toContain('sh-late');
    expect(within(pill(/^Due Today/)).getByText('2').className).not.toContain('sh-late');
    expect(within(pill(/^Upcoming/)).getByLabelText('has work')).toBeTruthy();
  });
  it('leaves out what did not load, and never writes 0 for it', async () => {
    fail = ['/activities/counts', '/cases/incoming'];
    open(DocumentationPage);
    await waitFor(() => expect(sentence()).toBe('86 cases'));
    cleanup();
    fail = ['/documentation/dashboard', '/activities/counts', '/cases/incoming'];
    open(DocumentationPage);
    expect(sentence()).toBe('Loading…');
    await waitFor(() => expect(sentence()).toBe('Not loaded'));
  });
});

describe('Process', () => {
  const all = '60 cases · 3 incoming · 9 components · 1 overdue · 2 tasks overdue · 1 due today';
  it('keeps the name and the sentence on the tabs of today; Tracking has its own', async () => {
    open(ProcessQueuePage);
    await waitFor(() => expect(sentence()).toBe(all));
    for (const t of [/My components/, /Activities/, /Cases/]) {
      fireEvent.click(tab(t));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Process');
      expect(sentence()).toBe(all);
      expect(!!screen.queryByRole('button', { name: 'Schedule' })).toBe(String(t) === '/Activities/');
    }
    fireEvent.click(tab(/Tracking/));
    expect(sentence()).toBe('7 open components · 1 overdue · 2 due in 7 days');
  });
  it('shows each number once: on its pill, also when it is 0, and the last 30 days in one line', async () => {
    open(ProcessQueuePage);
    await waitFor(() => expect(pill(/^Processing/).textContent).toBe('Processing21'));
    expect(screen.getAllByRole('button', { name: /^Overdue/ }).map(b => b.textContent)).toEqual(['Overdue cases0', 'Overdue1']); // of cases, of components
    expect(screen.getAllByText('21').length).toBe(1);
    expect((await screen.findByText(/^Last 30 days/)).textContent).toBe('Last 30 days: 11 days typical time · 14 completed · 2 blocked cases · 6 blocked requirements');
  });
  it('puts a figure on every activity list but All, which has none', async () => {
    open(ProcessQueuePage);
    await screen.findByLabelText('has overdue work');
    fireEvent.click(tab(/Activities/));
    expect(pill(/^All$/).querySelector('span')).toBeNull();
    expect(within(pill(/^Mine/)).getByText('4').className).toContain('sh-late');
  });
  it('for staff who see only their own work: no tabs, their own sentence, and nothing else is asked for', async () => {
    seesAll = false;
    open(ProcessQueuePage);
    await waitFor(() => expect(sentence()).toBe('8 open components · 1 overdue · 1 due today'));
    expect(screen.queryByRole('tablist')).toBeNull();
    for (const part of ['/process/dashboard', '/process/cases', '/activities']) expect(asked(part)).toBe(false);
  });
  it('says so when the case numbers did not load', async () => {
    fail = ['/process/dashboard'];
    open(ProcessQueuePage);
    await waitFor(() => expect(sentence()).toBe('Not loaded · 9 components · 1 overdue · 2 tasks overdue · 1 due today'));
    expect(pill(/^Incoming/).textContent).toBe('Incoming');
  });
});

it.each([['Documentation', DocumentationPage, '/documentation/cases'], ['Process', ProcessQueuePage, '/process/components']] as const)('%s asks for the figures only once its list has arrived', async (_n, Page, list) => {
  let arrive!: () => void;
  const usual = get.getMockImplementation()!;
  get.mockImplementation(((url: string, c: never) => url.includes(list) ? new Promise(done => { arrive = () => done({ data: { data: list.includes('process') ? BOARD : [], total: 0 } } as never); }) : usual(url, c)) as never);
  open(Page as React.ComponentType);
  await waitFor(() => expect(sentence()).toMatch(/^\d+ cases/));
  expect(asked('/activities/counts')).toBe(false);
  arrive();
  await waitFor(() => expect(asked('/activities/counts')).toBe(true));
});
