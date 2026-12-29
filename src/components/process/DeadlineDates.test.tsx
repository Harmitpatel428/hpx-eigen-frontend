import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DeadlineDates } from './DeadlineDates';
import type { ClosingView } from '../../types';

afterEach(cleanup);
const cal = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [{ date: '2027-01-26', name: 'Republic Day' }] };
const say = (actualDate?: string, proposedDate: string | null = null) => {
  const deadline = actualDate ? { actualDate, proposedDate, version: 1 } : undefined;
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

  const over = (closing: ClosingView, d: [string, string | null] | null = ['2027-01-29', '2027-01-21'], done = false) =>
    render(<DeadlineDates cal={cal} done={done} closing={closing} deadline={d && { actualDate: d[0], proposedDate: d[1], version: 1 }} />).container.textContent;
  const filed = { on: '2027-01-25', number: 'GJ-SAMPLE-001', byName: 'Ravi Kumar', mine: false, late: false };
  it('filed: the number, and the clock of the government goes on', () => {
    expect(over({ filed, due: '2027-01-26' })).toBe('Filed, to be checked · Filed 25/01/2027, number GJ-SAMPLE-001GovernmentActual Date 29/01/2027, 8 office days');
    expect(over({ filed }, ['2027-01-15', '2027-01-08'])).toContain('Actual Date 15/01/2027, passed');
  });
  it('completed, completed late, and finished before the firm had deadlines', () => {
    expect(over({ filed, checkedByName: 'Meera Shah', round: 1 }, undefined, true)).toBe('Completed · Filed 25/01/2027, number GJ-SAMPLE-001. Checked by Meera Shah.GovernmentActual Date 29/01/2027');
    expect(over({ filed: { ...filed, late: true }, checkedByName: 'Meera Shah', round: 1 }, undefined, true)).toMatch(/^Completed late · Filed/);
    expect(over({ beforeChecks: true, round: 1 }, null, true)).toBe('Completed before deadline checks');
    expect(over({ beforeChecks: true, round: 1 }, ['2027-01-29', '2027-01-21'], true)).toBe('Completed before deadline checksGovernmentActual Date 29/01/2027');
  });
  it('stopped, as staff are told it: no reason, no stray full stop', () => {
    expect(over({ stopped: { reason: null, agreedByName: 'Anand Joshi', late: false }, round: 1 })).toMatch(/^Stopped · Agreed by Anand Joshi\.Government/);
    cleanup();
    expect(over({ stopped: { reason: null, agreedByName: null, late: false }, round: 1 })).toMatch(/^StoppedGovernment/);
  });
  it('stopped: the reason and who agreed; after the Actual Date it says so', () => {
    expect(over({ stopped: { reason: 'The client withdrew.', agreedByName: 'Anand Joshi', late: false }, round: 1 })).toBe('Stopped · The client withdrew. Agreed by Anand Joshi.GovernmentActual Date 29/01/2027');
    expect(over({ stopped: { reason: 'The client withdrew', agreedByName: 'Anand Joshi', late: true }, round: 1 }, null)).toBe('Stopped · After the Actual Date. The client withdrew. Agreed by Anand Joshi.');
  });

  it('a completed component shows its dates without counting on', () => {
    const { container } = render(<DeadlineDates done cal={cal} deadline={{ actualDate: '2027-01-15', proposedDate: '2027-01-08', version: 1 }} />);
    expect(container.textContent).toBe('Completed · Proposed Date 08/01/2027GovernmentActual Date 15/01/2027');
    expect(render(<DeadlineDates done cal={cal} />).container.textContent).toBe('');
  });
});
