import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusListsEditor } from './StatusListsEditor';
import { statusListsService as api, type StatusSetup } from '../../services/status-lists.service';

vi.mock('../../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const st = (id: string, name: string, stage: 'APPLICATION' | 'CLAIM', over = {}) => ({ id, name, stage, displayOrder: +id, autoNextId: null, startsNextCycle: false, finishes: false, archived: false, ...over });
const setup = (): StatusSetup => ({
  lists: [
    { id: 'A', name: 'Standard', isDefault: true, statuses: [st('1', 'Documents', 'APPLICATION'), st('2', 'Query', 'APPLICATION', { autoNextId: '1' }), st('3', 'Claim Approved', 'CLAIM', { startsNextCycle: true, autoNextId: '4' }), st('4', 'Claim Documents', 'CLAIM', { archived: true })] },
    { id: 'B', name: 'Power', isDefault: false, statuses: [st('5', 'Filed', 'APPLICATION')] },
  ],
  components: [{ id: 'c1', name: 'Capital Subsidy', policyName: 'Policy One', listId: null, inWork: 5, withStatus: 3 }, { id: 'c2', name: 'Power Duty', policyName: 'Policy One', listId: 'B', inWork: 0, withStatus: 0 }],
});
const open = async (canManage = true) => { render(<QueryClientProvider client={new QueryClient()}><StatusListsEditor canManage={canManage} /></QueryClientProvider>); await screen.findByRole('heading', { name: 'Standard' }); };
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => { vi.spyOn(api, 'get').mockResolvedValue(setup()); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('shows each stage in order with what a status does', async () => {
  await open();
  const rows = screen.getAllByTestId('status-row').map(r => r.textContent);
  expect(rows).toEqual(['1Documents', '2QueryMoves on by itself to Documents', '3Claim ApprovedMoves on by itself to Claim Documents. Starts the next claim cycle', '4Claim DocumentsArchived: kept where it is used, no longer offered']);
});
it('moves a status within its stage only', async () => {
  const order = vi.spyOn(api, 'order').mockResolvedValue(setup());
  await open();
  expect((screen.getByRole('button', { name: 'Move Query down' }) as HTMLButtonElement).disabled).toBe(true);
  press('Move Query up');
  await waitFor(() => expect(order).toHaveBeenCalledWith('A', ['2', '1', '3', '4']));
});
it('a refused save stays open and says why', async () => {
  vi.spyOn(api, 'updateStatus').mockRejectedValue({ response: { status: 422, data: { message: 'Documents and Query move to each other.' } } });
  await open();
  press('Edit Documents'); fireEvent.change(screen.getByLabelText(/After it is saved/), { target: { value: '2' } }); press('Save');
  expect(await screen.findByText('Documents and Query move to each other.')).toBeTruthy();
  expect((screen.getByLabelText(/After it is saved/) as HTMLSelectElement).value).toBe('2');
});
it('another list for a component: first how many keep their old status, then the change', async () => {
  const use = vi.spyOn(api, 'useList').mockResolvedValue(setup());
  await open();
  fireEvent.change(screen.getByLabelText('List for Capital Subsidy, Policy One'), { target: { value: 'B' } });
  expect(screen.getByText(/3 components in work keep their present status, marked “Old list”/)).toBeTruthy();
  expect(use).not.toHaveBeenCalled();
  press('Change list');
  await waitFor(() => expect(use).toHaveBeenCalledWith('c1', 'B'));
});
it('a list in use, or the default one, says why it cannot be archived', async () => {
  const update = vi.spyOn(api, 'updateList');
  await open();
  press('Archive list'); expect(screen.getByText(/It is the default list/)).toBeTruthy(); press('OK');
  fireEvent.click(screen.getByRole('button', { name: /^Power/ })); press('Archive list');
  expect(within(screen.getByRole('dialog')).getByText('Power Duty (Policy One)')).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
});
it('who may only look has nothing to press', async () => {
  await open(false);
  expect(screen.queryByRole('button', { name: /Add status|Edit|Archive|Move|New list/ })).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
});
