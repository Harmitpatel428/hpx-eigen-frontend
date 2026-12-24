import { describe, it, expect } from 'vitest';
import { FLAT, MAX_SAG, SETTLE_MS, places, sagAt, settledModes, shape, stretches, swing, weightOf } from './clientLine';

const spread = (n: number, days: number) => Array.from({ length: n }, (_, i) => ({ x: (i + 0.5) / n, weight: weightOf(days) }));
const depth = (modes: number[]) => Math.max(...Array.from({ length: 201 }, (_, i) => sagAt(modes, shape(i / 200))));

describe('client line', () => {
  it('is straight with no one overdue, and its ends never move', () => {
    expect(depth(settledModes([]))).toBe(0);
    const modes = settledModes(spread(21, 40));
    expect(sagAt(modes, shape(0))).toBeCloseTo(0, 9);
    expect(sagAt(modes, shape(1))).toBeCloseTo(0, 9);
  });

  it('hangs lower with more clients and with longer waits', () => {
    const d = [spread(1, 5), spread(1, 90), spread(6, 90), spread(15, 90)].map(l => depth(settledModes(l)));
    expect(d[0]).toBeGreaterThan(1);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
    expect(new Set(d).size).toBe(4);
  });

  it('sinks lowest under a single waiting client, wherever they stand', () => {
    for (const x of [0.2, 0.5, 0.8]) {
      const modes = settledModes([{ x, weight: weightOf(30) }]);
      const ys = Array.from({ length: 101 }, (_, i) => sagAt(modes, shape(i / 100)));
      expect(Math.abs(ys.indexOf(Math.max(...ys)) / 100 - x)).toBeLessThan(0.1);
    }
  });

  it.each([21, 150, 1000])('never passes the cap, swing included, with %i clients all overdue', n => {
    const modes = settledModes(spread(n, 200));
    for (let t = 0; t <= 1; t += 0.01) expect(depth(swing(FLAT, modes, t))).toBeLessThanOrEqual(MAX_SAG + 1);
  });

  it('starts from the old shape and has settled within 900 ms', () => {
    const from = settledModes(spread(15, 60)), to = settledModes(spread(14, 60));
    expect(swing(from, to, 0)).toEqual(from);
    const heavy = settledModes(spread(1000, 200));
    expect(Math.abs(depth(swing(FLAT, heavy, SETTLE_MS / 1000)) - depth(heavy))).toBeLessThan(0.6);
  });

  it('gives each department its share, in order, and nobody the same place', () => {
    const s = stretches([14, 5, 1], false);
    expect(s[0].width).toBeGreaterThan(s[1].width);
    expect(s[2].width).toBeGreaterThan(0.15);
    expect(s[2].start + s[2].width).toBeCloseTo(1, 9);
    expect(stretches([14, 5, 1], true).map(x => x.width)).toEqual([1 / 3, 1 / 3, 1 / 3]);
    const xs = s.flatMap((r, i) => places(r, Array(([14, 5, 1])[i]).fill(1)));
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(new Set(xs).size).toBe(20);
  });
});
