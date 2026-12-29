import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { myNote, StaffDates } from './StaffDates';
import type { ClosingView, HoldView } from '../../types';

afterEach(cleanup);
const cal = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-05', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
const hold = (over: Partial<HoldView> = {}): HoldView => ({ holderName: 'Priya Nair', holding: true, byAssignee: true, answerBy: null, accepted: true, ask: null, refused: null, ...over });
const words = (h: HoldView | null) => { render(<p data-testid="n">{myNote(h)}</p>); const t = screen.getByTestId('n').textContent; cleanup(); return t; };

it('the one thing the person must know', () => {
  expect(words(null)).toBe('');
  expect(words(hold())).toBe('');
  expect(words(hold({ accepted: false, answerBy: '2027-01-05T18:30:00.000Z' }))).toBe('New for you. Press “I have it” by the end of 05/01/2027.');
  expect(words(hold({ holding: false, byAssignee: false, holderName: 'Meera Shah' }))).toBe('Meera Shah holds this now. You still do the work.');
  expect(words(hold({ accepted: false, holding: false, byAssignee: false, holderName: 'Meera Shah' }))).toBe('Meera Shah holds this now. Press “I have it” to say that you do the work.');
  expect(words(hold({ ask: { day: '2027-02-10', reason: 'Bank', byName: 'Priya Nair', answererName: 'Meera Shah' } }))).toBe('You asked for 10/02/2027. Meera Shah has not answered yet.');
  expect(words(hold({ refused: 'Visit the bank' }))).toBe('No more days. Visit the bank');
});
it('filed, sent back, stopped and finished', () => {
  const say = (c: ClosingView, h: HoldView | null = hold({ holderName: 'Meera Shah', holding: false, byAssignee: false })) => { render(<p data-testid="n">{myNote(h, c)}</p>); const t = screen.getByTestId('n').textContent; cleanup(); return t; };
  const filed = { on: '2027-01-05', number: 'GJ-1', byName: 'Priya Nair', mine: true, late: false };
  expect(say({ filed, due: '2027-01-06' })).toBe('You filed it. Meera Shah checks it.');
  expect(say({ filed: { ...filed, mine: false, byName: 'Kavita Rao' } })).toBe('Kavita Rao filed it. Meera Shah checks it.');
  expect(say({ sentBack: 'No such number' }, hold({ accepted: false }))).toBe('Sent back: No such number');
  expect(say({ stopAsked: { reason: null, byName: 'Meera Shah', answererName: 'Anand Joshi', myTurn: false } }, hold())).toBe('Meera Shah asks to stop it. Anand Joshi has not answered yet.');
  expect(say({ filed, checkedByName: 'Meera Shah', round: 1 }, null)).toBe('');
});
it('both dates, large, in words', () => {
  render(<StaffDates deadline={{ actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 }} cal={cal} />);
  expect(screen.getByText('21/01/2027').parentElement!.textContent).toBe('Our Proposed Date21/01/202712 office days left. File by this day.');
  expect(screen.getByText('29/01/2027').parentElement!.textContent).toBe('Government: Actual Date29/01/202718 office days left. The last day the government accepts it.');
});
it('no date yet, no room, and past both', () => {
  const { rerender } = render(<StaffDates cal={cal} />);
  expect(screen.getAllByText('Not set')).toHaveLength(2);
  rerender(<StaffDates deadline={{ actualDate: '2027-01-07', proposedDate: null, version: 1 }} cal={cal} />);
  expect(screen.getByText('No room').parentElement!.textContent).toContain('Too near for one');
  rerender(<StaffDates deadline={{ actualDate: '2027-01-04', proposedDate: '2026-12-28', version: 1 }} cal={cal} />);
  expect(screen.getByText('Passed. File it as soon as you can.')).toBeTruthy();
});
