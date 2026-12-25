import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import axios from 'axios';
import { sessionFetch } from './sessionFetch';
import { api } from './http';
import { tokenStorage } from '../auth/storage/tokenStorage';

const kept = api.defaults.adapter;
const session = { accessToken: 'old', refreshToken: 'refresh', sessionId: 's', userId: 'u' };
/** A server that only knows the new token. */
const files = vi.fn(async (_url: string, init?: RequestInit) => new Response('bytes', { status: new Headers(init?.headers).get('Authorization') === 'Bearer new' ? 200 : 401 }));

beforeEach(() => {
  tokenStorage.set(session);
  files.mockClear();
  vi.stubGlobal('fetch', files);
  api.defaults.adapter = async (config) => {
    const known = config.headers.get('Authorization') === 'Bearer new';
    const response = { status: known ? 200 : 401, data: [], headers: {}, config, statusText: '' };
    if (!known) throw new axios.AxiosError('refused', undefined, config, undefined, response);
    return response;
  };
});
afterEach(() => { api.defaults.adapter = kept; tokenStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('gets the file on the eighth day of a kept session, when the access token is over', async () => {
  const refresh = vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: 'new' } });
  const controller = new AbortController();
  const answers = await Promise.all([sessionFetch('/file', { signal: controller.signal }), sessionFetch('/file')]);
  expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(files.mock.calls[0][1]!.signal).toBe(controller.signal);
  expect(tokenStorage.get()).toEqual({ ...session, accessToken: 'new' });
});

it('hands back the refusal and signs out when the session is over', async () => {
  vi.spyOn(axios, 'post').mockRejectedValue({ response: { status: 401 } });
  expect((await sessionFetch('/file')).status).toBe(401);
  expect(files).toHaveBeenCalledTimes(1);
  expect(tokenStorage.get()).toBeNull();
});

it('fails like a lost connection, and not like the end of the session, when the renewal fails for now', async () => {
  vi.spyOn(axios, 'post').mockRejectedValue({ response: { status: 503 } });
  await expect(sessionFetch('/file')).rejects.toThrow();
  expect(tokenStorage.get()).toEqual(session);
});

it('asks once when the answer is not about the session', async () => {
  tokenStorage.set({ ...session, accessToken: 'new' });
  expect((await sessionFetch('/file')).status).toBe(200);
  files.mockResolvedValueOnce(new Response('', { status: 403 }));
  expect((await sessionFetch('/file')).status).toBe(403);
  expect(files).toHaveBeenCalledTimes(2);
});
