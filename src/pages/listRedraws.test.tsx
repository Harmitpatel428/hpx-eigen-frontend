/** Long lists stay quick: a tick or a typed letter must not draw every row again. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeadsPage } from './LeadsPage';
import { DebouncedSearch } from '../components/DebouncedSearch';
import { api } from '../services/api';

const drawn = vi.hoisted(() => ({ rows: 0 }));
vi.mock('../components/leads/WaitingAuthorityBadge', () => ({ WaitingAuthorityBadge: () => { drawn.rows++; return null; } }));
vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, permissions: { can: () => true, canAny: () => true } }) }));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));

const leads = Array.from({ length: 20 }, (_, i) => ({ id: `l${i}`, firstName: 'Lead', lastName: `No${i}`, stage: 'NEW', status: 'NEW', email: null, phone: null, company: null, owner: null }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.get).mockImplementation((async (url: string) => /\/leads(\?|$)/.test(url) ? { data: { data: leads, total: 20, pagination: { total: 20 } } } : { data: { data: [], total: 0 } }) as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('draws only the ticked lead again', async () => {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/leads']}><LeadsPage /></MemoryRouter></QueryClientProvider>);
  const box = await screen.findByLabelText('Select Lead No3');
  await act(() => new Promise((r) => setTimeout(r, 100))); // the page's other answers are in
  drawn.rows = 0;
  fireEvent.click(box);
  expect((box as HTMLInputElement).checked).toBe(true);
  expect(drawn.rows).toBe(1);
});

it('tells the page once, 400 ms after the last letter', () => {
  vi.useFakeTimers();
  const onSearch = vi.fn();
  render(<DebouncedSearch label="Search" placeholder="Search…" initial="" onSearch={onSearch} />);
  act(() => { vi.advanceTimersByTime(400); }); onSearch.mockClear();
  for (const text of ['s', 'sh', 'sha']) { fireEvent.change(screen.getByLabelText('Search'), { target: { value: text } }); act(() => { vi.advanceTimersByTime(100); }); }
  expect(onSearch).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(300); });
  expect(onSearch.mock.calls).toEqual([['sha']]);
});
