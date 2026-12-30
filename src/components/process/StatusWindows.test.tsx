import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ComponentHistory, StatusWindow, type StatusWindowName } from './StatusWindows';
import { processService } from '../../services/process.service';
import type { StatusChoices } from '../../types';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const step = (id: string, name: string, stage: 'APPLICATION' | 'CLAIM', over = {}) => ({ id, name, stage, startsNextCycle: false, finishes: false, ...over });
const raised = step('9', 'Query Raised', 'APPLICATION'), dic = step('6', 'DIC/IC', 'APPLICATION'), docs = step('14', 'Claim Documents', 'CLAIM');
const approved = step('20', 'Claim Approved', 'CLAIM', { startsNextCycle: true }), paid = step('21', 'Paid', 'CLAIM', { finishes: true });
const choices = (over: Partial<StatusChoices> = {}): StatusChoices => ({
  status: { name: 'DIC/IC', stage: 'APPLICATION' }, statusId: '6', version: 4, claimCycle: 2, usualNextId: '9', usualNext: 'Query Raised', canChangeStatus: true,
  today: { proposedDate: '2026-12-27', actualDate: '2027-01-02', daysLate: 3 }, missing: 0, last: null,
  options: [{ ...dic, path: [dic] }, { ...raised, path: [raised, dic] }, { ...docs, path: [docs] }, { ...approved, path: [approved, docs] }, { ...paid, path: [paid] }], ...over,
});
const onClose = vi.fn();
const open = async (what: StatusWindowName, c = choices(), deadline?: { actualDate: string; proposedDate: string | null }) => {
  vi.spyOn(processService, 'statusChoices').mockResolvedValue(c);
  render(<QueryClientProvider client={new QueryClient()}><StatusWindow what={what} onClose={onClose} part={{ selectionId: 's1', about: 'Capital Subsidy · Sample Textiles', assigneeId: 'u1', deadline }} /></QueryClientProvider>);
  if (what !== 'dates') await waitFor(() => expect(document.querySelector('.animate-pulse, [aria-label="Loading"]')).toBeNull());
  await screen.findByRole('button', { name: 'Cancel' });
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const refuse = (status?: number, message = 'x') => (status ? { response: { status, data: { message } } } : new Error('Network Error'));
beforeEach(() => { vi.spyOn(processService, 'changeStatus').mockResolvedValue({}); vi.spyOn(processService, 'reverseCycle').mockResolvedValue({}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); onClose.mockReset(); });

describe('change status', () => {
  it('offers the usual next first, marks the present one, and says where an automatic move ends before it is saved', async () => {
    await open('change', choices({ missing: 2 }));
    const all = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(all[0].closest('label')!.textContent).toContain('Query Raised');
    expect(all.find(r => r.closest('label')!.textContent!.startsWith('DIC/IC'))!.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(all[0]);
    expect(document.body.textContent).toContain('Saves Query Raised, then moves by itself to DIC/IC (Application).');
    expect(document.body.textContent).toContain('2 requirements not received yet. You can still go on.');
    press('Save');
    await waitFor(() => expect(processService.changeStatus).toHaveBeenCalledWith('s1', { statusId: '9', leadsTo: '6', version: 4 }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('a claim cycle ends only on a second screen, where nothing is chosen and Cancel has the focus', async () => {
    await open('change');
    fireEvent.click(screen.getByRole('radio', { name: /Claim Approved/ }));
    press('Continue');
    expect(processService.changeStatus).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: 'End claim cycle 2?' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    expect((screen.getAllByRole('radio') as HTMLInputElement[]).some(r => r.checked)).toBe(false);
    expect((screen.getByRole('button', { name: 'End cycle 2 and start cycle 3' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /More claims will follow/ }));
    expect(document.body.textContent).toContain('This ends claim cycle 2 (3 days late) and starts cycle 3');
    press('End cycle 2 and start cycle 3');
    await waitFor(() => expect(processService.changeStatus).toHaveBeenCalledWith('s1', { statusId: '20', leadsTo: '14', version: 4, end: 'NEXT' }));
  });

  it('the final claim completes on the status that was chosen', async () => {
    await open('change');
    fireEvent.click(screen.getByRole('radio', { name: /Claim Approved/ }));
    press('Continue');
    fireEvent.click(screen.getByRole('radio', { name: /This was the final claim/ }));
    press('End cycle 2 and complete');
    await waitFor(() => expect(processService.changeStatus).toHaveBeenCalledWith('s1', { statusId: '20', leadsTo: '20', version: 4, end: 'FINAL' }));
  });

  it('somebody was faster: says who and what, keeps the choice, and shows the new state on request', async () => {
    await open('change');
    const newer = choices({ version: 5, statusId: '14', status: { name: 'Claim Documents', stage: 'CLAIM' }, last: { who: 'Meera Iyer', at: '2026-12-30T04:11:00Z', to: 'Claim Documents' } });
    vi.mocked(processService.statusChoices).mockResolvedValue(newer);
    vi.mocked(processService.changeStatus).mockRejectedValue(refuse(409));
    fireEvent.click(screen.getByRole('radio', { name: /Query Raised/ }));
    press('Save');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This changed meanwhile. Meera Iyer set it to Claim Documents on 30/12/2026, 09:41. Your change was not saved.'));
    expect(onClose).not.toHaveBeenCalled();
    press('Show the current status');
    expect(document.body.textContent).toContain('Now: Claim Documents');
  });

  it('a lost connection keeps the window and the choice, so it can be sent again', async () => {
    await open('change');
    vi.mocked(processService.changeStatus).mockRejectedValueOnce(refuse());
    fireEvent.click(screen.getByRole('radio', { name: /Query Raised/ }));
    press('Save');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This could not be saved. Check your connection, then try again.'));
    expect((screen.getByRole('radio', { name: /Query Raised/ }) as HTMLInputElement).checked).toBe(true);
    press('Save');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

it('reversing needs a reason, and shows what is set aside', async () => {
  await open('reverse', choices({ claimCycle: 3, reverse: { claimCycle: 2, status: 'Query Raised', proposedDate: '2026-12-27', actualDate: '2027-01-02', since: ['Claim Documents'] } }));
  const go = () => screen.getByRole('button', { name: 'Reverse cycle start' }) as HTMLButtonElement;
  expect(go().disabled).toBe(true);
  expect(document.body.textContent).toContain('Status Claim Documents; Dates entered for cycle 3: Proposed Date 27/12/2026, Actual Date 02/01/2027');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } }); expect(go().disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Wrong click ' } });
  fireEvent.click(go());
  await waitFor(() => expect(processService.reverseCycle).toHaveBeenCalledWith('s1', { version: 4, reason: 'Wrong click' }));
});

it('dates: both are needed, the Proposed Date before the Actual Date, and the person stays', async () => {
  const save = vi.spyOn(processService, 'assignComponent').mockResolvedValue({} as never);
  await open('dates');
  press('Save dates'); expect(screen.getByRole('alert').textContent).toContain('Enter both dates.');
  fireEvent.change(screen.getByLabelText(/^Actual Date/), { target: { value: '2027-01-10' } });
  fireEvent.change(screen.getByLabelText(/^Proposed Date/), { target: { value: '2027-01-10' } });
  press('Save dates'); expect(screen.getByRole('alert').textContent).toContain('must be before');
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(/^Proposed Date/), { target: { value: '2027-01-05' } });
  press('Save dates');
  await waitFor(() => expect(save).toHaveBeenCalledWith('s1', 'u1', { actualDate: '2027-01-10', proposedDate: '2027-01-05' }, { actualDate: null, proposedDate: null }));
  // somebody was faster: nothing is saved, and it says so
  save.mockRejectedValueOnce(refuse(409)); press('Save dates');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This changed meanwhile. Your dates were not saved.'));
});

it('a changed list, without a newer version of the component: "Show the current status" clears the message', async () => {
  await open('change');
  vi.mocked(processService.changeStatus).mockRejectedValue(refuse(409));
  fireEvent.click(screen.getByRole('radio', { name: /Query Raised/ })); press('Save');
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This changed meanwhile.'));
  await waitFor(() => expect((screen.getByRole('button', { name: 'Show the current status' }) as HTMLButtonElement).disabled).toBe(false));
  press('Show the current status');
  expect(screen.getByRole('alert').textContent).toBe('');
});

it('Mark complete says which state it was shown for; with a server that has no statuses it still works', async () => {
  const act = vi.spyOn(processService, 'componentAction').mockResolvedValue({} as never);
  await open('complete'); press('Mark complete');
  await waitFor(() => expect(act).toHaveBeenCalledWith('s1', 'complete', 4));
  cleanup(); act.mockClear();
  vi.mocked(processService.statusChoices).mockRejectedValue(refuse(404));
  render(<QueryClientProvider client={new QueryClient()}><StatusWindow what="complete" part={{ selectionId: 's1', about: 'x' }} onClose={onClose} /></QueryClientProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Mark complete' }));
  await waitFor(() => expect(act).toHaveBeenCalledWith('s1', 'complete', undefined));
});

it('history: statuses, automatic moves, results, the reason and what was reversed', async () => {
  const line = (id: string, kind: string, over = {}) => ({ id, kind, at: '2026-12-30T04:11:00Z', who: 'Meera Iyer', ...over });
  vi.spyOn(processService, 'componentHistory').mockResolvedValue([
    line('1', 'STATUS_CYCLE_REVERSED', { claimCycle: 2, toStatus: 'Query Raised', reason: 'Wrong click' }),
    line('2', 'STATUS_CYCLE_ENDED', { claimCycle: 2, daysLate: 3, proposedDate: '2026-12-27', actualDate: '2027-01-02', reversed: true }),
    line('3', 'STATUS_AUTOMATIC', { fromStatus: 'Query Raised', toStatus: 'DIC/IC' }),
    line('4', 'STATUS_COMPLETED', { daysLate: null, reason: 'Final claim', recordedLater: true }),
  ] as never);
  render(<QueryClientProvider client={new QueryClient()}><ComponentHistory selectionId="s1" /></QueryClientProvider>);
  const rows = await screen.findAllByRole('listitem');
  expect(rows[0].textContent).toBe('Start of claim cycle 3 reversed. Back to cycle 2, Query Raised30/12/2026, 09:41 · Meera IyerReason: Wrong click');
  expect(rows[1].textContent).toContain('Claim cycle 2 ended, 3 days late. Proposed Date 27/12/2026, Actual Date 02/01/2027'); expect(within(rows[1]).getByText('Reversed')).toBeTruthy();
  expect(rows[2].textContent).toContain('Query Raised → DIC/IC'); expect(rows[2].textContent).toContain('Moved on by itself after a change by Meera Iyer');
  expect(rows[3].textContent).toContain('Component completed, no dates.'); expect(rows[3].textContent).toContain('Recorded laterFinal claim');
});
