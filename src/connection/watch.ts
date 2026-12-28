import type { Query, QueryClient } from '@tanstack/react-query';
import { isLate, isLost } from '../auth/errors';
import { toast } from '../components/notifications/notify';
import { jobs, onJobs } from './jobs';

/** Words the owner approved. None of them names a side as the cause: we cannot know it. */
const SAY = {
  failed: ['error', 'That did not go through. Please try again, or refresh the page.'],
  gaveUp: ['warning', 'The connection is not stable enough right now. Please check your network and try again.'],
  offline: ['warning', 'Still loading. Please check your connection or try refreshing.'],
  again: ['loading', 'Your request is taking longer than expected. Please keep this page open while we reconnect.'],
  dropped: ['loading', 'Your connection appears unstable. Retrying...'],
  connect: ['info', 'Taking longer than usual to connect. Please check your internet connection.'],
  slow: ['info', 'Still working on this. It can take longer on a slow connection.'],
} as const;
type Kind = keyof typeof SAY;

/** A wait is normal up to here. The slowest of our own answers take about 1 second. */
const LONG = 5_000, ASK_AGAIN = 10_000, ID = 'connection';

/** Can this device reach our site at all? A few bytes, asked for only when something already takes too long. */
const reaches = () => fetch(`/robots.txt?${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(4_000) }).then((r) => r.ok, () => false);

/**
 * One message at a time while someone waits for a page or a save, and none for what is refreshed behind the rows.
 * Leaving out the call in App.tsx switches all of it off.
 */
export function watchConnection(client: QueryClient): () => void {
  const cache = client.getQueryCache(), since = new WeakMap<Query, number>();
  let shown: Kind | undefined, closed = false, site: boolean | undefined, asked = 0, over = false;
  let timer: ReturnType<typeof setTimeout> | undefined, soon = false;

  const show = (kind?: Kind) => {
    if (kind === shown || (kind && closed)) return;
    shown = kind;
    if (!kind) { toast.dismiss(ID); return; }
    const [variant, words] = SAY[kind];
    toast[variant](words, {
      id: ID, duration: Infinity, onClose: () => { closed = true; shown = undefined; },
      ...((kind === 'gaveUp' || kind === 'failed') && { action: { label: 'Try again', onClick: () => { lost().forEach((query) => { void query.fetch().catch(() => {}); }); } } }),
    });
  };

  /** Lists on this page that have nothing to show yet. */
  const waiting = () => cache.findAll({ type: 'active' }).filter((query) => query.state.data === undefined);
  const lost = () => waiting().filter(({ state }) => state.status === 'error' && state.fetchStatus === 'idle' && isLost(state.error));

  const look = () => {
    soon = false;
    clearTimeout(timer);
    if (over) return;
    const reads = waiting().filter(({ state }) => state.fetchStatus === 'fetching'), gone = lost(), now = Date.now();
    if (!reads.length && !jobs.size && !gone.length) { closed = false; site = undefined; asked = 0; show(); return; }

    const passed = now - Math.min(...reads.map((query) => since.get(query) ?? now), ...[...jobs].map((job) => job.since));
    if (!gone.length && passed < LONG) { show(); timer = setTimeout(look, LONG - passed); return; }

    if (now - asked >= ASK_AGAIN) { asked = now; void reaches().then((yes) => { site = yes; look(); }); }
    if (!gone.length) timer = setTimeout(look, ASK_AGAIN);

    const retrying = reads.filter(({ state }) => state.fetchFailureCount > 0 && isLost(state.fetchFailureReason));
    show(gone.length ? (site === undefined ? shown : site ? 'failed' : 'gaveUp')
      : navigator.onLine === false && (reads.length || [...jobs].some((job) => job.read)) ? 'offline'
      : retrying.length ? (retrying.every(({ state }) => isLate(state.fetchFailureReason)) ? 'again' : 'dropped')
      : site === undefined ? shown : site ? 'slow' : 'connect');
  };
  /** Many answers in one moment are looked at once. */
  const later = () => { if (!soon) { soon = true; queueMicrotask(look); } };

  const stops = [
    cache.subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'fetch') since.set(event.query, Date.now());
      if (event.type === 'updated' || event.type === 'removed' || event.type === 'observerAdded' || event.type === 'observerRemoved') later();
    }),
    onJobs(later),
  ];
  window.addEventListener('online', later); window.addEventListener('offline', later);
  return () => {
    show(); over = true; clearTimeout(timer);
    stops.forEach((stop) => stop());
    window.removeEventListener('online', later); window.removeEventListener('offline', later);
  };
}
