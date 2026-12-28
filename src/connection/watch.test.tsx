/** Which single message a slow or lost connection gets, and when none. A real React Query client and the real pop-ups; only the network is replaced. */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppToaster } from '../components/notifications/AppToaster';
import { toast } from '../components/notifications/notify';
import { NetworkError, ServerError } from '../auth/errors';
import { retry, retryDelay } from '../utils/queryClient';
import { begin } from './jobs';
import { watchConnection } from './watch';

const SAY = {
  slow: 'Still working on this. It can take longer on a slow connection.',
  connect: 'Taking longer than usual to connect. Please check your internet connection.',
  dropped: 'Your connection appears unstable. Retrying...',
  again: 'Your request is taking longer than expected. Please keep this page open while we reconnect.',
  offline: 'Still loading. Please check your connection or try refreshing.',
  gaveUp: 'The connection is not stable enough right now. Please check your network and try again.',
  failed: 'That did not go through. Please try again, or refresh the page.',
};
const shown = () => Object.entries(SAY).filter(([, words]) => screen.queryByText(words)).map(([kind]) => kind);
/** In small steps: React draws between them, and the pop-up needs a drawing to start leaving. */
const wait = async (ms: number) => { for (let left = ms; left > 0; left -= 100) await act(() => vi.advanceTimersByTimeAsync(Math.min(100, left))); };

let client: QueryClient, stop: () => void, site: ReturnType<typeof vi.fn>, leave: (() => void)[];
/** A page that shows a list. */
const page = (read: () => Promise<unknown>, key = 'list') => {
  leave.push(new QueryObserver(client, { queryKey: [key], queryFn: read, retry, retryDelay }).subscribe(() => {}));
};
const never = () => new Promise(() => {});
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  site = vi.fn(async () => new Response('ok')); vi.stubGlobal('fetch', site);
  leave = []; client = new QueryClient({ defaultOptions: { queries: { networkMode: 'always' } } }); stop = watchConnection(client);
  render(<AppToaster />);
});
afterEach(async () => { leave.forEach((go) => go()); stop(); toast.dismiss(); client.clear(); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('says nothing for 5 seconds, then that it still works; and nothing once it is done', async () => {
  let done!: (v: unknown) => void;
  page(() => new Promise((ok) => { done = ok; }));
  await wait(4_800);
  expect(shown()).toEqual([]);
  expect(site).not.toHaveBeenCalled(); // no extra request for a normal wait
  await wait(600);
  expect(shown()).toEqual(['slow']);
  done([]);
  await wait(1_000);
  expect(shown()).toEqual([]);
});

it('a slow save too', async () => {
  const end = begin();
  await wait(5_500);
  expect(shown()).toEqual(['slow']);
  end();
  await wait(1_000);
  expect(shown()).toEqual([]);
});

it('asks to check the internet only when our own small file cannot be reached either', async () => {
  site.mockRejectedValue(new TypeError('Failed to fetch'));
  page(never);
  await wait(5_500);
  expect(shown()).toEqual(['connect']);
});

it('says that the device is offline while the page still waits', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  page(never);
  await wait(5_500);
  expect(shown()).toEqual(['offline']);
});

it('dropped requests: tries again after 1, 2 and 4 seconds, says so, then gives up and offers to try again', async () => {
  site.mockRejectedValue(new TypeError('Failed to fetch'));
  const read = vi.fn(async () => { throw new NetworkError(); });
  page(read);
  await wait(5_500);
  expect(read).toHaveBeenCalledTimes(3);
  expect(shown()).toEqual(['dropped']);
  await wait(3_000);
  expect(read).toHaveBeenCalledTimes(4);
  expect(shown()).toEqual(['gaveUp']);
  read.mockResolvedValue([] as never);
  await act(async () => screen.getByRole('button', { name: 'Try again' }).click());
  await wait(1_000);
  expect(read).toHaveBeenCalledTimes(5);
  expect(shown()).toEqual([]);
});

it('a request that ran out of time and is sent again', async () => {
  let first = true;
  page(() => { if (!first) return never(); first = false; return new Promise((_, no) => setTimeout(() => no(new NetworkError('late', 'TIMEOUT')), 6_000)); });
  await wait(8_000);
  expect(shown()).toEqual(['again']);
});

it('never blames the connection when it is fine: three failed answers of the server get the neutral words', async () => {
  page(async () => { throw new ServerError(undefined, '503'); });
  await wait(9_000);
  expect(shown()).toEqual(['failed']);
});

it('a refusal or a plain 500 is not tried again and gets no message here: the page says it', async () => {
  const no = vi.fn(async () => { throw new ServerError(); });
  page(no); page(async () => { throw new Error('403'); }, 'other');
  await wait(9_000);
  expect(no).toHaveBeenCalledTimes(1);
  expect(shown()).toEqual([]);
});

it('one at a time, the worst first; and a list that is only refreshed behind the rows says nothing', async () => {
  client.setQueryData(['known'], []);
  page(never, 'known');
  await wait(6_000);
  expect(shown()).toEqual([]);
  page(never);
  site.mockRejectedValue(new TypeError('Failed to fetch'));
  page(async () => { throw new NetworkError(); }, 'other');
  await wait(9_000);
  expect(shown()).toEqual(['gaveUp']);
});

it('a closed message does not come back for the same job, only for a new one', async () => {
  let done!: (v: unknown) => void;
  page(() => new Promise((ok) => { done = ok; }));
  await wait(5_500);
  await act(async () => screen.getByRole('button', { name: 'Dismiss notification' }).click());
  await wait(15_000);
  expect(shown()).toEqual([]);
  done([]);
  await wait(500);
  page(never, 'next');
  await wait(5_500);
  expect(shown()).toEqual(['slow']);
});

it('stops with the page: no timers and no requests are left', async () => {
  page(never);
  await wait(5_500);
  stop();
  await wait(1_000);
  expect(shown()).toEqual([]);
  site.mockClear();
  await wait(30_000);
  expect(site).not.toHaveBeenCalled();
});
