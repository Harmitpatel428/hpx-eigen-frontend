/**
 * The Overview line as a string fixed at both ends (x = 0 and 1), loaded where clients are overdue:
 *
 *   y(x,t) = S · Σ(n=1..5) Aₙ · sin(nπx) · (1 − e^(−6t) · cos(9nt))
 *   Aₙ     = Σ over overdue clients of ln(1 + days late) · sin(nπxᵢ) / n²
 *
 * S never changes with the data, so a lighter day looks lighter.
 */
const N = [1, 2, 3, 4, 5];
/** Pixels per unit of load: fifteen clients late by weeks pull the line about two thirds of the way to the cap. */
const S = 2;
export const MAX_SAG = 96;
/** The line stands still from here on: under half a pixel of movement is left. */
export const SETTLE_MS = 900;

/** S·Aₙ for each mode, in pixels. */
export type Modes = number[];
export interface Load { x: number; weight: number }

export const FLAT: Modes = N.map(() => 0);
export const weightOf = (daysLate: number) => Math.log(1 + daysLate);
export const shape = (x: number): number[] => N.map(n => Math.sin(n * Math.PI * x));
/** Height below the straight line at a point whose `shape(x)` is given. */
export const sagAt = (modes: Modes, s: number[]) => modes.reduce((y, a, k) => y + a * s[k], 0);
/** The modes `t` seconds after the load changed. From FLAT this is the formula above. */
export const swing = (from: Modes, to: Modes, t: number): Modes =>
  to.map((a, k) => a - (a - from[k]) * Math.exp(-6 * t) * Math.cos(9 * N[k] * t));

/** `shape(x)` at 49 even steps. Straight pieces between them stay within a quarter pixel of the curve. */
export const GRID = Array.from({ length: 49 }, (_, i) => shape(i / 48));
const deepest = (modes: Modes) => Math.max(...GRID.map(s => sagAt(modes, s)));

/** The settled line for these loads. Scaled down only if its first swing would pass MAX_SAG. */
export function settledModes(loads: Load[]): Modes {
  const modes = N.map((n, k) => (S / (n * n)) * loads.reduce((a, l) => a + l.weight * shape(l.x)[k], 0));
  let peak = 0;
  for (let t = 0; t <= SETTLE_MS / 1000; t += 0.02) peak = Math.max(peak, deepest(swing(FLAT, modes, t)));
  return peak > MAX_SAG ? modes.map(a => (a * MAX_SAG) / peak) : modes;
}

export interface Stretch { start: number; width: number }
/** A department's share of the line follows its size, but never gets too short to read. */
export function stretches(sizes: number[], equal: boolean): Stretch[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  const raw = sizes.map(n => (equal || total === 0 ? 1 : Math.max(0.2, n / total)));
  const sum = raw.reduce((a, b) => a + b, 0);
  let start = 0;
  return raw.map(r => { const s = { start, width: r / sum }; start += s.width; return s; });
}

/** Evenly spaced places inside a stretch, with room kept free at both ends. `sizes` are relative widths. */
export function places({ start, width }: Stretch, sizes: number[]): number[] {
  const total = sizes.reduce((a, b) => a + b, 0);
  let used = 0;
  return sizes.map(w => { const x = start + width * (0.05 + 0.9 * ((used + w / 2) / total)); used += w; return x; });
}
