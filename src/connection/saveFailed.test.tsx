/** A save that failed is always told, never sent again by itself, and offered again only when surely nothing was saved. */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import MockAdapter from 'axios-mock-adapter';
import { afterEach, expect, it, vi } from 'vitest';
import { AppToaster } from '../components/notifications/AppToaster';
import { toast } from '../components/notifications/notify';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { api, publicApi } from '../services/http';
import { jobs } from './jobs';
import { saveFailed } from './saveFailed';

const mock = new MockAdapter(api);
afterEach(() => { mock.reset(); toast.dismiss(); cleanup(); tokenStorage.clear(); });
const save = async () => api.post('/x', {}).catch((e: unknown) => e);

it.each([
  ['the server says it failed', () => mock.onPost('/x').reply(500), 'That did not go through. Please try again, or refresh the page.', true],
  ['a post on the way gave up, so it may be saved', () => mock.onPost('/x').reply(504), 'That did not go through. Please try again, or refresh the page.', false],
  ['nothing came back, so it may be saved', () => mock.onPost('/x').networkError(), 'Please check your internet connection and try again.', false],
  ['the server refused, with its reason', () => mock.onPost('/x').reply(422, { message: 'This case is closed.' }), 'This case is closed.', false],
])('%s', async (_, answer, words, offered) => {
  answer(); render(<AppToaster />);
  const again = vi.fn();
  saveFailed(await save(), again);
  expect(await screen.findByText(words)).toBeInTheDocument();
  expect(!!screen.queryByRole('button', { name: 'Try again' })).toBe(offered);
  expect(mock.history.post).toHaveLength(1);
  expect(again).not.toHaveBeenCalled();
});

it('someone waits for a save until it ends, however it ends; not for a read, a sign-in or work with its own bar', async () => {
  const during: number[] = [];
  mock.onAny().reply(() => { during.push(jobs.size); return [during.length === 1 ? 200 : 500, {}]; });
  await save(); await save();
  expect(during).toEqual([1, 1]);
  await api.get('/x').catch(() => {});
  await api.post('/api/v1/auth/login', {}).catch(() => {});
  await api.post('/x', {}, { timeout: 120_000 }).catch(() => {});
  expect(during.slice(2)).toEqual([0, 0, 0]);
  expect(jobs.size).toBe(0);
  const open = new MockAdapter(publicApi); open.onPost('/x').reply(() => { during.push(jobs.size); return [200, {}]; });
  await publicApi.post('/x', {}); open.restore();
  expect(during.at(-1)).toBe(0);
});
