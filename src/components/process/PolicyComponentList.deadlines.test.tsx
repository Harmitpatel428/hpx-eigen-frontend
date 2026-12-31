import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PolicyComponentList } from './PolicyComponentList';
import { processService } from '../../services/process.service';
import { toast } from '../notifications/notify';
import type { CaseDeadlines, DocCasePolicyAssignment, HoldView } from '../../types';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', () => ({
  processKeys: { assignees: (p: string) => ['process-assignees', p], componentHistory: (id: string) => ['process-component-history', id] },
  processService: { listAssignees: vi.fn(), assignComponent: vi.fn(), bulkAssignComponents: vi.fn(), changeDates: vi.fn(), refuseMoreDays: vi.fn(), componentHistory: vi.fn() },
}));

const ravi = { id: 'u1', firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@x.com' };
const priya = { id: 'u2', firstName: 'Priya', lastName: 'Nair', email: 'priya@x.com' };
const assignee = { id: 'u1', firstName: 'Ravi', lastName: 'Kumar', emailHandle: 'ravi', eligible: true };
const comp = (selectionId: string, name: string, extra: object = {}) => ({
  selectionId, componentId: `c-${selectionId}`, displayOrder: 0, processStatus: 'NOT_STARTED',
  component: { id: `c-${selectionId}`, name, description: null, isMandatory: true, displayOrder: 0, isActive: true, deletedAt: null }, ...extra,
});
const dl = (actualDate: string, proposedDate: string | null, version = 1) => ({ actualDate, proposedDate, version });
const deadlines = (bySelection: CaseDeadlines['bySelection'] = {}, holders: CaseDeadlines['holders'] = {}): CaseDeadlines => ({
  safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [{ date: '2027-01-26', name: 'Republic Day' }], bySelection, holders,
});
const onAssigned = vi.fn();
const mount = (components: object[], d: CaseDeadlines | undefined, over: object = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <PolicyComponentList documents={[]} phase="window" showBlocked={false} canAssign canSeeHistory caseId="case1" expandable renderExpanded={() => <p>papers</p>}
      assignments={[{ id: 'pa1', caseTypeId: 't1', proposalDate: null, actualDate: null, displayOrder: 0, isPrimary: true, derived: false,
        caseType: { id: 't1', name: 'Policy', key: 'p', status: 'ACTIVE', deletedAt: null }, components }] as unknown as DocCasePolicyAssignment[]}
      deadlines={d} onAssigned={onAssigned} {...over} />
  </QueryClientProvider>,
);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;

beforeEach(() => { vi.clearAllMocks(); vi.mocked(processService.listAssignees).mockResolvedValue([ravi, priya]); });
afterEach(cleanup);

describe('the list', () => {
  it('shows the riskiest first and completed ones last', () => {
    mount([comp('a', 'Safe'), comp('b', 'Undated'), comp('c', 'Missed'), comp('d', 'Finished', { processStatus: 'COMPLETED' }), comp('e', 'Soon')],
      deadlines({ a: dl('2027-02-12', '2027-02-05'), c: dl('2027-01-15', '2027-01-08'), d: dl('2027-01-15', '2027-01-08'), e: dl('2027-01-29', '2027-01-21') }));
    expect(screen.getAllByRole('listitem').map(li => within(li).getByRole('checkbox').getAttribute('aria-label')))
      .toEqual(['Select Missed', 'Select Soon', 'Select Undated', 'Select Safe', 'Select Finished']);
  });
  it('with the two dates alone, Assign asks them first, then the person', async () => {
    mount([comp('b', 'Beta'), comp('a', 'Alpha')], undefined);
    expect(screen.queryByText(/Actual Date/)).toBeNull();
    press('Assign Beta');
    expect(screen.queryByText('Priya Nair')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Next' })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Actual Date'), { target: { value: '2027-01-29' } });
    fireEvent.change(screen.getByLabelText('Proposed Date'), { target: { value: '2027-01-29' } });
    expect(screen.getByRole('alert').textContent).toMatch('before the Actual Date');
    fireEvent.change(screen.getByLabelText('Proposed Date'), { target: { value: '2027-01-21' } });
    press('Next');
    fireEvent.click(await screen.findByText('Priya Nair'));
    press('Assign');
    await waitFor(() => expect(processService.assignComponent).toHaveBeenCalledWith('b', 'u2', { actualDate: '2027-01-29', proposedDate: '2027-01-21' }));
  });
  it('Change dates only for a dated one and only for people who assign; History only for managers', () => {
    const d = deadlines({ a: dl('2027-01-29', '2027-01-21') });
    const { unmount } = mount([comp('a', 'Alpha'), comp('b', 'Beta')], d);
    expect(screen.getAllByRole('button', { name: /Change dates/ })).toHaveLength(1);
    press('Alpha');
    expect(screen.getByRole('button', { name: 'History of Alpha' })).toBeTruthy();
    unmount();
    mount([comp('a', 'Alpha')], d, { canAssign: false, canSeeHistory: false });
    press('Alpha');
    expect(screen.queryByRole('button', { name: /Change dates|History/ })).toBeNull();
    expect(screen.getByText('papers')).toBeTruthy();
  });
});

const held = (over: Partial<HoldView> = {}): HoldView => ({ holderName: 'Meera Shah', holding: false, byAssignee: false, answerBy: null, accepted: true, ask: null, refused: null, step: null, ...over });

describe('who holds it', () => {
  const row = (h?: HoldView) => { mount([comp('a', 'Alpha', { assignee })], deadlines({ a: dl('2027-01-29', '2027-01-21') }, h ? { a: h } : {})); return screen.getByRole('listitem').textContent!; };
  it('is said on the row when it is somebody else than who does the work', () => {
    expect(row(held())).toContain('Ravi KumarHeld by Meera Shah');
  });
  it('is not said twice for the same person, and a new one has a day to press "I have it"', () => {
    expect(row(held({ holderName: 'Ravi Kumar', byAssignee: true }))).not.toContain('Held by');
    cleanup();
    expect(row(held({ byAssignee: true, accepted: false, answerBy: '2027-01-19T18:30:00.000Z' }))).toContain('Not accepted yet, asked by the end of 19/01/2027');
  });
  it('Change dates with a request: "Use" fills it in, "Say no" needs a reason', async () => {
    const ask = { day: '2027-01-25', reason: 'The bank gives it on 24/01', byName: 'Ravi Kumar', answererName: 'Meera Shah' };
    mount([comp('a', 'Alpha', { assignee })], deadlines({ a: dl('2027-01-29', '2027-01-21') }, { a: held({ ask }) }));
    press('Change dates of Alpha');
    expect(await screen.findByText('Ravi Kumar asks for 25/01/2027')).toBeTruthy();
    expect(button('Say no').disabled).toBe(true);
    press('Use 25/01/2027');
    expect(field('Our new Proposed Date').value).toBe('2027-01-25');
    type('Reason', 'Visit the bank today');
    vi.mocked(processService.refuseMoreDays).mockResolvedValue({} as never);
    press('Say no');
    await waitFor(() => expect(processService.refuseMoreDays).toHaveBeenCalledWith('a', 'Visit the bank today'));
    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(processService.changeDates).not.toHaveBeenCalled();
  });
  it('history: a sentence for each new kind', async () => {
    const line = (kind: string, over: object) => ({ id: kind + JSON.stringify(over), at: '2027-01-06T05:00:00.000Z', kind, who: 'Meera Shah', toName: null, fromName: null, ...over });
    vi.mocked(processService.componentHistory).mockResolvedValue([
      line('HOLDER_CHANGED', { who: null, fromName: 'Ravi Kumar', toName: 'Meera Shah', why: 'NO_ANSWER' }), line('HOLDER_CHANGED', { who: null, fromName: null, toName: 'Anand Joshi', why: 'DAY' }),
      line('HOLDER_CHANGED', { fromName: 'Meera Shah', toName: null, why: 'ACT' }), line('ACCEPTED', {}), line('NEXT_STEP', { text: 'Phone the client', day: '2027-01-12' }),
      line('DAYS_ASKED', { day: '2027-01-25', reason: 'Bank' }), line('DAYS_REFUSED', { day: '2027-01-25', reason: 'Visit the bank.' }),
    ]);
    mount([comp('a', 'Alpha', { assignee })], deadlines({ a: dl('2027-01-29', '2027-01-21') }, { a: held() }));
    press('Alpha'); press('History of Alpha');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/pressed “I have it”/);
    expect(within(dialog).getByText('Held by Meera Shah. Ravi Kumar does the work.')).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent!.replace('06/01/2027, 10:30', ''))).toEqual([
      'Holder changed from Ravi Kumar to Meera Shah. Ravi Kumar did not answer in time.', 'Holder is Anand Joshi. The day came for it.',
      'Holder Meera Shah does not have to act on it any more.', 'Meera Shah pressed “I have it”.', 'Meera Shah next step: Phone the client, on 12/01/2027.',
      'Meera Shah asked for 25/01/2027 as Proposed Date. Reason: Bank.', 'Meera Shah said no to 25/01/2027. Reason: Visit the bank.',
    ]);
  });
});

describe('filed, asked to stop, finished', () => {
  const filed = { on: '2027-01-15', number: 'GJ-1', byName: 'Ravi Kumar', mine: false, late: false };
  const all = (closing: CaseDeadlines['closing'], holders: CaseDeadlines['holders'] = {}, over: object = {}) => {
    const d = dl('2027-01-29', '2027-01-21');
    return mount([comp('a', 'Alpha', { assignee }), comp('b', 'Beta', { assignee }), comp('c', 'Gamma', { assignee, processStatus: closing?.c?.filed ? 'COMPLETED' : 'NOT_STARTED' })], { ...deadlines({ a: d, b: d, c: d }, holders), closing }, over);
  };
  const acts = (name: string) => within(screen.getByRole('button', { name }).closest('li')!).queryAllByRole('button').map(b => b.textContent).slice(1);
  it('buttons: the check only for whose turn it is, nothing on a filing somebody else checks or on what is over', () => {
    all({ a: { filed }, b: { filed } }, { a: held({ holding: true }), b: held() });
    expect([acts('Alpha'), acts('Beta'), acts('Gamma')]).toEqual([['Check filing'], [], ['Change dates', 'Reassign']]);
    cleanup();
    all({ b: { stopped: { reason: 'Withdrew', agreedByName: 'Anand', late: false }, round: 1 }, c: { filed, checkedByName: 'Meera Shah', round: 1 } });
    expect([acts('Alpha'), acts('Beta'), acts('Gamma')]).toEqual([['Change dates', 'Reassign'], ['New date'], ['New date']]);
  });
  it('"New date" on what is over: also on a completed case, never without the right to assign', async () => {
    const closing = { a: { stopped: { reason: 'Withdrew', agreedByName: 'Anand', late: false }, round: 1 } };
    all(closing, {}, { phase: 'frozen' });
    expect([acts('Alpha'), acts('Beta')]).toEqual([['New date'], []]);
    press('New date: Alpha');
    expect(await screen.findByText('This starts a new round. The old round stays in the history as it is. The case opens again.')).toBeTruthy();
    expect(screen.getByText('Ravi Kumar does the work again and is asked to press “I have it”.')).toBeTruthy();
    cleanup();
    all(closing, {}, { phase: 'frozen', canAssign: false });
    expect(acts('Alpha')).toEqual([]);
  });
  it('a request to stop: "Answer request" only for who is asked, and everybody reads who asks', () => {
    const asked = (myTurn: boolean) => ({ stopAsked: { reason: 'Withdrew', byName: 'Kavita Rao', answererName: 'Meera Shah', myTurn } });
    all({ a: asked(true), b: asked(false) }, { a: held(), b: held() });
    expect([acts('Alpha'), acts('Beta')]).toEqual([['Answer request'], ['Change dates', 'Reassign']]);
    expect(screen.getAllByText('Kavita Rao asks to stop it')).toHaveLength(2);
  });
  it('who may check but not assign still gets the button', () => {
    all({ a: { filed } }, { a: held({ holding: true }) }, { canAssign: false });
    expect(acts('Alpha')).toEqual(['Check filing']);
  });
  it('chips "Filed" and "Stopped"; filed stands after Due soon, what is over last', () => {
    all({ a: { stopped: { reason: 'Withdrew', agreedByName: 'Anand', late: false }, round: 1 }, b: { filed } });
    expect(screen.getAllByRole('listitem').map(li => within(li).getByRole('checkbox').getAttribute('aria-label'))).toEqual(['Select Gamma', 'Select Beta', 'Select Alpha']);
    expect([screen.getByText('Filed'), screen.getAllByText('Stopped')]).toBeTruthy();
  });
  it('"Select all" leaves what is filed or over out', () => {
    all({ a: { filed }, b: { stopped: { reason: 'Withdrew', agreedByName: 'Anand', late: false }, round: 1 } });
    fireEvent.click(screen.getByLabelText('Select all in Policy'));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(field('Select Alpha').disabled).toBe(true);
    expect(field('Select all in Policy').checked).toBe(true);
  });
  it('history: a sentence for each new kind, and the round it began', async () => {
    const line = (kind: string, over: object) => ({ id: kind, round: 1, at: '2027-01-06T05:00:00.000Z', kind, who: 'Meera Shah', toName: null, fromName: null, ...over });
    vi.mocked(processService.componentHistory).mockResolvedValue([
      line('NEW_ROUND', { round: 2, actualDate: '2027-03-31', proposedDate: '2027-03-19', source: 'Letter 2' }), line('STOP_AGREED', { reason: 'Withdrew' }), line('STOP_REFUSED', { reason: 'They want it' }), line('STOP_ASKED', { reason: 'Withdrew' }),
      line('CHECKED', { number: 'GJ-1', late: false }), line('SENT_BACK', { number: 'GJ-1', reason: 'No such number' }), line('FILED', { number: 'GJ-1', filedOn: '2027-01-05', file: 'slip.pdf', filingId: 'f 1' }),
    ]);
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    mount([comp('a', 'Alpha', { assignee })], deadlines({ a: dl('2027-01-29', '2027-01-21') }, { a: held() }));
    press('Alpha'); press('History of Alpha');
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(/slip\.pdf/);
    expect(within(dialog).getAllByRole('listitem').map(li => li.textContent!.replace('06/01/2027, 10:30Meera Shah ', ''))).toEqual([
      'started round 2. Actual Date 31/03/2027, Proposed Date 19/03/2027. Source: Letter 2.', 'agreed to stop it. Reason: Withdrew.', 'did not agree to stop it. Reason: They want it.', 'asked to stop it. Reason: Withdrew.',
      'checked number GJ-1 on the government site: right. Completed.', 'sent the filing back. Number GJ-1. Wrong: No such number.', 'filed it: number GJ-1, dated 05/01/2027, proof slip.pdf.',
    ]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'slip.pdf' }));
    expect(opened).toHaveBeenCalledWith('/documents/process-file/f%201/preview', '_blank', 'noopener');
  });
});

describe('assign with both dates', () => {
  const open = async (components = [comp('a', 'Alpha')]) => { mount(components, deadlines()); press('Assign Alpha'); await screen.findByText('Priya Nair'); };

  it('suggests our date, asks for everything, and says the date in words before saving', async () => {
    vi.mocked(processService.assignComponent).mockResolvedValue({} as never);
    await open();
    expect(field('Our Proposed Date').disabled).toBe(true);
    type('Government: Actual Date', '2027-01-29');
    expect(field('Our Proposed Date').value).toBe('2027-01-21');
    expect(screen.getByText('5 safety days between the two dates.')).toBeTruthy();
    fireEvent.click(screen.getByText('Priya Nair'));
    expect(button('Assign').disabled).toBe(true);
    type('Where did you read the Actual Date?', 'Letter EC/104, page 2');
    press('Assign');

    const last = within(screen.getByRole('dialog', { name: 'Is this the government’s date?' }));
    expect(last.getByText('Friday, 29 January 2027')).toBeTruthy();
    expect(last.getByText('8 office days from today')).toBeTruthy();
    expect(last.getByText('Read in: Letter EC/104, page 2')).toBeTruthy();
    expect(last.getByText('Our Proposed Date: 21/01/2027')).toBeTruthy();
    press('Go back');
    expect(processService.assignComponent).not.toHaveBeenCalled();
    expect(field('Government: Actual Date').value).toBe('2027-01-29');

    press('Assign');
    const yes = button('Yes, this is right');
    fireEvent.click(yes); fireEvent.click(yes);
    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(processService.assignComponent).toHaveBeenCalledTimes(1);
    expect(processService.assignComponent).toHaveBeenCalledWith('a', 'u2', { actualDate: '2027-01-29', proposedDate: '2027-01-21', source: 'Letter EC/104, page 2' });
  });

  it('keeps a Proposed Date typed by hand and says when it cannot be', async () => {
    await open();
    type('Government: Actual Date', '2027-01-29');
    type('Our Proposed Date', '2027-01-27');
    expect(screen.getByText('Keep at least 3 safety days. The latest day you can choose is 25/01/2027.')).toBeTruthy();
    type('Where did you read the Actual Date?', 'x');
    expect(field('Our Proposed Date').value).toBe('2027-01-27');
  });

  it('a component that has a person but no dates: the same person can be kept', async () => {
    vi.mocked(processService.assignComponent).mockResolvedValue({} as never);
    await open([comp('a', 'Alpha', { assignee })]);
    type('Government: Actual Date', '2027-01-29');
    type('Where did you read the Actual Date?', 'x');
    expect(button('Assign').disabled).toBe(false);
    press('Assign'); press('Yes, this is right');
    await waitFor(() => expect(processService.assignComponent).toHaveBeenCalledWith('a', 'u1', expect.objectContaining({ actualDate: '2027-01-29' })));
  });

  it('no room asks why; a day that has passed is said plainly; a wrong year is refused', async () => {
    await open();
    fireEvent.click(screen.getByText('Priya Nair'));
    type('Where did you read the Actual Date?', 'x');
    type('Government: Actual Date', '2027-01-20');
    expect(button('Assign').disabled).toBe(true);
    type('Why is there no room?', 'The client came today');
    press('Assign');
    expect(screen.getByText('Our Proposed Date: No room')).toBeTruthy();
    press('Go back');
    type('Government: Actual Date', '2027-01-15');
    expect(screen.queryByLabelText('Why is there no room?')).toBeNull();
    press('Assign');
    expect(screen.getByText('This day has already passed')).toBeTruthy();
    press('Go back');
    type('Government: Actual Date', '9999-01-29');
    expect(screen.getByText('Check the year of the Actual Date.')).toBeTruthy();
    expect(button('Assign').disabled).toBe(true);
  });

  it('somebody else was first: the window stays and the case is loaded again', async () => {
    vi.mocked(processService.assignComponent).mockRejectedValue(new Error('Refresh and try again.'));
    await open();
    fireEvent.click(screen.getByText('Priya Nair'));
    type('Government: Actual Date', '2027-01-29');
    type('Where did you read the Actual Date?', 'x');
    press('Assign'); press('Yes, this is right');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Refresh and try again.'));
    expect(onAssigned).toHaveBeenCalled();
    expect(field('Government: Actual Date').value).toBe('2027-01-29');
  });

  it('several that already have this person: says the dates were saved, not that nothing changed', async () => {
    vi.mocked(processService.bulkAssignComponents).mockResolvedValue({ caseId: 'case1', assignedTo: 'u2', changed: 0, unchanged: 2 });
    mount([comp('a', 'Alpha'), comp('b', 'Beta')], deadlines({}));
    fireEvent.click(screen.getByLabelText('Select all in Policy'));
    press('Assign to…');
    fireEvent.click(await screen.findByText('Priya Nair'));
    for (const n of ['Alpha', 'Beta']) { type(`Actual Date of ${n}`, '2027-01-29'); type(`Source for ${n}`, 'Letter 1'); }
    press('Assign 2 components'); press('Yes, this is right');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Dates saved for 2 components'));
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('several: each undated one gets its own dates, a dated one keeps its own', async () => {
    vi.mocked(processService.bulkAssignComponents).mockResolvedValue({ caseId: 'case1', assignedTo: 'u2', changed: 3, unchanged: 0 });
    mount([comp('a', 'Alpha'), comp('b', 'Beta'), comp('c', 'Gamma')], deadlines({ c: dl('2027-02-12', '2027-02-05') }));
    fireEvent.click(screen.getByLabelText('Select all in Policy'));
    press('Assign to…');
    fireEvent.click(await screen.findByText('Priya Nair'));
    type('Actual Date of Alpha', '2027-01-29'); type('Source for Alpha', 'Letter 1');
    type('Actual Date of Beta', '2027-01-20'); type('Source for Beta', 'Letter 2');
    expect(screen.getByText('No room for a Proposed Date. Assign this one by itself.')).toBeTruthy();
    expect(button('Assign 3 components').disabled).toBe(true);
    type('Actual Date of Beta', '2027-02-12');
    press('Assign 3 components');
    expect(screen.getByRole('dialog', { name: 'Are these the government’s dates?' })).toBeTruthy();
    press('Yes, this is right');
    await waitFor(() => expect(processService.bulkAssignComponents).toHaveBeenCalledWith('case1', ['a', 'b', 'c'], 'u2', [
      { selectionId: 'a', actualDate: '2027-01-29', proposedDate: '2027-01-21', source: 'Letter 1' },
      { selectionId: 'b', actualDate: '2027-02-12', proposedDate: '2027-02-05', source: 'Letter 2' },
    ]));
  });
});

describe('change dates', () => {
  const open = (d = dl('2027-01-29', '2027-01-21', 4)) => { mount([comp('a', 'Alpha', { assignee })], deadlines({ a: d })); press('Change dates of Alpha'); };

  it('says how many safety days a later Proposed Date spends, and needs a reason', async () => {
    vi.mocked(processService.changeDates).mockResolvedValue({} as never);
    open();
    expect(button('Save').disabled).toBe(true);
    type('Our new Proposed Date', '2027-01-25');
    expect(screen.getByText('Moving to 25/01/2027 spends 2 of 5 safety days. 3 left.')).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
    type('Reason', 'One paper is late');
    press('Save');
    await waitFor(() => expect(onAssigned).toHaveBeenCalled());
    expect(processService.changeDates).toHaveBeenCalledWith('a', { version: 4, reason: 'One paper is late', proposedDate: '2027-01-25' });
  });

  it('an earlier one adds safety days; the same date and a wrong one cannot be saved', () => {
    open();
    type('Reason', 'x');
    type('Our new Proposed Date', '2027-01-20');
    expect(screen.getByText('Moving to 20/01/2027 adds 1 safety day.')).toBeTruthy();
    type('Our new Proposed Date', '2027-01-21');
    expect(screen.getByText('This is the same date.')).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
    type('Our new Proposed Date', '2027-01-26');
    expect(screen.getByText('The office is closed on 26/01/2027, Republic Day. Choose a working day.')).toBeTruthy();
    expect(button('Save').disabled).toBe(true);
  });

  it('a new Actual Date: our date stays when it still fits, and both are saved after the last look', async () => {
    vi.mocked(processService.changeDates).mockResolvedValue({} as never);
    open();
    press('Actual Date');
    type('Government: new Actual Date', '2027-02-12');
    expect(field('Our Proposed Date after this change').value).toBe('2027-01-21');
    type('What changed, and where did you read it?', 'Letter EC/120');
    press('Save');
    expect(screen.getByText('Before: Friday, 29 January 2027')).toBeTruthy();
    expect(screen.getByText('Reason: Letter EC/120')).toBeTruthy();
    expect(processService.changeDates).not.toHaveBeenCalled();
    press('Yes, this is right');
    await waitFor(() => expect(processService.changeDates).toHaveBeenCalledWith('a',
      { version: 4, reason: 'Letter EC/120', actualDate: '2027-02-12', proposedDate: '2027-01-21' }));
  });

  it('a new Actual Date that is nearer brings a new suggestion, or none when there is no room', () => {
    open();
    press('Actual Date');
    type('Government: new Actual Date', '2027-01-22');
    expect(field('Our Proposed Date after this change').value).toBe('2027-01-18');
    type('Government: new Actual Date', '2027-01-20');
    expect(field('Our Proposed Date after this change').value).toBe('');
    expect(field('Our Proposed Date after this change').disabled).toBe(true);
    type('What changed, and where did you read it?', 'x');
    expect(button('Save').disabled).toBe(false);
    type('Government: new Actual Date', '9999-01-20');
    expect(button('Save').disabled).toBe(true);
  });

  it('when no Proposed Date fits any more, it starts with the Actual Date', () => {
    open(dl('2027-01-20', '2027-01-15'));
    expect(screen.getByLabelText('Government: new Actual Date')).toBeTruthy();
    press('Proposed Date');
    expect(field('Our new Proposed Date').disabled).toBe(true);
  });

  it('a refused save says why, keeps what was typed and loads the case again', async () => {
    vi.mocked(processService.changeDates).mockRejectedValue(new Error('Refresh and try again.'));
    open();
    type('Our new Proposed Date', '2027-01-25'); type('Reason', 'x'); press('Save');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Refresh and try again.'));
    expect(onAssigned).toHaveBeenCalled();
    expect(field('Our new Proposed Date').value).toBe('2027-01-25');
  });
});

describe('the history', () => {
  const open = () => { mount([comp('a', 'Alpha')], deadlines({ a: dl('2027-02-12', '2027-01-25') })); press('Alpha'); press('History of Alpha'); };
  const line = (id: string, kind: string, over: object) => ({ id, at: '2027-01-04T05:32:00.000Z', kind, who: 'Meera Shah', toName: null, fromName: null, ...over });

  it('tells every change in words, newest first as the server sends it', async () => {
    vi.mocked(processService.componentHistory).mockResolvedValue([
      line('4', 'ACTUAL_CHANGED', { actualDate: '2027-02-12', proposedDate: null, reason: 'Letter EC/120', before: { actualDate: '2027-01-29', proposedDate: '2027-01-25' } }),
      line('3', 'PROPOSED_CHANGED', { actualDate: '2027-01-29', proposedDate: '2027-01-25', reason: 'One paper is late', before: { actualDate: '2027-01-29', proposedDate: '2027-01-21' } }),
      line('2', 'GIVEN', { toName: 'Priya Nair', fromName: 'Ravi Kumar' }),
      line('1', 'GIVEN', { toName: 'Ravi Kumar', actualDate: '2027-01-29', proposedDate: '2027-01-21', source: 'Letter EC/104' }),
      line('0', 'DATED', { actualDate: '2027-01-20', proposedDate: null, noRoomReason: 'The client came late', source: 'Portal' }),
    ]);
    open();
    const box = within(await screen.findByRole('dialog', { name: 'History' }));
    await box.findByText(/Letter EC\/120/);
    expect(box.getAllByRole('listitem').map(li => li.textContent)).toEqual([
      '04/01/2027, 11:02Meera Shah changed the Actual Date from 29/01/2027 to 12/02/2027. Proposed Date before 25/01/2027, now no room. Reason: Letter EC/120.',
      '04/01/2027, 11:02Meera Shah changed the Proposed Date from 21/01/2027 to 25/01/2027. Reason: One paper is late.',
      '04/01/2027, 11:02Meera Shah gave it to Priya Nair. Before: Ravi Kumar.',
      '04/01/2027, 11:02Meera Shah gave it to Ravi Kumar. Actual Date 29/01/2027, Proposed Date 21/01/2027. Source: Letter EC/104.',
      '04/01/2027, 11:02Meera Shah set the dates. Actual Date 20/01/2027, no room for a Proposed Date: The client came late. Source: Portal.',
    ]);
  });

  it('empty and failed each say so', async () => {
    vi.mocked(processService.componentHistory).mockResolvedValue([]);
    open();
    expect(await screen.findByText('Nothing yet. The first line comes with the first date.')).toBeTruthy();
    cleanup();
    vi.mocked(processService.componentHistory).mockRejectedValue(new Error('boom'));
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });
});
