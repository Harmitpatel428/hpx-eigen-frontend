/** How long the website waits: longer for a save than the server can take over it, and never for ever to renew a sign-in. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import MockAdapter from 'axios-mock-adapter';
import axios from 'axios';
import { api, publicApi } from './http';
import { leadService } from './lead.service';
import { tokenStorage } from '../auth/storage/tokenStorage';

let mock: MockAdapter;
beforeEach(() => { mock = new MockAdapter(api); tokenStorage.clear(); });
afterEach(() => { mock.restore(); vi.restoreAllMocks(); tokenStorage.clear(); });

it('waits 15 seconds for a read and 35 for a save: the server may take 30, and a save must not be called failed while it saves', async () => {
  mock.onAny().reply(200, { success: true, data: {} });
  expect((await api.get('/x')).config.timeout).toBe(15_000);
  for (const save of [api.post('/x', {}), api.put('/x', {}), api.patch('/x', {}), api.delete('/x')]) {
    expect((await save).config.timeout).toBe(35_000);
  }
});

it('keeps a longer limit that a request asks for itself', async () => {
  mock.onPost('/x').reply(200, {});
  expect((await api.post('/x', {}, { timeout: 120_000 })).config.timeout).toBe(120_000);
  mock.onPost('/api/v1/leads/import').reply(200, { success: true, data: {} });
  const sent = vi.spyOn(api, 'post');
  await leadService.importBatch([], undefined, 'skip');
  expect(sent.mock.calls[0][2]).toEqual({ timeout: 120_000 });
});

it('does the same for pages without a sign-in', async () => {
  const open = new MockAdapter(publicApi);
  open.onPost('/x').reply(200, {});
  expect((await publicApi.post('/x', {})).config.timeout).toBe(35_000);
  open.restore();
});

it('gives up renewing a sign-in after 15 seconds, so other requests do not wait behind it for ever', async () => {
  tokenStorage.set({ accessToken: 'old', refreshToken: 'ref', sessionId: 's1', userId: 'u1' });
  const renew = vi.spyOn(axios, 'post').mockRejectedValue(Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' }));
  mock.onGet('/x').reply(401);
  await expect(api.get('/x')).rejects.toThrow('check your internet connection');
  expect(renew.mock.calls[0][2]).toEqual({ timeout: 15_000 });
  expect(tokenStorage.get()?.sessionId).toBe('s1'); // no answer is not a refusal: still signed in
});
