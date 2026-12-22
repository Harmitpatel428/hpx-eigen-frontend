import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssigneeSelectModal } from './AssigneeSelectModal';
import { processService } from '../../services/process.service';
import { toast } from '../notifications/notify';

vi.mock('../notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../services/process.service', () => ({
  processKeys: { assignees: (pool = 'owner') => ['process-assignees', pool] },
  processService: { listAssignees: vi.fn() },
}));

const U1 = { id: 'u1', firstName: 'Asha', lastName: 'Rao', email: 'asha@x.com' };
const U2 = { id: 'u2', firstName: 'Ben', lastName: 'Lee', email: 'ben@x.com' };

function mount(over: Partial<React.ComponentProps<typeof AssigneeSelectModal>> = {}) {
  const props = {
    title: 'Assign case', pool: 'owner' as const, submitLabel: 'Assign',
    onSubmit: vi.fn().mockResolvedValue({}), onClose: vi.fn(), onDone: vi.fn(), ...over,
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><AssigneeSelectModal {...props} /></QueryClientProvider>);
  return props;
}

beforeEach(() => { vi.clearAllMocks(); vi.mocked(processService.listAssignees).mockResolvedValue([U1, U2]); });
afterEach(cleanup);

describe('AssigneeSelectModal', () => {
  it('lists the requested pool', async () => {
    mount({ pool: 'component' });
    await screen.findByText('Asha Rao');
    expect(processService.listAssignees).toHaveBeenCalledWith('component');
  });

  it('empty pool shows the empty state', async () => {
    vi.mocked(processService.listAssignees).mockResolvedValue([]);
    mount({ pool: 'component' });
    expect(await screen.findByText('No eligible Process users')).toBeTruthy();
    expect(screen.getByText('An admin can grant a Process role in Settings → Members.')).toBeTruthy();
    cleanup();
    mount({ pool: 'owner' });
    expect(await screen.findByText('No eligible case owners')).toBeTruthy();
    expect(screen.getByText('Case owners need a Process Manager role.')).toBeTruthy();
  });

  it('a list that failed to load says so and can be retried; it never claims nobody is eligible', async () => {
    vi.mocked(processService.listAssignees).mockRejectedValueOnce(new Error('boom'));
    mount({ current: { id: 'u1', name: 'Asha Rao' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load users: boom');
    expect(screen.queryByText('No eligible case owners')).toBeNull();
    expect(screen.queryByText(/not selectable/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Ben Lee')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('submit disabled for the current assignee', async () => {
    mount({ current: { id: 'u1', name: 'Asha Rao' } });
    await screen.findByText('Ben Lee');
    const btn = screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(screen.getByText('Ben Lee'));
    expect(btn.disabled).toBe(false);
  });

  it('non-selectable current owner is shown as text', async () => {
    mount({ current: { id: 'gone', name: 'Zed Admin' } });
    await screen.findByText('Ben Lee');
    expect(screen.getByText('Current owner: Zed Admin (not selectable)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('onSubmit error toasts and keeps the modal open', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('boom'));
    const p = mount({ onSubmit });
    fireEvent.click(await screen.findByText('Ben Lee'));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(p.onDone).not.toHaveBeenCalled();
    expect(p.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeTruthy();
  });

  it('tags the current assignee row "Current"', async () => {
    mount({ current: { id: 'u1', name: 'Asha Rao' } });
    await screen.findByText('Ben Lee');
    expect(screen.getByText('Current').closest('button')?.textContent).toContain('Asha Rao');
    expect(screen.getAllByText('Current')).toHaveLength(1);
  });

  it('onSubmit error refetches the pool', async () => {
    mount({ onSubmit: vi.fn().mockRejectedValue(new Error('boom')) });
    fireEvent.click(await screen.findByText('Ben Lee'));
    expect(processService.listAssignees).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(processService.listAssignees).toHaveBeenCalledTimes(2));
  });

  it('success calls onDone with the chosen user', async () => {
    const p = mount();
    fireEvent.click(await screen.findByText('Ben Lee'));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(p.onDone).toHaveBeenCalledWith(U2));
    expect(p.onSubmit).toHaveBeenCalledWith('u2');
  });
});
