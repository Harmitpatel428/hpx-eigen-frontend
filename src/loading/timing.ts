/** How long the long jobs took on this device, in seconds for each row. Nothing about what was in them. */
const KEY = 'hpx:durations', KEPT = 20;

function kept(job: string): number[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '{}')[job];
    return Array.isArray(list) ? list.filter(Number.isFinite) : [];
  } catch { return []; }
}

export function record(job: string, each: number): void {
  try {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* damaged: begin again */ }
    localStorage.setItem(KEY, JSON.stringify({ ...all, [job]: [...kept(job), each].slice(-KEPT) }));
  } catch { /* no storage: every guess is the first one */ }
}

export interface Guess { seconds: number; /** Timed often enough to say how much is left. */ sure: boolean }

/** The usual time for this many rows; `each` is the guess until the job has been timed here. */
export function guess(job: string, units: number, each: number): Guess {
  const times = kept(job).sort((a, b) => a - b);
  return { seconds: units * (times[times.length >> 1] ?? each), sure: times.length >= KEPT };
}

/** Quick at first, slower and slower, never more than 90: only the server knows when it is done. */
export const percent = (passed: number, expected: number) => 90 * (1 - Math.exp((-2 * passed) / expected));

export function left(passed: number, { seconds, sure }: Guess): string {
  return sure && seconds > 10 && passed < seconds ? `About ${Math.ceil((seconds - passed) / 5) * 5} seconds left` : '';
}
