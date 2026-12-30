import { afterEach, describe, expect, it, vi } from 'vitest';
import { byUrgency, dueOf, todayInIndia, type DuePart } from './due';

const today = '2026-12-30';
const on = (proposedDate: string | null, actualDate = '2027-06-01'): DuePart => ({ processStatus: 'IN_PROGRESS', deadline: { actualDate, proposedDate } });
afterEach(() => vi.useRealTimers());

describe('how urgent a component is', () => {
  it.each([
    ['2026-12-26', 'over', 'Overdue, 4 days late'], ['2026-12-29', 'over', 'Overdue, 1 day late'],
    ['2026-12-30', 'urgent', 'Urgent, due today'], ['2026-12-31', 'urgent', 'Urgent, 1 day left'], ['2027-01-01', 'urgent', 'Urgent, 2 days left'],
    ['2027-01-02', 'soon', 'Due soon, 3 days left'], ['2027-01-06', 'soon', 'Due soon, 7 days left'], ['2027-01-07', 'track', 'On track, 8 days left'],
  ])('Proposed Date %s: %s', (day, kind, words) => expect(dueOf(on(day), today, false)).toMatchObject({ kind, words }));

  it('counts to the Actual Date when there is only that one', () => expect(dueOf(on(null, '2027-01-01'), today, false).words).toBe('Urgent, 2 days left'));
  it('without dates: who can set them reads something else than who waits', () => {
    expect(dueOf({ processStatus: 'IN_PROGRESS' }, today, true).words).toBe('Needs dates');
    expect(dueOf({ processStatus: 'IN_PROGRESS' }, today, false).words).toBe('Waiting for dates');
    expect(dueOf({ processStatus: 'NOT_STARTED', assigned: false }, today, true).words).toBe('Assign somebody first');
  });
  it('completed: the stored result, and no claim without dates', () => {
    const done = (daysLate: number | null) => dueOf({ processStatus: 'COMPLETED', result: { on: null, proposedDate: null, actualDate: null, daysLate } }, today, false).words;
    expect([done(0), done(1), done(3), done(null)]).toEqual(['Completed on time', 'Completed, 1 day late', 'Completed, 3 days late', 'Completed, no dates']);
  });
  it('order: overdue, due in 7 days, without dates, on track, completed', () => {
    const list = [on('2027-02-01'), { processStatus: 'COMPLETED' as const }, {}, on('2027-01-03'), on('2026-12-30'), on('2026-12-29'), on('2026-12-01')].map(p => dueOf(p, today, true));
    expect(list.sort(byUrgency).map(d => d.words)).toEqual(['Overdue, 29 days late', 'Overdue, 1 day late', 'Urgent, due today', 'Due soon, 4 days left', 'Needs dates', 'On track, 33 days left', 'Completed, no dates']);
  });
  it('a new day starts at midnight in India', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T18:29:00Z')); expect(todayInIndia()).toBe('2026-12-30');
    vi.setSystemTime(new Date('2026-12-30T18:31:00Z')); expect(todayInIndia()).toBe('2026-12-31');
  });
});
