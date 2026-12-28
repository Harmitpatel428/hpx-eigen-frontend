import { useEffect, useState } from 'react';
import { toast } from '../components/notifications/notify';
import { guess, left, percent, record, type Guess } from './timing';

/** A bar for long work. `guessed`: nobody measures it, and the bar says so. */
export function Progress({ name, pct, sub, guessed }: { name: string; pct: number; sub?: string; guessed?: boolean }) {
  const shown = Math.round(pct), says = guessed ? `${shown}% · Estimated` : `${shown}%`;
  return (
    <div className="progress">
      <div className="progress-head"><b>{name}</b><span>{says}</span></div>
      <div className="progress-track" role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown} aria-valuetext={says}><i style={{ width: `${pct}%` }} /></div>
      {sub && <div className="progress-sub">{sub}</div>}
    </div>
  );
}

/** For work that only the server can see. */
export function Estimated({ name, expected, passed = 0 }: { name: string; expected: Guess; /** Seconds that went by before the bar came. */ passed?: number }) {
  const [now, setNow] = useState(passed);
  useEffect(() => {
    const since = Date.now() - passed * 1000;
    const timer = setInterval(() => setNow((Date.now() - since) / 1000), 500);
    return () => clearInterval(timer);
  }, [passed]);
  return <Progress name={name} pct={percent(now, Math.max(expected.seconds, 2))} guessed sub={left(now, expected)} />;
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
export const megabytes = (done: number, all: number) => `${mb(done)} of ${mb(all)} MB`;

/**
 * Does long work with its bar at the top right: at once when it usually takes over 2 seconds, else when it has.
 * `work` may measure itself; until its first figure, and without one, the bar is a guess.
 */
export async function longJob<T>(
  { name, job, units, each }: { name: string; job: string; units: number; each: number },
  work: (measured: (done: number, all: number) => void) => Promise<T>,
): Promise<T> {
  const expected = guess(job, units, each), since = Date.now();
  let id: string | number | undefined, real: [number, number] | undefined;
  const draw = () => {
    id = toast.loading(real ? <Progress name={name} pct={Math.min(99, (real[0] / real[1]) * 100)} sub={megabytes(...real)} />
      : <Estimated name={name} expected={expected} passed={(Date.now() - since) / 1000} />, { id });
  };
  const timer = setTimeout(draw, expected.seconds > 2 ? 200 : 2_000);
  try {
    const result = await work((done, all) => {
      if (all <= 0) return;
      const before = real && Math.round((real[0] / real[1]) * 100);
      real = [done, all];
      if (id !== undefined && before !== Math.round((done / all) * 100)) draw();
    });
    if (units > 0) record(job, (Date.now() - since) / 1000 / units);
    return result;
  } finally {
    clearTimeout(timer);
    if (id !== undefined) toast.dismiss(id);
  }
}
