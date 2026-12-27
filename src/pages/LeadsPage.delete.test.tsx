import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadsPage } from './LeadsPage';
import { api } from '../services/api';
import { toast } from '../components/notifications/notify';

vi.mock('../auth/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, permissions: { can: (p: string) => p.startsWith('lead:') && p !== 'lead:assign' } }),
}));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const lead = (i: number) => ({
  id: `l${i}`, firstName: 'Example', lastName: `Lead ${i}`, email: null, phone: null, company: `Example Company ${i}`,
  source: 'OTHER', status: 'NEW', stage: 'NEW', priority: 'MEDIUM', tags: [], owner: null, ownerId: null,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', waitingHigherAuthority: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.mocked(api.get).mockImplementation((async (url: string) => {
    if (url === '/api/v1/leads') return { data: { data: [lead(1), lead(2), lead(3)], total: 3, page: 1, pageSize: 100 } };
    if (url.startsWith('/api/v1/leads/stage-counts')) return { data: { data: { NEW: 3 } } };
    return { data: { data: [] } };
  }) as any);
});
afterEach(cleanup);

const open = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/leads']}><LeadsPage /></MemoryRouter></QueryClientProvider>);
  await screen.findByText(/Lead 3$/);
};
const tick = (n: number) => fireEvent.click(screen.getByRole('checkbox', { name: `Select Example Lead ${n}` }));
const bulkDelete = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('button', { name: /^Delete \d Leads?$/ }));
};

describe('deleting from the Leads list', () => {
  it('several: says how many moved', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { data: { count: 2 } } });
    await open(); tick(1); tick(2); bulkDelete();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('2 leads moved to Recycle Bin'));
  });

  it('a refusal because one is already gone: nothing stays ticked', async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { message: 'Nothing was deleted.' } } });
    await open(); tick(1); tick(2); bulkDelete();
    await waitFor(() => expect(screen.queryByText('2 selected')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Delete 2 Leads' })).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Some of these leads were already deleted or are not yours. Select them again.', { title: 'Nothing was deleted' });
  });

  it('one lead that was ticked: it is no longer ticked', async () => {
    vi.mocked(api.delete).mockResolvedValue({ data: null });
    await open(); tick(1); tick(2);
    fireEvent.click(screen.getByText(/Lead 1$/));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete lead' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
    await waitFor(() => expect(screen.getByText('1 selected')).toBeTruthy());
  });

  it('after "Load more", a deleted lead leaves the list and no row shows twice', async () => {
    let gone = false;
    vi.mocked(api.get).mockImplementation((async (url: string, config?: { params?: URLSearchParams }) => {
      if (url !== '/api/v1/leads') return { data: { data: url.startsWith('/api/v1/leads/stage-counts') ? { NEW: 130 } : [] } };
      const all = Array.from({ length: 130 }, (_, i) => lead(i + 1)).filter((l) => !(gone && l.id === 'l1'));
      const page = Number(config?.params?.get('page'));
      return { data: { data: all.slice((page - 1) * 100, page * 100), total: all.length, page, pageSize: 100 } };
    }) as any);
    vi.mocked(api.delete).mockImplementation((async () => { gone = true; return { data: null }; }) as any);
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Load More/ }));
    await screen.findByText(/Lead 130$/);
    fireEvent.click(screen.getByText(/Lead 1$/));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete lead' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Select Example Lead 1' })).toBeNull());
    await new Promise((done) => setTimeout(done, 300)); // let the reload of the second hundred land
    expect(screen.getAllByRole('checkbox', { name: 'Select Example Lead 130' })).toHaveLength(1);
    expect(screen.queryByRole('checkbox', { name: 'Select Example Lead 1' })).toBeNull();
  });
});
