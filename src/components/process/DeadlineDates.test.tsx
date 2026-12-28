import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DeadlineDates } from './DeadlineDates';

afterEach(cleanup);
const cal = { today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [{ date: '2027-01-26', name: 'Republic Day' }] };
const say = (actualDate?: string, proposedDate: string | null = null) => {
  const deadline = actualDate ? { actualDate, proposedDate, noRoomReason: null, source: 'x', version: 1 } : undefined;
  return render(<DeadlineDates deadline={deadline} cal={cal} />).container.textContent!.replace(/\s+/g, ' ');
};

describe('the two dates under a component', () => {
  it.each([
    ['due soon', '2027-01-29', '2027-01-21', 'Due soon · Proposed Date 21/01/2027, 3 office days left', 'GovernmentActual Date 29/01/2027, 8 office days'],
    ['one day left', '2027-01-29', '2027-01-19', 'Due soon · Proposed Date 19/01/2027, 1 office day left', 'GovernmentActual Date 29/01/2027, 8 office days'],
    ['our day is today', '2027-01-29', '2027-01-18', 'Due soon · Proposed Date 18/01/2027, today', 'GovernmentActual Date 29/01/2027, 8 office days'],
    ['past our date', '2027-01-21', '2027-01-15', 'Past Proposed · Proposed Date 15/01/2027, passed. 4 safety days left', 'GovernmentActual Date 21/01/2027, 3 office days'],
    ['the last day', '2027-01-18', '2027-01-11', 'Past Proposed · Proposed Date 11/01/2027, passed. 1 safety day left', 'GovernmentActual Date 18/01/2027, today'],
    ['missed', '2027-01-15', '2027-01-08', 'Past Actual · Proposed Date 08/01/2027, passed', 'GovernmentActual Date 15/01/2027, passed'],
    ['no room', '2027-01-20', null, 'Due soon · No room for a Proposed Date', 'GovernmentActual Date 20/01/2027, 2 office days'],
    ['far away', '2027-02-12', '2027-02-05', 'Not due yet · Proposed Date 05/02/2027, 13 office days left', 'GovernmentActual Date 12/02/2027, 18 office days'],
  ])('%s', (_what, actual, proposed, ours, government) => {
    const text = say(actual, proposed);
    expect(text).toContain(ours);
    expect(text).toContain(government);
  });

  it('nothing typed yet is never shown as safe', () => {
    const text = say();
    expect(text).toContain('Undated · No Proposed Date until the Actual Date is known');
    expect(text).toContain('GovernmentNo Actual Date');
  });

  it('a completed component shows its dates without counting on', () => {
    const { container } = render(<DeadlineDates done cal={cal} deadline={{ actualDate: '2027-01-15', proposedDate: '2027-01-08', noRoomReason: null, source: 'x', version: 1 }} />);
    expect(container.textContent).toBe('Completed · Proposed Date 08/01/2027GovernmentActual Date 15/01/2027');
    expect(render(<DeadlineDates done cal={cal} />).container.textContent).toBe('');
  });
});
