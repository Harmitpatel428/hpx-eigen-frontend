// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { initials, markRing, sealRings, strandPath } from './engraving';

const NAMES = ['V4UB Solutions', 'Saral Filings', 'श्री गणेश एंटरप्राइजेज', "O'Brien & Søn A/S", '東京税理士法人', 'A', ...Array.from({ length: 300 }, (_, i) => `Firm ${i}`)];
const drawn = (name: string) => JSON.stringify(sealRings(name, 240));

describe('the seal a name draws', () => {
  it('is the same for one name, however it is typed', () => {
    expect(drawn('  v4ub   SOLUTIONS ')).toBe(drawn('V4UB Solutions'));
    expect(drawn('Ｖ4UB Solutions')).toBe(drawn('V4UB Solutions')); // full-width V, as a Japanese keyboard types it
  });

  it('is different for every other name', () => {
    expect(new Set(NAMES.map(drawn)).size).toBe(NAMES.length);
  });

  it('never has 12, 24, 36… points, so it cannot pass for the Ashoka Chakra', () => {
    const points = NAMES.flatMap((n) => [...sealRings(n, 240), markRing(n)]).map((r) => r.n);
    expect(points.filter((n) => n % 12 === 0)).toEqual([]);
  });

  it('keeps its five rings apart, so finished stages can be counted', () => {
    for (const name of NAMES) {
      const rings = sealRings(name, 240);
      expect(rings).toHaveLength(5);
      rings.slice(1).forEach((ring, i) => expect(ring.R - ring.a - (rings[i].R + rings[i].a)).toBeGreaterThan(2));
      expect(rings[0].R - rings[0].a).toBeGreaterThan(26.99); // the initials sit inside
      expect(rings[4].R + rings[4].a).toBeLessThanOrEqual(98.001); // and nothing is cut off at the edge
    }
  });

  it('never packs its lines so close that they blur into a blob', () => {
    for (const size of [120, 168, 240, 320]) for (const name of NAMES) for (const { R, a, n, copies } of sealRings(name, size)) {
      if (copies === 2) continue; // two strands are the fewest that still read as engraving
      const steepest = Math.sin(Math.atan((a * n) / R));
      const gapPx = ((2 * Math.PI * R) / (n * copies)) * steepest * (size / 200);
      expect(gapPx).toBeGreaterThanOrEqual(2.69);
    }
  });

  it('never gives two neighbouring rings the same character, so the eye can tell them apart', () => {
    // waves (few, wide), braid, lace (many, fine): read from the number of points alone
    const character = (n: number) => (n < 10 ? 'waves' : n < 21 ? 'braid' : 'lace');
    for (const name of NAMES) {
      const kinds = sealRings(name, 240).map((r) => character(r.n));
      kinds.slice(1).forEach((kind, i) => expect(kind).not.toBe(kinds[i]));
    }
  });

  it('draws one closed strand along r(θ) = R + a·sin(nθ)', () => {
    const path = strandPath({ R: 50, a: 10, n: 6, copies: 1 });
    expect(path.endsWith('Z')).toBe(true);
    const points = path.slice(1, -1).split('L').map((p) => p.split(' ').map(Number));
    // θ = 0 → r = 50; the first crest is at θ = 90°/6 = 15° → r = 60, that is (57.96, 15.53)
    expect(points[0]).toEqual([50, 0]);
    expect(points.some(([x, y]) => Math.abs(x - 57.96) < 0.02 && Math.abs(y - 15.53) < 0.02)).toBe(true);
    for (const [x, y] of points) {
      expect(Math.hypot(x, y)).toBeCloseTo(50 + 10 * Math.sin(6 * Math.atan2(y, x)), 1);
    }
  });
});

describe('the letters in the seal', () => {
  it.each([
    ['V4UB Solutions', 'VS'],
    ['Saral Filings Private Limited', 'SF'],
    ['zeta', 'Z'],
    ["  O'Brien & Søn A/S", 'OS'],
    ['श्री गणेश एंटरप्राइजेज', 'शग'],
    ['& - .', ''],
  ])('%s → %s', (name, letters) => expect(initials(name)).toBe(letters));
});
