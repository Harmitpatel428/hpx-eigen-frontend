// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_COLOR, contrast, firmColors } from './color';

const COLORS = ['#1F4E5F', '#FFFFFF', '#000000', '#FFE600', '#7A2E3A', '#8FBF9B', '#1D4ED8', '#808080'];

describe('a firm’s colour on our surfaces', () => {
  it('measures contrast the way WCAG does', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
    expect(contrast('#FFFFFF', '#FFFFFF')).toBe(1);
  });

  it.each(COLORS)('%s stays readable on the lightest and darkest surfaces of both themes', (color) => {
    const c = firmColors(color);
    for (const surface of ['#FFFFFF', '#F3F4F6']) {
      expect(contrast(c.lineLight, surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(c.textLight, surface)).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of ['#0A0A0A', '#1C1C1C']) {
      expect(contrast(c.lineDark, surface)).toBeGreaterThanOrEqual(5.5); // thin light lines on black look dimmer than the number says
      expect(contrast(c.textDark, surface)).toBeGreaterThanOrEqual(5.5);
    }
  });

  it('leaves a colour alone when it already reads well', () => {
    expect(firmColors('#1f4e5f').lineLight).toBe('#1F4E5F');
  });

  it.each([null, undefined, '', 'red', '#12', 'url(javascript:alert(1))', '#1F4E5F;background:red'])('falls back to our own ink for %s', (bad) => {
    expect(firmColors(bad)).toEqual(firmColors(DEFAULT_COLOR));
  });
});
