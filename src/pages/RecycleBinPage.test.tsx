import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RecycleBinPage } from './RecycleBinPage';
import { leadService } from '../services/lead.service';
import { toast } from '../components/notifications/notify';

vi.mock('../services/lead.service', () => ({
  leadService: { listDeleted: vi.fn(), permanentDelete: vi.fn(), bulkPermanentDelete: vi.fn() },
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
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
});
