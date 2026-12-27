import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 15_000 });

/** The real error reporting, with its network replaced: `sent` holds what would have left the browser. */
const box = { sent: [] as { message?: string; exception?: { values: { value: string }[] }; tags?: object }[], everything: '', loads: 0, close: () => {} };
const network = (up: boolean) => vi.doMock('@sentry/react', async (original) => {
  box.loads++;
  if (!up) throw new Error('Failed to fetch dynamically imported module');
  const S = await original<typeof import('@sentry/react')>();
  box.close = () => S.getCurrentScope().setClient(undefined); // the next test starts like a browser just opened
  return {
    ...S,
    init: (o: object) => S.init({ ...o, transport: () => ({ send: async (envelope) => { box.everything += JSON.stringify(envelope); for (const [head, body] of envelope[1]) if ((head as { type: string }).type === 'event') box.sent.push(body as never); return {}; }, flush: async () => true }) }),
  };
});

const about = (words: string) => box.sent.filter((e) => e.message === words || e.exception?.values.some((v) => v.value === words));
const said = (words: string) => about(words).length;
const soon = (check: () => void) => vi.waitFor(check, { timeout: 8000 }); // the first test waits for the real code of Sentry
const fresh = async (dsn = 'https://key@reports.test/1') => { vi.stubEnv('VITE_SENTRY_DSN', dsn); vi.resetModules(); network(true); return import('./reports'); };
console.error = () => {}; // once: Sentry hooks into it once, too

beforeEach(() => { Object.assign(box, { sent: [], everything: '', loads: 0 }); });
afterEach(() => { box.close(); vi.unstubAllEnvs(); });

it('waits until the page stands, then watches for errors', async () => {
  vi.useFakeTimers();
  const { watch } = await fresh();
  watch();
  await vi.advanceTimersByTimeAsync(4000);
  expect(box.loads).toBe(0);
  await vi.advanceTimersByTimeAsync(2000);
  vi.useRealTimers();
  await soon(() => expect(box.loads).toBe(1));
  await new Promise((r) => setTimeout(r, 50));
  console.error('after the start');
  await soon(() => expect(said('after the start')).toBe(1));
});

it('keeps what broke before it was there, and sends each once', async () => {
  const { watch } = await fresh();
  watch();
  const both = new Error('thrown and logged');
  window.dispatchEvent(new ErrorEvent('error', { error: both, message: both.message }));
  console.error('Could not start:', both);
  console.error('only logged');
  window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: new Error('nobody waited') }));
  await soon(() => expect([said('thrown and logged'), said('only logged'), said('nobody waited')]).toEqual([1, 1, 1]));
  console.error(new Error('later')); // now Sentry's own listeners, and only they
  await soon(() => expect(said('later')).toBe(1));
  expect(box.loads).toBe(1);
});

it('shows the plain sentence when a page crashes, and reports it once', async () => {
  const { Crash, watch } = await fresh();
  watch();
  const Broken = () => { throw new Error('page broke'); };
  render(<Crash fallback={<p>Please refresh.</p>}><Broken /></Crash>);
  expect(screen.getByText('Please refresh.')).toBeTruthy();
  await soon(() => expect(said('page broke')).toBe(1));
});

it('tries again when its own code could not be fetched, and loses nothing', async () => {
  const { report } = await fresh();
  network(false);
  report(new Error('while offline'));
  await soon(() => expect(box.loads).toBe(1));
  await new Promise((r) => setTimeout(r, 30));
  expect(box.sent).toEqual([]);
  network(true);
  report(new Error('back online'), { 'api.status': 500 });
  await soon(() => expect([said('while offline'), said('back online')]).toEqual([1, 1]));
  expect([about('while offline')[0].tags, about('back online')[0].tags]).toEqual([undefined, { 'api.status': 500 }]); // each keeps its own facts
});

it('stays away without an address to report to', async () => {
  const { report, watch } = await fresh('');
  watch(); report(new Error('nowhere to send it'));
  await new Promise((r) => setTimeout(r, 30));
  expect(box.loads).toBe(0);
});

it('never sends the secret of a link, whatever page it opened', async () => {
  history.replaceState({}, '', '/mandate/upload?token=c0ffee77&from=letter');
  const { watch, report } = await fresh();
  watch();
  report(new Error('the page did not load'));
  await soon(() => expect(said('the page did not load')).toBe(1));
  history.pushState({}, '', '/reset-password?a=1&token=c0ffee88#top'); // kept as a trace of what happened before the next error
  report(new Error('and then this'));
  await soon(() => expect(said('and then this')).toBe(1));
  await soon(() => expect(box.everything).toContain('"type":"transaction"')); // how long the page took is sent too
  history.replaceState({}, '', '/');
  expect(box.everything).toContain('/mandate/upload?token=');
  expect(box.everything).not.toMatch(/c0ffee/);
});
