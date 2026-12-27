import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RecycleBinPage } from './RecycleBinPage';
import { leadService } from '../services/lead.service';
import { toast } from '../components/notifications/notify';
import { ServerError } from '../auth/errors';

vi.mock('../services/lead.service', () => ({
  leadService: { listDeleted: vi.fn(), permanentDelete: vi.fn(), bulkPermanentDelete: vi.fn(), restoreLead: vi.fn(), bulkRestore: vi.fn() },
}));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const lead = (id: string) => ({ id, firstName: id, lastName: 'Client', stage: 'NEW', deletedAt: '2026-12-01T00:00:00.000Z' });

/** Select this many leads (one by its own button, more by ticking all) and confirm. */
async function deleteAll(n: number) {
  vi.mocked(leadService.listDeleted).mockResolvedValue({ data: ['a', 'b', 'c'].slice(0, n).map(lead), total: n } as any);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><RecycleBinPage /></QueryClientProvider>);
  await screen.findByText(/a Client/);
  if (n > 1) {
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: /Delete Permanently/ }));
  } else fireEvent.click(screen.getByTitle('Delete permanently'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete Permanently' }).at(-1)!);
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(cleanup);

it('says how many were really deleted when some are kept', async () => {
  vi.mocked(leadService.bulkPermanentDelete).mockResolvedValue({ count: 1 });
  await deleteAll(3);
  await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(
    '1 of 3 leads permanently deleted. Leads with a deal, an invoice or a documentation case are kept.'));
  expect(toast.success).not.toHaveBeenCalled();
});

it('says all were deleted when they were', async () => {
  vi.mocked(leadService.bulkPermanentDelete).mockResolvedValue({ count: 3 });
  await deleteAll(3);
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('3 leads permanently deleted'));
});

it('shows why a single lead cannot be deleted', async () => {
  const message = 'This client has a deal, an invoice or a documentation case, so it cannot be deleted permanently.';
  vi.mocked(leadService.permanentDelete).mockRejectedValue({ response: { status: 400, data: { message } } });
  await deleteAll(1);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message, { title: 'Nothing was deleted' }));
});

const open = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><RecycleBinPage /></QueryClientProvider>);
};
async function restoreAll() {
  vi.mocked(leadService.listDeleted).mockResolvedValue({ data: ['a', 'b', 'c'].map(lead), total: 3 } as any);
  open();
  await screen.findByText(/a Client/);
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  fireEvent.click(screen.getAllByRole('button', { name: /^Restore$/ })[0]);
  fireEvent.click(screen.getAllByRole('button', { name: /^Restore$/ }).at(-1)!);
}

it('a list that did not load is never called empty, and "Try again" brings it', async () => {
  vi.mocked(leadService.listDeleted).mockRejectedValue(new Error('Network Error'));
  open();
  expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load the Recycle Bin');
  expect(screen.getByText('Not loaded')).toBeTruthy();
  expect(screen.queryByText('Recycle Bin is empty')).toBeNull();
  vi.mocked(leadService.listDeleted).mockResolvedValue({ data: [lead('a')], total: 1 } as any);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/a Client/)).toBeTruthy();
});

it('says nothing was restored when nothing was', async () => {
  vi.mocked(leadService.bulkRestore).mockResolvedValue({ count: 0 });
  await restoreAll();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('These leads are no longer in the Recycle Bin.', { title: 'Nothing was restored' }));
  expect(toast.success).not.toHaveBeenCalled();
});

it('says how many were really restored', async () => {
  vi.mocked(leadService.bulkRestore).mockResolvedValue({ count: 1 });
  await restoreAll();
  await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('The others were no longer in the Recycle Bin.', { title: '1 of 3 leads restored' }));
});

it('does not claim either result when the server fails during a restore', async () => {
  vi.mocked(leadService.bulkRestore).mockRejectedValue(new ServerError('x', '500'));
  const refreshed = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
  await restoreAll();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Check this list before trying again.', { title: "We couldn't confirm the restore" }));
  // It may have happened, so the Leads list and its counts are read again too.
  expect(refreshed).toHaveBeenCalledWith({ queryKey: ['leads'] });
  expect(refreshed).toHaveBeenCalledWith({ queryKey: ['lead-stage-counts'] });
});

it('a bin last seen empty is not called empty when it cannot be read again', async () => {
  vi.mocked(leadService.listDeleted).mockRejectedValue(new Error('Network Error'));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(['leads-deleted'], { data: [], total: 0 }, { updatedAt: 0 });
  render(<QueryClientProvider client={qc}><RecycleBinPage /></QueryClientProvider>);
  expect((await screen.findByRole('alert')).textContent).toContain('Couldn’t load the Recycle Bin');
  expect(screen.queryByText('Recycle Bin is empty')).toBeNull();
});
