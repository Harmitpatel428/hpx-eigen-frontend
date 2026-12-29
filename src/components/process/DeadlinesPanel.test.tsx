import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeadlinesPanel } from './DeadlinesPanel';
import { processService } from '../../services/process.service';
import { toast } from '../notifications/notify';
import type { DeadlineLine, DeadlineList, HoldView } from '../../types';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', async (original) => {
  const real = await original<typeof import('../../services/process.service')>();
  return { ...real, processService: { deadlineList: vi.fn(), closeDeadlineList: vi.fn(), nextStep: vi.fn(), changeDates: vi.fn(), refuseMoreDays: vi.fn(), assignComponent: vi.fn(), listAssignees: vi.fn(), firstDates: vi.fn(), componentHistory: vi.fn(), closing: vi.fn(), askToStop: vi.fn() } };
});
const service = vi.mocked(processService);
const calendar = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
const hold = (over: Partial<HoldView> = {}): HoldView => ({ holderName: 'Meera Shah', holding: false, byAssignee: false, answerBy: null, accepted: true, ask: null, refused: null, step: null, ...over });
const line = (name: string, over: Partial<DeadlineLine> = {}): DeadlineLine => ({
  selectionId: `s-${name}`, caseId: `c-${name}`, componentName: name, policyName: 'MSME', caseNumber: 'HPX-1', companyName: `${name} Ltd`, clientName: 'Asha Rao', inProcess: true,
  state: 'DUE_SOON', processStatus: 'NOT_STARTED', assignee: { id: 'u1', name: 'Ravi Kumar', silentSince: null }, deadline: { actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 },
  noRoomReason: null, holder: hold(), received: 0, total: 2, closedDay: false, yearConfirmed: true, decided: false, decision: null, ...over,
});
const asked = hold({ ask: { day: '2027-01-25', reason: 'Bank', byName: 'Ravi Kumar', answererName: 'Meera Shah' } });
const list = (lines: DeadlineLine[], over: Partial<DeadlineList> = {}): DeadlineList => ({
  day: '2027-01-18', counts: { decide: lines.length, soon: 3, undated: 1, closed: 2, late: 0, open: 9 }, total: lines.length, decided: lines.filter(l => l.decided).length, page: 1, pageSize: 50, complete: true,
  closed: null, mayClose: true, closers: ['Anand Joshi'], then: { at: '13:00', name: 'Sunita Rao' }, calendar, lines, ...over,
});
const onOpenCase = vi.fn();
const mount = async (first: DeadlineList, props: object = {}) => {
  service.deadlineList.mockResolvedValue(first);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><DeadlinesPanel canAssign documentation onOpenCase={onOpenCase} {...props} /></QueryClientProvider>);
  await screen.findByText(/decided\.|Nothing needs|Closed by/);
  return client;
};
const press = (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => fireEvent.click(at.getByRole('button', { name }));
const lines = () => screen.getAllByRole('listitem');
const labels = (li: HTMLElement) => within(li).getAllByRole('button').map(b => b.textContent);

beforeEach(() => { vi.clearAllMocks(); service.listAssignees.mockResolvedValue([{ id: 'u2', firstName: 'Priya', lastName: 'Nair', email: 'p@x.com' }]); });
afterEach(cleanup);

describe('the lines', () => {
  it('four lists with their counts, 50 at a time', async () => {
    await mount(list([line('Duty')], { total: 120 }));
    expect(['Decide today', 'Coming up', 'Undated', 'Closed'].map(n => screen.getByRole('button', { name: new RegExp(`^${n}`) }).textContent)).toEqual(['Decide today1', 'Coming up3', 'Undated1', 'Closed2']);
    expect(screen.getByText('1 to 50 of 120')).toBeTruthy();
    press('Next');
    await waitFor(() => expect(service.deadlineList).toHaveBeenLastCalledWith('decide', 2));
    press(/^Coming up/);
    await waitFor(() => expect(service.deadlineList).toHaveBeenLastCalledWith('soon', 1));
  });
  it('the main button fits the line; a next step on every line but a request; "Enter filing" when it is late or all papers are here; "Stop" when it is late or undated', async () => {
    await mount(list([line('Asked', { holder: asked }), line('Undated', { state: 'UNDATED', deadline: null }), line('Holiday', { closedDay: true }), line('Near'), line('Papers', { received: 2 }), line('Late', { state: 'PAST_ACTUAL', deadline: { actualDate: '2027-01-15', proposedDate: '2027-01-08', version: 1 } })]));
    expect(lines().map(li => labels(li).slice(2))).toEqual([['Answer request'], ['Enter date', 'Next step', 'Stop'], ['Change dates', 'Next step'], ['Give to…', 'Next step'], ['Enter filing', 'Next step'], ['Enter filing', 'Next step', 'Stop']]);
  });
  const filed = { on: '2027-01-15', number: 'GJ-1', byName: 'Ravi Kumar', mine: false, late: false };
  it('a check and an answer wait for the right person; the others may give a next step', async () => {
    const ask = (myTurn: boolean) => ({ stopAsked: { reason: 'Withdrew', byName: 'Kavita Rao', answererName: 'Meera Shah', myTurn } });
    await mount(list([
      line('Mine', { state: 'FILED', closing: { filed, due: '2027-01-18' }, holder: hold({ holding: true }) }), line('Theirs', { state: 'FILED', closing: { filed, due: '2027-01-19' } }),
      line('Asked', { closing: ask(true) }), line('Waits', { closing: ask(false) }), line('Back', { closing: { sentBack: 'No such number' } }),
    ]));
    expect(lines().map(li => labels(li).slice(2))).toEqual([['Check filing', 'Next step'], ['Next step'], ['Answer request'], ['Next step'], ['Give to…', 'Next step']]);
    expect(lines().map(li => li.querySelector('.dl-why')!.textContent)).toEqual([
      'Held by you. Ravi Kumar filed it. The check is due today.', 'Held by Meera Shah. Ravi Kumar filed it. The check is due by 19/01/2027.',
      'Held by Meera Shah. Kavita Rao asks to stop it. Withdrew', 'Held by Meera Shah. Kavita Rao asks to stop it. Withdrew',
      'Held by Meera Shah. Ravi Kumar does the work. The filing was sent back: No such number',
    ]);
  });
  it('the case is not in Process yet: its filing can be entered all the same', async () => {
    const first = list([line('Late', { inProcess: false, state: 'PAST_ACTUAL', deadline: { actualDate: '2027-01-11', proposedDate: null, version: 1 } }), line('Near', { inProcess: false }), line('Undated', { inProcess: false, state: 'UNDATED', deadline: null })]);
    await mount(first);
    expect(lines().map(li => labels(li).slice(2))).toEqual([['Enter filing', 'Next step', 'Stop'], ['Change dates', 'Next step', 'Enter filing'], ['Enter date', 'Next step', 'Stop']]);
    service.deadlineList.mockResolvedValue(list([line('Later', { inProcess: false, state: 'NOT_DUE' })]));
    press(/^Coming up/);
    await screen.findByText('Later');
    expect(labels(lines()[0]!).slice(2)).toEqual(['Change dates', 'Enter filing']);
  });
  it('who filed it is never offered its check, also when nobody else is left', async () => {
    await mount(list([line('Own', { state: 'FILED', closing: { filed: { ...filed, mine: true } }, holder: hold({ holding: true }) })]));
    expect(labels(lines()[0]!).slice(2)).toEqual(['Next step']);
    expect(lines()[0]!.querySelector('.dl-why')!.textContent).toBe('You filed it. Somebody else has to check it.');
  });
  it('a decided line keeps the button of the person whose turn it is', async () => {
    const done = { decided: true, decision: { kind: 'FILED', who: null, toName: null, text: null, number: 'GJ-1', day: null, actualDate: null, proposedDate: null } }, ask = { stopAsked: { reason: 'Withdrew', byName: 'Kavita Rao', answererName: 'Meera Shah', myTurn: true } };
    await mount(list([
      line('Mine', { ...done, state: 'FILED', closing: { filed }, holder: hold({ holding: true }) }), line('Theirs', { ...done, state: 'FILED', closing: { filed } }),
      line('Asked', { decided: true, decision: { ...done.decision, kind: 'NEXT_STEP', text: 'Phone', day: '2027-01-19' }, closing: ask }),
    ]));
    expect(lines().map(li => labels(li).slice(2))).toEqual([['Check filing'], [], ['Answer request']]);
  });
  it('Closed: completed late and stopped, without buttons', async () => {
    await mount(list([]));
    service.deadlineList.mockResolvedValue(list([line('A', { state: 'COMPLETED', processStatus: 'COMPLETED', holder: null, closing: { filed: { ...filed, late: true }, checkedByName: 'Meera Shah', round: 1 } }), line('B', { state: 'STOPPED', holder: null, deadline: null, closing: { stopped: { reason: 'Withdrew', agreedByName: 'Anand Joshi', late: false }, round: 1 } })]));
    press(/^Closed/);
    await screen.findByText('Completed late');
    expect(lines().map(li => labels(li).slice(2))).toEqual([['New date'], ['New date']]);
    expect(lines()[1]!.textContent).toContain('Withdrew. Agreed by Anand Joshi.');
  });
  it('"New date" only for who may assign; the window knows whether the case opens again and who does the work', async () => {
    const done = line('A', { state: 'COMPLETED', processStatus: 'COMPLETED', inProcess: false, holder: null, assignee: null, reopens: true, doesName: 'Ravi Kumar', closing: { checkedByName: 'Meera Shah', round: 1 } });
    await mount(list([done]), { canAssign: false });
    expect(labels(lines()[0]!).slice(2)).toEqual([]);
    cleanup();
    await mount(list([done]));
    press('New date: A, A Ltd');
    expect(await screen.findByText('This starts a new round. The old round stays in the history as it is. The case opens again.')).toBeTruthy();
    expect(screen.getByText('Ravi Kumar does the work again and is asked to press “I have it”.')).toBeTruthy();
  });
  it('Stop: asked from the line; it stays open until the other person agrees', async () => {
    service.closing.mockResolvedValue({ secondName: 'Anand Joshi', agreesName: 'Anand Joshi', checkBy: '2027-01-19', filing: null, stop: null, usedOn: null });
    service.askToStop.mockResolvedValue({ stopId: 'x', answererName: 'Anand Joshi' });
    await mount(list([line('Late', { state: 'PAST_ACTUAL', deadline: { actualDate: '2027-01-15', proposedDate: '2027-01-08', version: 1 } })]));
    press('Stop: Late, Late Ltd');
    fireEvent.change(await screen.findByLabelText('Why will it not be filed?'), { target: { value: 'Withdrew' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Ask Anand to agree' }));
    await waitFor(() => expect(service.askToStop).toHaveBeenCalledWith('s-Late', 'Withdrew'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('says who holds it, who does the work and how far it is', async () => {
    await mount(list([
      line('A', { holder: hold({ holding: true }), assignee: { id: 'u1', name: 'Ravi Kumar', silentSince: '2027-01-04' } }), line('B', { holder: asked }),
      line('C', { assignee: null, processStatus: 'IN_PROGRESS', received: 2, closedDay: true, yearConfirmed: false }), line('D', { inProcess: false, assignee: null, total: 0 }),
      line('E', { total: 1, holder: hold({ holderName: 'Ravi Kumar', byAssignee: true, accepted: false }), deadline: { actualDate: '2027-01-20', proposedDate: null, version: 1 }, noRoomReason: 'The client came today.' }),
    ]));
    expect(lines().map(li => li.querySelector('.dl-why')!.textContent)).toEqual([
      'Held by you. Ravi Kumar does the work. Not started. 0 of 2 papers. Ravi Kumar has not answered since 04/01/2027.',
      'Held by Meera Shah. Ravi Kumar asks for 25/01/2027 instead of 21/01/2027. Bank',
      'Held by Meera Shah. Nobody does the work yet. All papers are here. The office is closed on the Proposed Date: move it. The holidays of 2027 are not confirmed yet.',
      'Held by Meera Shah. Process has not accepted the case yet. Not started.',
      'Held by Ravi Kumar. Not started. 0 of 1 paper. Ravi Kumar has not pressed “I have it” yet. No room: The client came today.',
    ]);
  });
  it('somebody who only looks gets no buttons that change a date or a person, and none at all for a case they cannot reach', async () => {
    await mount(list([line('Near'), line('Early', { inProcess: false })]), { canAssign: false, documentation: false });
    expect(lines().map(li => labels(li).slice(2))).toEqual([['Next step'], []]);
  });
  it('the name opens the history, the client opens the case', async () => {
    service.componentHistory.mockResolvedValue([]);
    await mount(list([line('Duty')]));
    press('Duty Ltd');
    expect(onOpenCase).toHaveBeenCalledWith('c-Duty');
    press('History of Duty');
    expect(await screen.findByRole('dialog', { name: 'History' })).toBeTruthy();
  });
});

describe('deciding', () => {
  it('a next step: saved, the line stays in its place and says so, also when the server drops it from the list', async () => {
    await mount(list([line('First'), line('Second'), line('Third')]));
    press('Next step: Second, Second Ltd');
    fireEvent.change(screen.getByLabelText('What happens next?'), { target: { value: 'Phone the client' } });
    service.nextStep.mockResolvedValue(hold());
    service.deadlineList.mockResolvedValue(list([line('Third'), line('First'), line('New')]));
    press('Save');
    await waitFor(() => expect(screen.getByText('Decided: Phone the client, on 19/01/2027')).toBeTruthy());
    await waitFor(() => expect(lines()).toHaveLength(4));
    expect(lines().map(li => li.querySelector('button')!.textContent)).toEqual(['First', 'Second', 'Third', 'New']);
    expect(labels(lines()[1]!).slice(2)).toEqual(['Change']);
  });
  it('decided here, then more days are asked for: the line is open again, and so it is on the next day', async () => {
    const client = await mount(list([line('First')]));
    press(/^Next step: First/);
    fireEvent.change(screen.getByLabelText('What happens next?'), { target: { value: 'Phone the client' } });
    service.nextStep.mockResolvedValue(hold());
    service.deadlineList.mockResolvedValue(list([line('First', { decided: true, decision: { kind: 'NEXT_STEP', text: 'Phone the client', day: '2027-01-19' } })]));
    press('Save');
    await screen.findByText('1 of 1 decided.');
    expect(screen.getByText('Decided: Phone the client, on 19/01/2027')).toBeTruthy();
    service.deadlineList.mockResolvedValue(list([line('First', { holder: asked })]));
    await act(() => client.invalidateQueries());
    await screen.findByText('0 of 1 decided.');
    expect(screen.queryByText(/^Decided:/)).toBeNull();
    expect(labels(lines()[0]!).slice(2)).toEqual(['Answer request']);
    service.deadlineList.mockResolvedValue(list([line('Other')], { day: '2027-01-19' }));
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(lines().map(li => li.querySelector('button')!.textContent)).toEqual(['Other']));
  });
  it('asks again by itself every five minutes: at 13:00 the Deputy gets the button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await mount(list([], { mayClose: false }));
      service.deadlineList.mockResolvedValue(list([]));
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(screen.getByRole('button', { name: 'Close today’s list' })).toBeTruthy();
    } finally { vi.useRealTimers(); }
  });
  it('a line decided by somebody else says what was decided', async () => {
    const d = (kind: string, over: object = {}) => ({ kind, who: 'Meera Shah', toName: null, text: null, day: null, actualDate: null, proposedDate: null, ...over });
    await mount(list([
      line('A', { decided: true, decision: d('GIVEN', { toName: 'Priya Nair' }) }), line('B', { decided: true, decision: d('DATED', { actualDate: '2027-02-10' }) }), line('C', { decided: true, decision: d('PROPOSED_CHANGED', { proposedDate: '2027-01-25', text: 'Bank' }) }),
      line('D', { decided: true, decision: d('ACTUAL_CHANGED', { actualDate: '2027-02-10' }) }), line('E', { decided: true, decision: d('DAYS_REFUSED', { text: 'Visit the bank' }) }), line('F', { decided: true, decision: d('ACCEPTED') }), line('G', { decided: true }),
      line('H', { decided: true, decision: d('FILED', { number: 'GJ-1' }) }), line('I', { decided: true, decision: d('SENT_BACK', { text: 'No such number' }) }), line('J', { decided: true, decision: d('STOP_REFUSED', { text: 'They want it' }) }), line('K', { decided: true, decision: d('NEW_ROUND', { actualDate: '2027-02-10' }) }),
    ]));
    expect(lines().map(li => li.querySelector('.dl-done')!.textContent)).toEqual([
      'Decided: given to Priya Nair', 'Decided: Actual Date 10/02/2027', 'Decided: Proposed Date moved to 25/01/2027', 'Decided: Actual Date is now 10/02/2027',
      'Decided: no more days. Visit the bank', 'Decided: Meera Shah has it', 'Decided: somebody worked on it today',
      'Decided: filed, number GJ-1. Meera Shah checks it', 'Decided: sent back. No such number', 'Decided: kept open. They want it', 'Decided: new round, Actual Date 10/02/2027',
    ]);
  });
  it('Give to…: the approved window, then the line is decided', async () => {
    await mount(list([line('Duty')]));
    press('Give to…: Duty, Duty Ltd');
    fireEvent.click(await screen.findByText('Priya Nair'));
    service.assignComponent.mockResolvedValue({} as never);
    press('Reassign');
    await waitFor(() => expect(service.assignComponent).toHaveBeenCalledWith('s-Duty', 'u2'));
    expect(await screen.findByText('Decided: given to Priya Nair')).toBeTruthy();
  });
  it('Enter date before Process accepts: both dates, the last look, then the line is decided', async () => {
    const early = line('Early', { inProcess: false, state: 'UNDATED', deadline: null, assignee: null });
    await mount(list([early]));
    expect(labels(lines()[0]!).slice(2)).toEqual(['Enter date', 'Next step', 'Stop']);
    press(/^Enter date: Early/);
    const win = within(await screen.findByRole('dialog', { name: 'Enter dates' }));
    expect(win.getByText('Process has not accepted this case yet. The person who does the work is chosen after that.')).toBeTruthy();
    const save = win.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(win.getByLabelText('Government: Actual Date'), { target: { value: '2027-02-26' } });
    expect((win.getByLabelText('Our Proposed Date') as HTMLInputElement).value).toBe('2027-02-19');
    expect(save.disabled).toBe(true);
    fireEvent.change(win.getByLabelText('Where did you read the Actual Date?'), { target: { value: ' Letter 52 ' } });
    fireEvent.click(save);
    expect(service.firstDates).not.toHaveBeenCalled();
    service.firstDates.mockResolvedValue({ ...hold(), deadline: { actualDate: '2027-02-26', proposedDate: '2027-02-19', version: 1 } });
    service.deadlineList.mockResolvedValue(list([line('Other')])); // far off now: the server drops it
    press('Yes, this is right');
    await waitFor(() => expect(service.firstDates).toHaveBeenCalledWith('s-Early', { actualDate: '2027-02-26', proposedDate: '2027-02-19', source: 'Letter 52' }));
    await waitFor(() => expect(screen.getByText('Decided: Actual Date 26/02/2027')).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(lines()).toHaveLength(2));
    expect(lines()[0]!.textContent).toMatch(/^Not due yet.*Proposed Date 19\/02\/2027.*Actual Date 26\/02\/2027/); // the new dates, not "No Actual Date"
  });
  it('dates refused: says so, keeps what was typed and loads the list again', async () => {
    await mount(list([line('Early', { inProcess: false, state: 'UNDATED', deadline: null, assignee: null })]));
    press(/^Enter date: Early/);
    const win = within(await screen.findByRole('dialog', { name: 'Enter dates' }));
    fireEvent.change(win.getByLabelText('Government: Actual Date'), { target: { value: '2027-02-26' } });
    fireEvent.change(win.getByLabelText('Where did you read the Actual Date?'), { target: { value: 'Letter 52' } });
    fireEvent.click(win.getByRole('button', { name: 'Save' }));
    service.firstDates.mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { message: 'It has dates already.' } } });
    press('Yes, this is right');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('It has dates already.'));
    await waitFor(() => expect(service.deadlineList).toHaveBeenCalledTimes(2));
    expect((win.getByLabelText('Government: Actual Date') as HTMLInputElement).value).toBe('2027-02-26');
  });
  it('a refused save loads the list again and keeps the form', async () => {
    await mount(list([line('Duty')]));
    press(/^Next step/);
    fireEvent.change(screen.getByLabelText('What happens next?'), { target: { value: 'x' } });
    service.nextStep.mockRejectedValue(new Error('Refresh and try again.'));
    press('Save');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Refresh and try again.'));
    await waitFor(() => expect(service.deadlineList).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('What happens next?')).toBeTruthy();
  });
});

describe('closing', () => {
  const close = () => screen.getByRole('button', { name: 'Close today’s list' }) as HTMLButtonElement;
  const bar = () => document.querySelector('.dl-close')!.textContent;
  it('waits for the last line', async () => {
    await mount(list([line('A', { decided: true }), line('B')]));
    expect(bar()).toContain('1 of 2 decided. Decide every line, then close the list by 13:00. After that it goes to Sunita Rao.');
    expect(close().disabled).toBe(true);
  });
  it('then closes with the day and the number the person saw', async () => {
    const done = [line('A', { decided: true })];
    await mount(list(done));
    expect(bar()).toContain('1 of 1 decided. Every line has a decision for today.');
    const closed = list(done, { closed: { by: 'Anand Joshi', mine: true, at: '2027-01-18T04:11:00.000Z', lines: 1 } });
    service.closeDeadlineList.mockResolvedValue(closed); service.deadlineList.mockResolvedValue(closed);
    fireEvent.click(close());
    await waitFor(() => expect(bar()).toBe('Closed by Anand Joshi at 09:41. 9 open components are being watched.'));
    expect(service.closeDeadlineList).toHaveBeenCalledWith('2027-01-18', 1);
  });
  it('the others read who closes it, and by when', async () => {
    await mount(list([line('A')], { mayClose: false }));
    expect(bar()).toBe('0 of 1 decided. Anand Joshi closes the list by 13:00. After that it goes to Sunita Rao.');
  });
  it('something new after closing', async () => {
    await mount(list([line('A')], { closed: { by: 'Anand Joshi', mine: true, at: '2027-01-18T04:11:00.000Z', lines: 1 } }));
    expect(bar()).toContain('0 of 1 decided. You closed the list at 09:41, but something new came in.');
  });
  it('an incomplete list says so and cannot be closed; an empty one can', async () => {
    await mount(list([line('A', { decided: true })], { complete: false }));
    expect(screen.getByRole('alert').textContent).toContain('This list may be incomplete');
    expect(close().disabled).toBe(true);
    cleanup();
    await mount(list([]));
    expect(bar()).toContain('Nothing needs a decision today. 9 open components are being watched.');
    expect(close().disabled).toBe(false);
  });
});
