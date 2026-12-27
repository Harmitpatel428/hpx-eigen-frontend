import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadsPage } from './LeadsPage';
import { api } from '../services/api';

vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, permissions: { can: (p: string) => p.startsWith('lead:') && p !== 'lead:assign' } }),
}));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const lead = (i: number) => ({
  id: `l${i}`, firstName: 'Example', lastName: `Lead ${i}`, email: null, phone: null, company: `Example Company ${i}`,
  source: 'OTHER', status: 'NEW', stage: 'NEW', priority: 'MEDIUM', tags: [], owner: null, ownerId: null,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', waitingHigherAuthority: false,
});

let total: number, listFails: (page: number) => boolean, countsFail: boolean;
const get = vi.mocked(api.get);

function openPage(address = '/leads') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[address]}><LeadsPage /></MemoryRouter></QueryClientProvider>);
}
const headline = () => screen.getByTestId('department-summary').textContent;
const tryAgain = () => fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

beforeEach(() => {
  sessionStorage.clear();
  total = 3; listFails = () => true; countsFail = false;
  get.mockImplementation((async (url: string, config?: { params?: URLSearchParams }) => {
    if (url === '/api/v1/leads') {
      const page = Number(config?.params?.get('page'));
      if (listFails(page)) throw new Error('Network Error');
      const from = (page - 1) * 100;
      return { data: { data: Array.from({ length: Math.min(100, total - from) }, (_, i) => lead(from + i + 1)), total, page, pageSize: 100 } };
    }
    if (url.startsWith('/api/v1/leads/stage-counts')) {
      if (countsFail) throw new Error('Network Error');
      return { data: { data: { NEW: total } } };
    }
    if (url === '/api/v1/lead-activities/counts') throw new Error('Network Error');
    return { data: { data: [] } };
  }) as any);
});
afterEach(cleanup);

describe('Leads that did not load', () => {
  it('are never called an empty list, and "Try again" brings them', async () => {
    openPage();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load your leads');
    expect(screen.queryByText('No leads found')).toBeNull();
    expect(headline()).toBe('3 leads');
    listFails = () => false;
    tryAgain();
    expect(await screen.findByText(/Lead 3/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('are not counted as 0, and "Try again" brings the count too', async () => {
    countsFail = true;
    openPage();
    await screen.findByRole('alert');
    expect(headline()).toBe('Not loaded');
    listFails = () => false; countsFail = false;
    tryAgain();
    await vi.waitFor(() => expect(headline()).toBe('3 leads'));
  });

  it('after the first 100 are named under the list, which stays', async () => {
    total = 130; listFails = (page) => page === 2;
    openPage();
    fireEvent.click(await screen.findByRole('button', { name: /Load More/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load more leads');
    expect(screen.getByText(/Lead 100$/)).toBeTruthy();
    listFails = () => false;
    tryAgain();
    expect(await screen.findByText(/Lead 130$/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is not said of a list that is truly empty', async () => {
    total = 0; listFails = () => false;
    openPage();
    expect(await screen.findByText('No leads found')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(headline()).toBe('0 leads');
  });
});
