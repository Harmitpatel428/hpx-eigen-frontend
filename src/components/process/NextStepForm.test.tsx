import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextStepForm } from './NextStepForm';
import { processService } from '../../services/process.service';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../services/process.service', () => ({ processService: { nextStep: vi.fn() } }));
const cal = { safety: { suggested: 5, minimum: 3 }, today: '2027-01-18', workingWeekdays: [1, 2, 3, 4, 5], holidays: [] };
const onDone = vi.fn();
const mount = (deadline?: { actualDate: string; proposedDate: string | null; version: number }) => render(<QueryClientProvider client={new QueryClient()}><NextStepForm selectionId="s1" deadline={deadline} cal={cal} onDone={onDone} onStale={vi.fn()} /></QueryClientProvider>);
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
const day = () => screen.getByLabelText('On which day') as HTMLInputElement;

it('near its date: today or the next office day', () => {
  mount({ actualDate: '2027-01-29', proposedDate: '2027-01-21', version: 1 });
  expect([day().min, day().max, day().value]).toEqual(['2027-01-18', '2027-01-19', '2027-01-19']);
  expect(screen.getByText('Today or the next office day. The line comes back then, until it is finished.')).toBeTruthy();
});
it('far from it: any day until it becomes Due soon', async () => {
  mount({ actualDate: '2027-02-19', proposedDate: '2027-02-12', version: 1 });
  expect(day().max).toBe('2027-02-09');
  expect(screen.getByText(/Any day up to 09\/02\/2027, when it becomes Due soon/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(processService.nextStep).not.toHaveBeenCalled(); // no words yet
  fireEvent.change(screen.getByLabelText('What happens next?'), { target: { value: ' Phone the client ' } });
  fireEvent.change(day(), { target: { value: '2027-02-01' } });
  vi.mocked(processService.nextStep).mockResolvedValue({} as never);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('Phone the client', '2027-02-01'));
  expect(processService.nextStep).toHaveBeenCalledWith('s1', 'Phone the client', '2027-02-01');
});
