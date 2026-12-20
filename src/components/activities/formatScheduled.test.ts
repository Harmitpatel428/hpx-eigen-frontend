import { describe, it, expect } from 'vitest';
import { formatScheduled } from './formatScheduled';

describe('formatScheduled date-only (UTC midnight) follow-ups', () => {
  it('keeps the stored calendar day in any timezone', () => {
    expect(formatScheduled('2030-12-20T00:00:00.000Z')).toBe('20/12/2030');
  });
  it('timed values keep local date and time suffix', () => {
    const d = new Date(2030, 11, 20, 15, 30).toISOString();
    expect(formatScheduled(d)).toMatch(/^20\/12\/2030 · /);
  });
});
