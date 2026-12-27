import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvoicesPage } from './InvoicesPage';
import { invoiceTotals } from '../utils/invoiceTotals';
import { api } from '../services/api';
import { toast } from '../components/notifications/notify';

let granted: string[] = [];
vi.mock('../auth/public', () => ({
  useAuth: () => ({ user: { tenantId: 't1' }, permissions: { can: (p: string) => granted.includes(p) } }),
}));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../components/pdf/InvoiceDownloadLink', () => ({
  default: () => <button type="button" aria-label="Download PDF" />,
}));

const invoice = (over: object = {}) => ({
  id: 'i1', invoiceNumber: 'INV-000001', billingName: 'Neg Enterprises', invoiceDate: '2026-12-01T00:00:00.000Z',
  dueDate: null, amount: '999.99', taxPercentage: '0', discount: '0', otherCharges: '0', taxAmount: '0',
  totalAmount: '999.99', paidAmount: '400.50', refundedAmount: '0.00', balance: '599.49', status: 'DRAFT',
  paymentTerms: null, internalNotes: null, updatedAt: '2026-12-01T10:00:00.123Z',
  opportunity: { lead: { firstName: 'Neg', lastName: 'Y' } }, ...over,
});
const LEADS = [
  { id: 'l1', firstName: 'Neg', lastName: 'Y', company: 'Company not set', expectedValue: '5000' },
  { id: 'l2', firstName: 'Asha', lastName: 'Rao', company: 'Rao Traders', expectedValue: null },
];

let invoices: object[] = [];
const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const patch = vi.mocked(api.patch);

function renderPage(permissions = ['invoice:view', 'invoice:create', 'invoice:edit']) {
  granted = permissions;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { qc, ...render(<QueryClientProvider client={qc}><InvoicesPage /></QueryClientProvider>) };
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Invoice' }));
async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: /New Invoice/ }));
  await screen.findByRole('option', { name: 'Neg Y' });
}

beforeEach(() => {
  vi.clearAllMocks();
  invoices = [invoice()];
  get.mockImplementation((async (url: string) =>
    url === '/api/v1/leads' ? { data: { data: LEADS } } : { data: { data: invoices } }) as any);
  post.mockResolvedValue({ data: {} } as any);
  patch.mockResolvedValue({ data: {} } as any);
});
afterEach(cleanup);

describe('invoiceTotals', () => {
  it('works in whole paise and rounds tax half up', () => {
    expect(invoiceTotals({ amount: '999.99', discount: '0', taxPercentage: '18', otherCharges: '0' }))
      .toEqual({ taxAmount: 18000, totalAmount: 117999 });
    expect(invoiceTotals({ amount: '2.50', discount: '0', taxPercentage: '1', otherCharges: '0' }).taxAmount).toBe(3);
    expect(invoiceTotals({ amount: '100', discount: '10', taxPercentage: '12.5', otherCharges: '0.1' }))
      .toEqual({ taxAmount: 1125, totalAmount: 10135 });
  });
});

describe('InvoicesPage', () => {
  it('shows paise, the billing name, Paid and Balance', async () => {
    renderPage();
    expect((await screen.findAllByText('₹999.99')).length).toBe(2);
    expect(screen.getByText('₹400.50')).toBeTruthy();
    expect(screen.getByText('₹599.49')).toBeTruthy();
    expect(screen.getByText('Neg Enterprises')).toBeTruthy();
  });

  it('shows no balance for a cancelled invoice', async () => {
    invoices = [invoice({ status: 'CANCELLED' })];
    renderPage();
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(screen.getByText('–')).toBeTruthy();
    expect(screen.queryByText('₹599.49')).toBeNull();
  });

  it('a server failure shows Retry and recovers, never "no data"', async () => {
    get.mockRejectedValueOnce(new Error('Server Error: 500'));
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load your invoices');
    expect(screen.queryByText(/No invoices found|No data/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('INV-000001')).toBeTruthy();
  });

  it('without invoice:view it explains why and asks for nothing', () => {
    renderPage([]);
    expect(screen.getByText('You do not have access to invoices. Ask your administrator if you need it.')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });

  it('a draft can be edited, sent, cancelled or downloaded; a paid one only downloaded', async () => {
    invoices = [invoice(), invoice({ id: 'i2', invoiceNumber: 'INV-000002', status: 'PAID' })];
    renderPage();
    const actions = async (no: string) => {
      const row = (await screen.findByText(no)).closest('tr')!;
      return within(row).getAllByRole('button').map(b => b.getAttribute('aria-label'));
    };
    expect(await actions('INV-000001')).toEqual(['Edit draft', 'Mark as sent', 'Cancel invoice', 'Download PDF']);
    expect(await actions('INV-000002')).toEqual(['Download PDF']);
  });

  it('offers Cancel on an overdue invoice only while nothing is paid', async () => {
    invoices = [
      invoice({ status: 'OVERDUE', paidAmount: '0.00' }),
      invoice({ id: 'i2', invoiceNumber: 'INV-000002', status: 'OVERDUE' }),
    ];
    renderPage();
    await screen.findByText('INV-000001');
    expect(screen.getAllByRole('button', { name: 'Cancel invoice' })).toHaveLength(1);
  });

  it('offers Cancel on an issued invoice whose total is 0, but not on a cancelled one', async () => {
    invoices = [
      invoice({ status: 'PAID', totalAmount: '0', paidAmount: '0.00', balance: '0.00' }),
      invoice({ id: 'i2', invoiceNumber: 'INV-000002', status: 'CANCELLED', paidAmount: '0.00' }),
    ];
    renderPage();
    const row = (await screen.findByText('INV-000001')).closest('tr')!;
    expect(within(row).getByRole('button', { name: 'Cancel invoice' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Cancel invoice' })).toHaveLength(1);
  });

  it('marking as sent asks first and sends only the status and the version seen', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('no email is sent');
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/invoices/i1', { status: 'SENT', updatedAt: '2026-12-01T10:00:00.123Z' }));
  });

  it('cancelling sends no version', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel invoice' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel invoice' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect((patch.mock.calls[0][1] as any).updatedAt).toBeUndefined();
  });

  it.each([['Edit draft', 'Save Invoice'], ['Mark as sent', 'Mark as sent']])(
    '%s sends the version from when it was opened; a 409 shows the message and refreshes the list', async (open, confirm) => {
      const message = 'This invoice was changed after you opened it. Close this and open it again.';
      patch.mockRejectedValue({ response: { status: 409, data: { message } } });
      const qc = renderPage().qc;
      fireEvent.click(await screen.findByRole('button', { name: open }));
      invoices = [invoice({ amount: '10.00', totalAmount: '10.00', updatedAt: '2026-12-02T10:00:00.000Z' })];
      await qc.invalidateQueries({ queryKey: ['invoices'] });
      await screen.findAllByText('₹10.00');
      const listCalls = () => get.mock.calls.filter(c => c[0] === '/api/v1/invoices').length;
      const before = listCalls();
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirm }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
      expect(patch.mock.calls[0][1]).toMatchObject({ updatedAt: '2026-12-01T10:00:00.123Z' });
      await waitFor(() => expect(listCalls()).toBe(before + 1));
    });

  it('after a save, sending uses the saved amount and version even before the list has reloaded', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    const { opportunity: _omitted, ...saved } = invoice({ taxPercentage: '18', totalAmount: '1179.99', updatedAt: '2026-12-02T10:00:00.000Z' });
    patch.mockResolvedValue({ data: saved } as any); // as PATCH /invoices/:id answers
    get.mockImplementation(() => new Promise(() => {}) as any); // the reload never answers
    save();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await screen.findByText('₹1,179.99');
    fireEvent.click(screen.getByRole('button', { name: 'Mark as sent' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('₹1,179.99');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/v1/invoices/i1', { status: 'SENT', updatedAt: '2026-12-02T10:00:00.000Z' }));
  });

  it('a client without a company cannot be saved until a billing name is typed', async () => {
    renderPage();
    await openForm();
    expect(screen.queryByText(/Company not set/)).toBeNull();
    type('Client', 'l1');
    expect((screen.getByLabelText('Billing Name') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Subtotal Amount/) as HTMLInputElement).value).toBe('5000');
    expect(screen.getByText('This client has no company name. Enter the name to print on the invoice.')).toBeTruthy();
    save();
    expect(await screen.findByText('Billing name is required')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    type('Billing Name', 'Neg Enterprises');
    save();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ leadId: 'l1', billingName: 'Neg Enterprises', amount: '5000', status: 'DRAFT' });
  });

  it('a cleared Tax field saves as 0, and bad fields say why', async () => {
    renderPage();
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '10.005');
    type('Tax (%)', '101');
    type(/Discount/, '-1');
    type(/Other Charges/, 'abc');
    save();
    expect(await screen.findByText('Enter an amount above zero, with at most two decimals')).toBeTruthy();
    expect(screen.getByText('Enter a tax rate from 0 to 100, with at most two decimals')).toBeTruthy();
    expect(screen.getAllByText('Enter zero or more, with at most two decimals')).toHaveLength(2);
    expect(post).not.toHaveBeenCalled();
    type(/Subtotal Amount/, '999.99');
    type('Tax (%)', '');
    type(/Discount/, '');
    type(/Other Charges/, '');
    save();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post.mock.calls[0][1]).toMatchObject({ amount: '999.99', taxPercentage: '0', discount: '0', otherCharges: '0' });
  });

  it('every attempt of one form sends one key; a reopened form sends a new one', async () => {
    post.mockRejectedValue(new Error('timeout'));
    renderPage();
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '100');
    const form = screen.getByRole('button', { name: 'Save Invoice' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '100');
    save();
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    const keys = post.mock.calls.map(c => (c[1] as any).idempotencyKey);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('editing a draft patches it; a cleared due date is sent as null', async () => {
    invoices = [invoice({ dueDate: '2026-12-31T00:00:00.000Z' })];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    type('Due Date', '');
    save();
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][0]).toBe('/api/v1/invoices/i1');
    expect(patch.mock.calls[0][1]).toMatchObject({ billingName: 'Neg Enterprises', amount: '999.99', dueDate: null, status: 'DRAFT' });
    expect(patch.mock.calls[0][1]).not.toHaveProperty('leadId');
    expect(patch.mock.calls[0][1]).not.toHaveProperty('idempotencyKey');
  });
});

describe('InvoicesPage: client, saving and confirming', () => {
  const amountBox = () => screen.getByLabelText(/Subtotal Amount/) as HTMLInputElement;

  it('does not carry one client\'s amount over to the next', async () => {
    renderPage();
    await openForm();
    type('Client', 'l1');
    expect(amountBox().value).toBe('5000');
    type('Client', 'l2');
    expect(amountBox().value).toBe('');
    type('Client', 'l1');
    type('Client', '');
    expect(amountBox().value).toBe('');
    type('Client', 'l1');
    type(/Subtotal Amount/, '700');
    type('Client', 'l2');
    expect(amountBox().value).toBe('700');
  });

  it('cannot be closed while a save is in flight', async () => {
    post.mockReturnValue(new Promise(() => {}) as any);
    renderPage();
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '100');
    save();
    expect(await screen.findByRole('button', { name: 'Saving...' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
  });

  it('with no answer from the server it says so, stays open and refreshes the list, again on closing', async () => {
    post.mockRejectedValue(new Error('timeout'));
    renderPage();
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '100');
    const listCalls = () => get.mock.calls.filter(c => c[0] === '/api/v1/invoices').length;
    const before = listCalls();
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      'The save could not be confirmed. Press Save Invoice again; it will not be saved twice.'));
    await waitFor(() => expect(listCalls()).toBe(before + 1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save Invoice' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(listCalls()).toBe(before + 2));
  });

  it('when editing, no answer sends people to the list, not to a second save', async () => {
    patch.mockRejectedValue(new Error('timeout'));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      'The save could not be confirmed. Check the invoice list before trying again.'));
  });

  it('without access to clients it says so, without Retry', async () => {
    get.mockImplementation((async (url: string) => {
      if (url === '/api/v1/leads') throw { response: { status: 403, data: { message: "You don't have permission." } } };
      return { data: { data: invoices } };
    }) as any);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /New Invoice/ }));
    expect((await screen.findByRole('alert')).textContent)
      .toBe('You do not have access to clients, so you cannot create an invoice. Ask your administrator.');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('a refusal from the server is shown as is', async () => {
    post.mockRejectedValue({ response: { data: { message: 'This request was already used for a different invoice.' } } });
    renderPage();
    await openForm();
    type('Client', 'l2');
    type(/Subtotal Amount/, '100');
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('This request was already used for a different invoice.'));
  });

  it('a draft cannot lose its number or date silently', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    expect(screen.queryByText('(Auto if empty)')).toBeNull();
    type(/Invoice Number/, '');
    type('Invoice Date', '');
    save();
    expect(await screen.findByText('Invoice number is required')).toBeTruthy();
    expect(screen.getByText('Invoice date is required')).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
  });

  it('a draft that never had a number can be saved without one', async () => {
    invoices = [invoice({ invoiceNumber: null })];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    save();
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect((patch.mock.calls[0][1] as any).invoiceNumber).toBeUndefined();
  });

  it('confirms sending with the total the server will calculate', async () => {
    invoices = [invoice({ taxPercentage: '18', totalAmount: '1.00', invoiceNumber: null })];
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    expect(screen.getByRole('dialog').textContent).toContain('i1 for ₹1,179.99.');
  });

  it('finds a client by the full name shown', async () => {
    renderPage();
    await openForm();
    type('Search clients', 'asha rao');
    await waitFor(() => expect(screen.queryByRole('option', { name: 'Neg Y' })).toBeNull());
    expect(await screen.findByRole('option', { name: 'Asha Rao (Rao Traders)' })).toBeTruthy();
    const searches = get.mock.calls.filter(c => c[0] === '/api/v1/leads').map(c => (c[1] as any).params.search);
    expect(searches).toEqual([undefined, 'asha']);
  });

  const lastSearch = () => (get.mock.calls.filter(c => c[0] === '/api/v1/leads').at(-1)![1] as any).params.search;

  it('sends the longest word of a name', async () => {
    renderPage();
    await openForm();
    type('Search clients', 'Shree Ganesh Traders');
    await waitFor(() => expect(lastSearch()).toBe('traders'));
  });

  it('sends a phone number whole and leaves the matching to the server', async () => {
    renderPage();
    await openForm();
    type('Search clients', '+91 98765 43210');
    await waitFor(() => expect(lastSearch()).toBe('+91 98765 43210'));
    // the leads returned carry no phone here, so filtering in the browser would hide them
    expect(await screen.findByRole('option', { name: 'Neg Y' })).toBeTruthy();
  });
});
