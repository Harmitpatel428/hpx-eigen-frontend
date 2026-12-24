/**
 * A firm's engraved seal, drawn by mathematics from its name. No image is stored or downloaded.
 *
 * Every ring is one strand, r(θ) = R + a·sin(nθ), and rotated copies of it. R, a and n come from a
 * hash of the name, so one name always draws one seal. It is decoration: two firms may share a
 * name, so a seal never proves who someone is.
 */
export interface Ring { R: number; a: number; n: number; copies: number }

/** The seal is drawn in a box from -100 to 100. */
const BOX = 200;
const INNER = 27;
const OUTER = 98;
const GAP = 2.4;
/** Pixels between neighbouring lines. Closer than this and the rings blur into a blob. */
const LINE_GAP_PX = 2.7;

const tidy = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** FNV-1a. */
function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return h >>> 0;
}

/** mulberry32: the same numbers every time for the same seed. */
function numbersFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What gives a ring its character: [fewest points, spread, fewest copies, spread]. */
const WAVES = [5, 5, 9, 6];
const BRAID = [13, 7, 4, 3];
const LACE = [26, 13, 2, 2];
const CHARACTERS = [WAVES, BRAID, LACE];

/** Five rings, innermost first: one for each stage a client's file goes through. */
export function sealRings(name: string, sizePx: number): Ring[] {
  const next = numbersFrom(hash(tidy(name)));
  const upTo = (spread: number) => Math.floor(next() * spread);
  const widths = [0, 1, 2, 3, 4].map(() => 0.5 + next() * 1.3);
  const unit = (OUTER - INNER - GAP * 4) / widths.reduce((a, b) => a + b);
  let from = INNER;
  let kind = upTo(3);
  return widths.map((w) => {
    const a = (unit * w) / 2;
    const R = from + a;
    from += unit * w + GAP;
    kind = (kind + 1 + upTo(2)) % 3; // never the same as the ring inside it, so rings can be counted
    const [fewest, spread, copies, more] = CHARACTERS[kind];
    let n = fewest + upTo(spread);
    if (n % 12 === 0) n++; // never the 24 spokes of the Ashoka Chakra
    const steepest = Math.sin(Math.atan((a * n) / R));
    const fit = Math.floor((2 * Math.PI * R * steepest) / (n * LINE_GAP_PX * (BOX / sizePx)));
    return { R, a, n, copies: Math.max(2, Math.min(copies + upTo(more), fit)) };
  });
}

/** One plain ring, for places too small to engrave five. */
export function markRing(name: string): Ring {
  const next = numbersFrom(hash(tidy(name)));
  return { R: 84, a: 13, n: 7 + Math.floor(next() * 5), copies: 3 };
}

export function strandPath({ R, a, n }: Ring): string {
  const steps = Math.max(144, n * 12);
  const points = Array.from({ length: steps }, (_, k) => {
    const t = (2 * Math.PI * k) / steps;
    const r = R + a * Math.sin(n * t);
    return `${+(r * Math.cos(t)).toFixed(2)} ${+(r * Math.sin(t)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}

export const initials = (name: string): string =>
  (name.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*/gu) ?? []).slice(0, 2).map((word) => [...word][0].toUpperCase()).join('');
