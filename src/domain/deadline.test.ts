import { describe, expect, it } from 'vitest';
import cases from './deadline.cases.json';
import { actualError, countOffice, deadlineState, longDay, proposedError, suggestProposed } from './deadline';

const cal = { today: '2027-01-18', workingWeekdays: cases.calendar.workingWeekdays, holidays: cases.calendar.holidays.map(date => ({ date, name: '' })) };
const view = (actualDate: string, proposedDate: string | null) => ({ actualDate, proposedDate, version: 1 });

describe('the same table as the server', () => {
  it.each(cases.suggest as [string, string, string | null][])('Actual Date %s typed on %s: we suggest %s', (actual, today, expected) => {
    expect(suggestProposed(actual, { ...cal, today })).toBe(expected);
  });
  it.each(cases.proposedError as [string, string | null][])('Proposed Date %s: %s', (proposed, expected) => {
    expect(proposedError(proposed, '2027-01-29', cal)).toBe(expected);
  });
  it.each(cases.actualError as [string, string | null][])('Actual Date %s: %s', (actual, expected) => {
    expect(actualError(actual, cal)).toBe(expected);
  });
  it.each(cases.state as [string | null, string | null, string][])('Actual %s, Proposed %s: %s', (actual, proposed, expected) => {
    expect(deadlineState(actual ? view(actual, proposed) : undefined, cal)).toBe(expected);
  });
});

it('names the holiday that closes the office', () => {
  const named = { ...cal, holidays: [{ date: '2027-01-26', name: 'Republic Day' }] };
  expect(proposedError('2027-01-26', '2027-01-29', named)).toBe('The office is closed on 26/01/2027, Republic Day. Choose a working day.');
});

it('counts office days after one day up to and including the other', () => {
  expect(countOffice('2027-01-18', '2027-01-21', cal)).toBe(3);
  expect(countOffice('2027-01-18', '2027-01-29', cal)).toBe(8);
  expect(countOffice('2027-01-18', '2027-01-18', cal)).toBe(0);
});

it('says a day in words', () => expect(longDay('2027-01-29')).toBe('Friday, 29 January 2027'));

it('refuses a Proposed Date with five digits in its year, which sorts between two years as text', () => {
  expect(proposedError('20261-01-25', '2027-01-29', { ...cal, today: '2026-12-28' })).toBe('Check the year of the Proposed Date.');
});
