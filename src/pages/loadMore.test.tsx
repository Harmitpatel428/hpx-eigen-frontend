/** While the next hundred leads load, the Load more button keeps its place, so the list does not move. */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadsPage } from './LeadsPage';
import { api } from '../services/api';

vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: () => true, canAny: () => true } }) }));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
afterEach(cleanup);

it('keeps the button while loading, and does not ask for the activity counts again', async () => {
  let arrive = () => {}, counts = 0;
  vi.mocked(api.get).mockImplementation((async (url: string, config?: { params?: URLSearchParams }) => {
    if (url === '/api/v1/lead-activities/counts') { counts++; return { data: { data: { overdue: 0, dueToday: 0, upcoming: false, mine: 0, mineOverdue: false } } }; }
    if (url !== '/api/v1/leads') return { data: { data: url.includes('stage-counts') ? { NEW: 130 } : [], total: 0 } };
    const page = Number(config?.params?.get('page')), from = (page - 1) * 100;
    if (page === 2) await new Promise<void>((ok) => { arrive = ok; });
    return { data: { data: Array.from({ length: Math.min(100, 130 - from) }, (_, i) => ({ id: `l${from + i}`, firstName: 'Lead', lastName: `No${from + i}`, stage: 'NEW', status: 'NEW', owner: null })), total: 130, page, pageSize: 100 } };
  }) as never);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/leads']}><LeadsPage /></MemoryRouter></QueryClientProvider>);
  const button = await screen.findByRole('button', { name: 'Load More (30 remaining)' });
  await vi.waitFor(() => expect(counts).toBe(1));
  fireEvent.click(button);
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(button.isConnected).toBe(true);
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await act(async () => arrive());
  expect(await screen.findByLabelText('Select Lead No129')).toBeTruthy();
  expect(screen.getAllByLabelText(/^Select Lead No/)).toHaveLength(130);
  expect(screen.queryByRole('button', { name: /Load More|Loading/ })).toBeNull();
  expect(counts).toBe(1);
});
