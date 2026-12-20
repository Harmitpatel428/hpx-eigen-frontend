import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { formatScheduled, isDateOnlyInstant } from './formatScheduled';

// Note: a UTC-midnight value can only differ from its local day in NEGATIVE-offset
// timezones, so the discriminating case sets TZ explicitly below.
describe('formatScheduled', () => {
  it('detects date-only instants', () => {
    expect(isDateOnlyInstant('2030-12-20T00:00:00.000Z')).toBe(true);
    expect(isDateOnlyInstant('2030-12-20T10:15:00.000Z')).toBe(false);
  });
  it('timed values keep local date and time suffix', () => {
    const d = new Date(2030, 11, 20, 15, 30).toISOString();
    expect(formatScheduled(d)).toMatch(/^20\/12\/2030 · /);
  });
  describe('under America/New_York', () => {
    const orig = process.env.TZ;
    beforeAll(() => { process.env.TZ = 'America/New_York'; });
    afterAll(() => { if (orig === undefined) delete process.env.TZ; else process.env.TZ = orig; });
    it('date-only follow-up keeps the stored day (local would be 19/12)', () => {
      expect(new Date('2030-12-20T00:00:00.000Z').getDate()).toBe(19);
      expect(formatScheduled('2030-12-20T00:00:00.000Z')).toBe('20/12/2030');
    });
  });
});
