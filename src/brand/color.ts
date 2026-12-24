import type { CSSProperties } from 'react';

/** A firm chooses any colour. These make it readable on our surfaces without asking the firm. */
export const DEFAULT_COLOR = '#1F4E5F';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (channels: number[]) => `#${channels.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** Mixes the colour with black or white, a little at a time, until it reads on the surface. */
function readable(color: string, surface: string, ratio: number): string {
  const ink = luminance(surface) > 0.5 ? 0 : 255;
  for (let mix = 0; mix < 1; mix += 0.04) {
    const candidate = toHex(rgb(color).map((c) => c + (ink - c) * mix));
    if (contrast(candidate, surface) >= ratio) return candidate;
  }
  return ink ? '#FFFFFF' : '#000000';
}

/** The surface of each theme that is hardest to read on: --bg-muted, and --surface-overlay in the dark. */
const LIGHT = '#F3F4F6';
const DARK = '#1C1C1C';

export function firmColors(color: string | null | undefined) {
  const base = color && /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : DEFAULT_COLOR;
  return {
    lineLight: readable(base, LIGHT, 3),
    textLight: readable(base, LIGHT, 4.5),
    lineDark: readable(base, DARK, 5.5), // thin light lines on black look dimmer than their contrast says
    textDark: readable(base, DARK, 5.5),
  };
}

/** The same four as CSS variables, for an element with class "firm". brand.css picks the pair for the theme. */
export function firmStyle(color?: string | null): CSSProperties {
  const c = firmColors(color);
  return {
    '--firm-line-light': c.lineLight, '--firm-line-dark': c.lineDark,
    '--firm-text-light': c.textLight, '--firm-text-dark': c.textDark,
  } as CSSProperties;
}
