/** What is shown while something loads: nothing under 0.2 s, then a sign, grey rows or a bar that never claims to be done. */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Busy } from './Busy';
import { Estimated, longJob, Progress } from './Progress';
import { guess, left, percent, record } from './timing';
import { LoadingRows, NotLoaded } from '../components/EmptyState';
import { AppToaster } from '../components/notifications/AppToaster';
import { toast } from '../components/notifications/notify';

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { toast.dismiss(); cleanup(); vi.useRealTimers(); });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('a button keeps its words for 0.2 seconds, then shows a sign and what it is doing', async () => {
  const { rerender } = render(<button><Busy on={false} say="Saving">Save changes</Busy></button>);
  rerender(<button><Busy on say="Saving">Save changes</Busy></button>);
  await wait(150);
  expect(screen.getByRole('button')).toHaveTextContent('Save changes');
  await wait(100);
  expect(screen.getByRole('button')).toHaveTextContent(/^Saving$/);
  expect(document.querySelector('.busy-sign')).not.toBeNull();
  rerender(<button><Busy on={false} say="Saving">Save changes</Busy></button>);
  expect(screen.getByRole('button')).toHaveTextContent('Save changes');
  rerender(<button><Busy on say="Saving">Save changes</Busy></button>);
  expect(screen.getByRole('button')).toHaveTextContent('Save changes'); // the second press starts from zero
});

it('grey rows say "Loading" to a screen reader; a list that failed never looks empty and can be read again', () => {
  const again = vi.fn();
  render(<><LoadingRows rows={4} /><NotLoaded what="cases" again={again} /></>);
  expect(screen.getByRole('status', { name: 'Loading' }).children).toHaveLength(4);
  expect(screen.getByRole('alert')).toHaveTextContent('These cases didn’t loadPlease refresh, or check your connection.');
  screen.getByRole('button', { name: 'Try again' }).click();
  expect(again).toHaveBeenCalledOnce();
});

it('a guessed bar moves on for ever and never reaches 100', () => {
  expect(percent(0, 10)).toBe(0);
  expect(percent(5, 10)).toBeGreaterThan(50);
  expect(percent(10_000, 10)).toBeLessThanOrEqual(90);
});

it('"About … left" needs a wait of over 10 seconds that was timed 20 times, and stops when the time is up', () => {
  for (let i = 0; i < 19; i++) record('import', 0.1);
  expect(left(5, guess('import', 400, 1))).toBe('');
  record('import', 0.1);
  expect(guess('import', 400, 1)).toEqual({ seconds: 40, sure: true });
  expect(left(20, guess('import', 400, 1))).toBe('About 20 seconds left');
  expect(left(41, guess('import', 400, 1))).toBe('');
  expect(left(1, guess('import', 90, 1))).toBe('');
});

it('storage that is full, closed or damaged only costs the memory', () => {
  localStorage.setItem('hpx:durations', '{"import":"x"');
  expect(guess('import', 10, 0.5)).toEqual({ seconds: 5, sure: false });
  localStorage.setItem('hpx:durations', '{"import":"x"}');
  expect(guess('import', 10, 0.5)).toEqual({ seconds: 5, sure: false });
});

it('a guessed bar says that it is one, a measured bar does not', async () => {
  const { unmount } = render(<Estimated name="Importing 400 leads" expected={{ seconds: 20, sure: false }} />);
  await wait(5_000);
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', expect.stringMatching(/^\d+% · Estimated$/));
  unmount();
  render(<Progress name="Uploading passport.pdf" pct={62} sub="3.1 of 5.0 MB" />);
  expect(screen.getByText('62%')).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Uploading passport.pdf' })).toHaveAttribute('aria-valuenow', '62');
});

it('a long job shows its bar only when it is long, and takes it away when it ends or fails', async () => {
  render(<AppToaster />);
  const job = (ms: number, fails = false) => longJob({ name: 'Exporting 40 leads', job: 'export', units: 40, each: 0.001 }, () => new Promise<string>((ok, no) => setTimeout(() => fails ? no(new Error('stop')) : ok('done'), ms)));
  const quick = job(500);
  await wait(600);
  expect(await quick).toBe('done');
  expect(screen.queryByRole('progressbar')).toBeNull();
  const slow = job(6_000, true).catch((e: Error) => e.message);
  await wait(2_500);
  expect(screen.getByRole('progressbar', { name: 'Exporting 40 leads' })).toBeInTheDocument();
  await wait(4_500);
  expect(await slow).toBe('stop');
  await wait(1_000);
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(JSON.parse(localStorage.getItem('hpx:durations')!).export).toHaveLength(1); // a job that failed is not a timing
});
