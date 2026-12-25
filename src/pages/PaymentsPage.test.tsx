import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaymentsPage } from './PaymentsPage';
import { api } from '../services/api';
import { toast } from '../components/notifications/notify';

let granted: string[] = [];
vi.mock('../auth/public', () => ({
  useAuth: () => ({ user: { tenantId: 't1' }, permissions: { can: (p: string) => granted.includes(p) } }),
}));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const UNCONFIRMED = 'We could not confirm the save. Check the payment list before trying again.';
const UNCONFIRMED_FORM = 'We could not confirm the save. Press Record Payment again; it will not be saved twice.';
const invoice = (id: string, no: number, status: string, balance: string, over: object = {}) => ({
  id, invoiceNumber: `INV-00000${no}`, billingName: 'Asha Traders', status,
  totalAmount: '100000.00', paidAmount: '40000.00', balance, ...over,
});
const payment = (over: object = {}) => ({
  id: 'p1aaaaaa-0000', invoiceId: 'i1', amount: '40000.00', method: 'BANK_TRANSFER', status: 'RECEIVED',
  referenceNumber: null, paidAt: '2026-12-01T00:00:00.000Z',
  invoice: { id: 'i1', invoiceNumber: 'INV-000001', billingName: 'Asha Traders' }, ...over,
});

let payments: object[] = [];
let invoices: object[] = [];
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const patch = vi.mocked(api.patch);

const ALL = ['payment:view', 'payment:create', 'payment:edit', 'invoice:view'];
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
function renderPage(permissions = ALL, qc = newClient()) {
  granted = permissions;
  return render(<QueryClientProvider client={qc}><PaymentsPage /></QueryClientProvider>);
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
const dialog = () => screen.getByRole('dialog');
const save = () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Record Payment' }));
const invoiceCalls = () => get.mock.calls.filter(c => c[0] === '/api/v1/invoices').length;
const paymentCalls = () => get.mock.calls.filter(c => c[0] === '/api/v1/payments').length;
async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
  await screen.findByRole('option', { name: 'INV-000001 · Asha Traders · balance ₹60,000.00' });
}

beforeEach(() => {
  vi.clearAllMocks();
  payments = [payment()];
  invoices = [
    invoice('i1', 1, 'PARTIALLY_PAID', '60000.00'),
    invoice('i2', 2, 'OVERDUE', '0.30'),
    invoice('i3', 3, 'SENT', '500'),
    invoice('i4', 4, 'PAID', '0.00'),
    invoice('i5', 5, 'DRAFT', '900.00'),
    invoice('i6', 6, 'CANCELLED', '900.00'),
    invoice('i7', 7, 'SENT', '0.00'),
  ];
  get.mockImplementation((async (url: string) =>
    ({ data: { data: url === '/api/v1/payments' ? payments : invoices } })) as any);
  post.mockResolvedValue({ data: {} } as any);
  patch.mockResolvedValue({ data: {} } as any);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('PaymentsPage: the list', () => {
  it('shows the invoice number, billing name, exact money, a dash for no reference and plain words', async () => {
    renderPage();
    const row = (await screen.findByText('INV-000001')).closest('tr')!;
    for (const text of ['Asha Traders', '₹40,000.00', '–', 'Bank Transfer', 'Received', '01/12/2026']) {
      expect(within(row).getByText(text)).toBeTruthy();
    }
    expect(row.textContent).not.toContain('p1aaaaaa');
  });

  it('a server failure shows Retry and recovers, never "no data"', async () => {
    get.mockRejectedValueOnce(new Error('Server Error: 500'));
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toContain('We could not load your payments');
    expect(screen.queryByText(/No payments recorded|No data/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('INV-000001')).toBeTruthy();
  });

  it('without payment:view it explains why and asks for nothing', () => {
    renderPage([]);
    expect(screen.getByText('You do not have access to payments. Ask your administrator if you need it.')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });

  it('offers actions by status, and only with the permission', async () => {
    payments = ['PENDING', 'RECEIVED', 'FAILED', 'REFUNDED'].map((status, n) =>
      payment({ id: `p${n}`, status, referenceNumber: status }));
    renderPage();
    const actions = async (ref: string) => within((await screen.findByText(ref)).closest('tr')!)
      .queryAllByRole('button').map(b => b.getAttribute('aria-label'));
    expect(await actions('PENDING')).toEqual(['Mark as received', 'Mark as failed']);
    expect(await actions('RECEIVED')).toEqual(['Refund']);
    expect(await actions('FAILED')).toEqual([]);
    expect(await actions('REFUNDED')).toEqual([]);
    cleanup();
    renderPage(['payment:view']);
    expect(await actions('PENDING')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Record Payment' })).toBeNull();
  });

  it.each([
    ['Mark as received', 'RECEIVED', 'Mark ₹40,000.00 on INV-000001 as received? The invoice balance goes down by this amount. This cannot be undone, only refunded.'],
    ['Mark as failed', 'FAILED', 'Mark ₹40,000.00 on INV-000001 as failed? It will not count towards the invoice. This cannot be undone; record a new payment if the money arrives later.'],
  ])('%s asks first, then sends %s and reloads', async (label, status, question) => {
    payments = [payment({ status: 'PENDING' })];
    const qc = newClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderPage(ALL, qc);
    fireEvent.click(await screen.findByRole('button', { name: label }));
    expect(dialog().textContent).toContain(question);
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole('button', { name: label }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/payments/p1aaaaaa-0000', { status }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(paymentCalls()).toBe(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['invoices'] });
  });

  it('a refund asks first, naming the amount and invoice, then sends REFUNDED', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    const text = dialog().textContent!;
    expect(text).toContain('₹40,000.00');
    expect(text).toContain('INV-000001');
    expect(text).toContain('balance goes back up');
    expect(text).toContain('does not move money');
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/payments/p1aaaaaa-0000', { status: 'REFUNDED' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a refund in flight cannot be sent twice or dismissed; no answer is reported as unconfirmed', async () => {
    let fail!: (e: Error) => void;
    patch.mockReturnValue(new Promise((_res, reject) => { fail = reject; }) as any);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Record refund' }));
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Record refund' })).toHaveProperty('disabled', true));
    expect(within(dialog()).getByRole('button', { name: 'Keep payment' })).toHaveProperty('disabled', true);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close modal' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fail(new Error('timeout'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(UNCONFIRMED));
    await waitFor(() => expect(paymentCalls()).toBe(2));
  });
});

describe('PaymentsPage: recording a payment', () => {
  it('offers sent, part-paid and overdue invoices with money owing, and no others', async () => {
    renderPage();
    await openForm();
    const options = within(screen.getByLabelText('Invoice')).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual([
      'Select invoice...',
      'INV-000001 · Asha Traders · balance ₹60,000.00',
      'INV-000002 · Asha Traders · balance ₹0.30',
      'INV-000003 · Asha Traders · balance ₹500.00',
    ]);
    expect(within(screen.getByLabelText('Status')).getAllByRole('option').map(o => o.textContent))
      .toEqual(['Received', 'Pending', 'Failed']);
  });

  it('every pick sets the amount to the balance and shows Total, Paid, Balance; no invoice clears it', async () => {
    renderPage();
    await openForm();
    type('Invoice', 'i1');
    expect(value('Amount (₹)')).toBe('60000.00');
    for (const text of ['Total: ₹1,00,000.00', 'Paid: ₹40,000.00', 'Balance: ₹60,000.00']) {
      expect(within(dialog()).getByText(text)).toBeTruthy();
    }
    type('Amount (₹)', '7');
    type('Invoice', 'i2');
    expect(value('Amount (₹)')).toBe('0.30');
    type('Invoice', '');
    expect(value('Amount (₹)')).toBe('');
  });

  it('refuses more than the balance, commas and a future date without a request', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T20:00:00Z')); // already the 24th in India
    renderPage();
    await openForm();
    expect(value('Date Paid')).toBe('2026-12-24');
    expect(screen.getByLabelText('Date Paid').getAttribute('max')).toBe('2026-12-24');
    type('Invoice', 'i2');
    type('Amount (₹)', '0.31');
    save();
    expect(await screen.findByText('Amount cannot be more than the remaining balance of ₹0.30.')).toBeTruthy();
    type('Amount (₹)', '12,50');
    type('Date Paid', '2026-12-25');
    save();
    expect(await screen.findByText('Enter an amount above zero, with at most two decimals')).toBeTruthy();
    expect(screen.getByText('Date paid cannot be in the future')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    // picking again revalidates what it fills
    type('Invoice', 'i1');
    await waitFor(() => expect(screen.queryByText('Enter an amount above zero, with at most two decimals')).toBeNull());
  });

  it('sends money as text and a plain date, then reloads payments and invoices', async () => {
    const qc = newClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderPage(ALL, qc);
    await openForm();
    type('Invoice', 'i1');
    type('Date Paid', '2026-12-20');
    type('Reference / UTR Number', ' UTR1 ');
    const before = [paymentCalls(), invoiceCalls()];
    save();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(post.mock.calls[0]).toEqual(['/api/v1/payments', {
      invoiceId: 'i1', amount: '60000.00', paidAt: '2026-12-20', method: 'BANK_TRANSFER', status: 'RECEIVED',
      referenceNumber: 'UTR1', bankName: '', chequeNumber: '', receivedBy: '', notes: '',
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    }]);
    await waitFor(() => expect(paymentCalls()).toBe(before[0] + 1));
    await waitFor(() => expect(invoiceCalls()).toBe(before[1] + 1));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['payments'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['invoices'] });
  });

  it('every attempt of one form sends one key; a reopened form sends a new one', async () => {
    post.mockRejectedValue(new Error('timeout'));
    renderPage();
    await openForm();
    type('Invoice', 'i1');
    const form = dialog().querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', false));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await openForm();
    type('Invoice', 'i1');
    save();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    const keys = post.mock.calls.map(c => (c[1] as any).idempotencyKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('cannot be closed while saving', async () => {
    post.mockReturnValue(new Promise(() => {}) as any);
    renderPage();
    await openForm();
    type('Invoice', 'i1');
    save();
    expect(await screen.findByRole('button', { name: 'Saving...' })).toHaveProperty('disabled', true);
    expect(within(dialog()).getByRole('button', { name: 'Close' })).toHaveProperty('disabled', true);
    expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
  });

  it('after no answer, the same payment can be sent again even though the balance has gone down', async () => {
    post.mockRejectedValueOnce(new Error('timeout'));
    renderPage();
    await openForm();
    type('Invoice', 'i1');
    // it did reach the server: the invoice is now paid in full
    invoices = [invoice('i1', 1, 'PAID', '0.00', { paidAmount: '100000.00' })];
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(UNCONFIRMED_FORM));
    expect(await within(dialog()).findByText('Balance: ₹0.00')).toBeTruthy();
    expect(value('Invoice')).toBe('i1');
    // only the same payment: a different amount is checked against the balance
    type('Amount (₹)', '1');
    save();
    expect(await screen.findByText('Amount cannot be more than the remaining balance of ₹0.00.')).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
    type('Amount (₹)', '60000'); // the same money, written differently
    save();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][1]).toEqual({ ...(post.mock.calls[0][1] as object), amount: '60000' });
  });

  it('closing after no answer reloads payments and invoices again', async () => {
    post.mockRejectedValue(new Error('timeout'));
    const qc = newClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    renderPage(ALL, qc);
    await openForm();
    type('Invoice', 'i1');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(UNCONFIRMED_FORM));
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', false));
    invalidate.mockClear();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['payments'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['invoices'] });
  });

  it('does not offer cached balances while the list is being fetched on opening', async () => {
    const qc = newClient();
    qc.setQueryData(['invoices', 'owing', 't1'], [invoice('i1', 1, 'SENT', '100000.00')]);
    let answer!: () => void;
    get.mockImplementation(((url: string) => url === '/api/v1/payments'
      ? Promise.resolve({ data: { data: payments } })
      : new Promise(resolve => { answer = () => resolve({ data: { data: invoices } }); })) as any);
    renderPage(ALL, qc);
    fireEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    const select = screen.getByLabelText('Invoice') as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(within(select).getByRole('option', { name: 'Loading invoices...' })).toBeTruthy();
    expect(within(select).getAllByRole('option')).toHaveLength(1);
    answer();
    await waitFor(() => expect(select.disabled).toBe(false));
    // a later background refetch leaves it usable
    void qc.invalidateQueries({ queryKey: ['invoices'] });
    await waitFor(() => expect(invoiceCalls()).toBe(2));
    expect(select.disabled).toBe(false);
    expect(within(select).getByRole('option', { name: /balance ₹60,000.00/ })).toBeTruthy();
  });

  it('a refusal from the server is shown as is and the form stays open', async () => {
    post.mockRejectedValue({ response: { data: { message: 'This was already saved with different details.' } } });
    renderPage();
    await openForm();
    type('Invoice', 'i1');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This was already saved with different details.'));
    expect(dialog()).toBeTruthy();
  });

  it('a failed invoice list shows Retry; an empty one says so', async () => {
    let fail = true;
    invoices = [];
    get.mockImplementation((async (url: string) => {
      if (url === '/api/v1/invoices' && fail) throw new Error('500');
      return { data: { data: url === '/api/v1/payments' ? payments : invoices } };
    }) as any);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    expect((await within(dialog()).findByRole('alert')).textContent).toContain('We could not load invoices.');
    expect(within(dialog()).queryByText('No invoices are waiting for payment')).toBeNull();
    fail = false;
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Retry' }));
    expect(await within(dialog()).findByText('No invoices are waiting for payment')).toBeTruthy();
  });

  it('after Retry the select says it is loading, not that there is nothing', async () => {
    let answer: () => void = () => {};
    get.mockImplementation(((url: string) => {
      if (url === '/api/v1/payments') return Promise.resolve({ data: { data: payments } });
      return invoiceCalls() === 1 ? Promise.reject(new Error('500'))
        : new Promise(resolve => { answer = () => resolve({ data: { data: invoices } }); });
    }) as any);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    fireEvent.click(await within(dialog()).findByRole('button', { name: 'Retry' }));
    expect(await within(dialog()).findByRole('option', { name: 'Loading invoices...' })).toBeTruthy();
    expect(screen.getByLabelText('Invoice')).toHaveProperty('disabled', true);
    answer();
    expect(await within(dialog()).findByRole('option', { name: /INV-000001/ })).toBeTruthy();
  });

  it('without invoice:view it says so and asks for no invoices', async () => {
    renderPage(['payment:view', 'payment:create']);
    fireEvent.click(await screen.findByRole('button', { name: 'Record Payment' }));
    expect(within(dialog()).getByText('You do not have access to invoices, so a payment cannot be recorded. Ask your administrator if you need it.')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Record Payment' })).toBeNull();
    expect(invoiceCalls()).toBe(0);
  });
});
