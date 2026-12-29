import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AskMoreDaysModal } from './AskMoreDaysModal';
import { processService } from '../../services/process.service';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', () => ({ processService: { askMoreDays: vi.fn() } }));
const cal = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [{ date: '2027-01-26', name: 'Republic Day' }] };
const [onDone, onStale] = [vi.fn(), vi.fn()];
beforeEach(() => {
  vi.clearAllMocks();
  render(<QueryClientProvider client={new QueryClient()}><AskMoreDaysModal selectionId="s1" name="Interest" deadline={{ actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 }} cal={cal} onClose={vi.fn()} onDone={onDone} onStale={onStale} /></QueryClientProvider>);
});
afterEach(cleanup);
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const send = () => screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;

it('says the latest day, and needs a day and a reason', async () => {
  expect(screen.getByText('Now 21/01/2027. The latest you can ask for is 25/01/2027.')).toBeTruthy();
  type(/Which day/, '2027-01-22');
  expect(send().disabled).toBe(true);
  type(/Why/, '  The bank gives it on 22/01 ');
  expect(send().disabled).toBe(false);
  vi.mocked(processService.askMoreDays).mockResolvedValue({} as never);
  fireEvent.click(send());
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(processService.askMoreDays).toHaveBeenCalledWith('s1', '2027-01-22', 'The bank gives it on 22/01');
});
it.each([
  ['2027-01-21', 'Choose a day after 21/01/2027, the present Proposed Date.'], ['2027-01-23', 'The office is closed on 23/01/2027. Choose a working day.'],
  ['2027-01-27', 'Keep at least 3 safety days. The latest day you can choose is 25/01/2027.'],
])('refuses %s: %s', (day, words) => {
  type(/Why/, 'x'); type(/Which day/, day);
  expect(screen.getByRole('status').textContent).toBe(words);
  expect(send().disabled).toBe(true);
});
it('a refusal of the server loads the page again and keeps the window', async () => {
  vi.mocked(processService.askMoreDays).mockRejectedValue(new Error('x'));
  type(/Why/, 'x'); type(/Which day/, '2027-01-22');
  fireEvent.click(send());
  await waitFor(() => expect(onStale).toHaveBeenCalled());
  expect(onDone).not.toHaveBeenCalled();
});
