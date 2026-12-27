/** A count in the account menu (?due=late|today) opens the list it counts, on the Sales and the Documentation page. Process: ProcessQueuePage.test. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentationPage } from '../../pages/DocumentationPage';
import { LeadsPage } from '../../pages/LeadsPage';
import { api } from '../../services/api';

vi.mock('../../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: () => true, canAny: () => true } }) }));
vi.mock('../../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
const get = vi.mocked(api.get);

const Where = () => <output data-testid="url">{useLocation().pathname + useLocation().search}</output>;
const pages = [['/leads', LeadsPage, '/api/v1/lead-activities'], ['/documentation', DocumentationPage, '/documentation/activities']] as const;
const open = (address: string, Page: () => React.ReactNode, path: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[address]}><Page /><Where /><Link to={`${path}?due=late`}>late</Link><Link to={`${path}?due=today`}>today</Link></MemoryRouter>
  </QueryClientProvider>,
);
/** The filters this list was asked for, in order. */
const asked = (list: string) => get.mock.calls.filter(([url]) => String(url).includes(list) && !String(url).includes('/counts')).map(([url, config]) => new URLSearchParams(String(url).split('?')[1] ?? '').get('filter') ?? (config?.params instanceof URLSearchParams ? config.params.get('filter') : config?.params?.filter));
const chosen = (name: string) => /btn-primary|stage-pill--active/.test(screen.getByRole('button', { name }).className);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); get.mockResolvedValue({ data: { data: [], total: 0 } } as never); });
afterEach(cleanup);

it.each(pages)('%s', async (path, Page, list) => {
  open(`${path}?due=late`, Page as never, path);
  await waitFor(() => expect(asked(list)).toEqual(['OVERDUE']));
  await waitFor(() => expect(screen.getByTestId('url').textContent).toBe(path)); // a reload shows the page as it is left
  expect(screen.getByRole('tab', { name: 'Activities' }).getAttribute('aria-selected')).toBe('true');

  fireEvent.click(screen.getByRole('link', { name: 'today' })); // already on the page
  await waitFor(() => expect(chosen('Due Today')).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: 'Upcoming' })); // the person's own choice counts from here on
  fireEvent.click(screen.getByRole('link', { name: 'today' }));
  await waitFor(() => expect(chosen('Due Today')).toBe(true));
  expect(Object.values({ ...localStorage })).toContain('UPCOMING'); // and it is the one that is remembered
});

it('ignores a list that does not exist', async () => {
  open('/leads?due=constructor', LeadsPage as never, '/leads');
  expect((await screen.findByRole('tab', { name: 'Leads' })).getAttribute('aria-selected')).toBe('true');
});
