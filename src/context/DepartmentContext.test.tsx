import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DepartmentProvider } from './DepartmentContext';
import { authEventBus, AUTH_EVENTS } from '../auth/events/authEvents';

vi.mock('../services/http', () => ({ api: { get: vi.fn().mockResolvedValue({ data: [] }) } }));
afterEach(() => { cleanup(); onlineManager.setOnline(true); });

it('keeps nothing of a person who signs out: no fetched clients, and no change that waits for the connection', async () => {
  const store = new QueryClient(), save = vi.fn(async () => {});
  render(<QueryClientProvider client={store}><MemoryRouter><DepartmentProvider><p /></DepartmentProvider></MemoryRouter></QueryClientProvider>);
  store.setQueryData(['leads'], [{ company: 'Patel Textiles' }]);
  onlineManager.setOnline(false);
  void store.getMutationCache().build(store, { mutationFn: save }).execute({ company: 'Patel Textiles' });
  act(() => authEventBus.dispatch(AUTH_EVENTS.LOGOUT));
  expect(store.getQueryData(['leads'])).toBeUndefined();
  expect(store.getMutationCache().getAll()).toEqual([]);
});
