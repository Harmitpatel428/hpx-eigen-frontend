/** The Sales header: one name, one sentence and one main button on both tabs, and figures that are never made up. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadsPage } from './LeadsPage';
import { api } from '../services/api';

vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: () => true, canAny: () => true } }) }));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const get = vi.mocked(api.get);

type Counts = { overdue: number; dueToday: number; upcoming: boolean; mine: number; mineOverdue: boolean };
let counts: Counts | null;
const none: Counts = { overdue: 0, dueToday: 0, upcoming: false, mine: 0, mineOverdue: false };

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
  counts = { overdue: 6, dueToday: 3, upcoming: true, mine: 4, mineOverdue: true };
  get.mockImplementation((async (url: string) => {
    if (url === '/api/v1/lead-activities/counts') { if (!counts) throw new Error('Network Error'); return { data: { data: counts } }; }
    if (url.startsWith('/api/v1/leads/stage-counts')) return { data: { data: { NEW: 100, FOLLOW_UP: 42 } } };
    return { data: { data: [], total: 0 } };
  }) as never);
});
afterEach(cleanup);

const open = (address = '/leads') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[address]}><LeadsPage /></MemoryRouter>
  </QueryClientProvider>,
);
const sentence = () => screen.getByTestId('department-summary').textContent;
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const pill = (name: RegExp) => screen.getByRole('button', { name });
const chosen = (name: RegExp) => pill(name).getAttribute('aria-pressed') === 'true';

it('keeps the name and the sentence on both tabs, and only the main button changes', async () => {
  open();
  await waitFor(() => expect(sentence()).toBe('142 leads · 6 overdue · 3 due today'));
  expect(screen.getByRole('button', { name: 'New Lead' })).toBeTruthy();
  fireEvent.click(tab(/Activities/));
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Sales');
  expect(sentence()).toBe('142 leads · 6 overdue · 3 due today');
  expect(screen.queryByRole('button', { name: 'New Lead' })).toBeNull();
  expect(await screen.findByRole('button', { name: 'Schedule' })).toBeTruthy();
});

it('puts each figure on its own list, and only a mark on Upcoming', async () => {
  open();
  await screen.findByLabelText('has overdue work');
  fireEvent.click(tab(/Activities/));
  expect(within(pill(/^Overdue/)).getByText('6').className).toContain('sh-late');
  expect(within(pill(/^Due Today/)).getByText('3').className).not.toContain('sh-late');
  expect(within(pill(/^My Activities/)).getByText('4').className).toContain('sh-late');
  expect(within(pill(/^Upcoming/)).getByLabelText('has work')).toBeTruthy();
  expect(pill(/^Upcoming/).textContent).toBe('Upcoming');
});

it('opens the most urgent list when the tab is lit, without forgetting the remembered one', async () => {
  localStorage.setItem('hpx-activities-tab', 'UPCOMING');
  open();
  await screen.findByLabelText('has overdue work');
  fireEvent.click(tab(/Activities/));
  expect(chosen(/^Overdue/)).toBe(true);
  expect(localStorage.getItem('hpx-activities-tab')).toBe('UPCOMING');
});

it('opens Due Today when that is the most urgent', async () => {
  counts = { ...none, dueToday: 2 };
  open();
  await screen.findByLabelText('has work due today');
  fireEvent.click(tab(/Activities/));
  expect(chosen(/^Due Today/)).toBe(true);
});

it('is not lit by upcoming work alone, and then opens the remembered list', async () => {
  localStorage.setItem('hpx-activities-tab', 'MINE');
  counts = { ...none, upcoming: true };
  open();
  await waitFor(() => expect(sentence()).toBe('142 leads · 0 overdue · 0 due today'));
  expect(tab(/Activities/).textContent).toBe('Activities');
  expect(tab(/Activities/).querySelector('[role="img"]')).toBeNull();
  fireEvent.click(tab(/Activities/));
  expect(chosen(/^My Activities/)).toBe(true);
});

it('shows no figure at all, never 0, when the figures did not load', async () => {
  counts = null;
  open();
  await waitFor(() => expect(sentence()).toBe('142 leads'));
  fireEvent.click(tab(/Activities/));
  for (const name of [/^Overdue/, /^Due Today/, /^Upcoming/, /^My Activities/]) expect(pill(name).querySelector('span')).toBeNull();
});

it('asks for the figures of the chosen person, on both tabs', async () => {
  open('/leads?assignee=UNASSIGNED');
  await waitFor(() => expect(sentence()).toBe('142 unassigned leads · 6 overdue · 3 due today'));
  expect(get.mock.calls.find(([url]) => url === '/api/v1/lead-activities/counts')?.[1]?.params).toEqual({ ownerId: 'UNASSIGNED' });
  fireEvent.click(tab(/Activities/));
  expect(screen.getByRole('button', { name: /Unassigned/ })).toBeTruthy();
});

it('asks for the figures only once the list has arrived, so the list is never slowed down', async () => {
  let arrive!: () => void;
  const usual = get.getMockImplementation()!;
  get.mockImplementation(((url: string, config: never) => url === '/api/v1/leads'
    ? new Promise(done => { arrive = () => done({ data: { data: [], total: 0 } } as never); }) : usual(url, config)) as never);
  open();
  await waitFor(() => expect(sentence()).toBe('142 leads'));
  const askedCounts = () => get.mock.calls.some(([url]) => url === '/api/v1/lead-activities/counts');
  expect(askedCounts()).toBe(false);
  arrive();
  await waitFor(() => expect(askedCounts()).toBe(true));
});
