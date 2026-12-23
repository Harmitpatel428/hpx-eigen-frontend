import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvoicesPage } from './InvoicesPage';
import { invoiceTotals } from '../utils/invoiceTotals';
import { api } from '../services/api';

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
  paymentTerms: null, internalNotes: null, opportunity: { lead: { firstName: 'Neg', lastName: 'Y' } }, ...over,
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
  return render(<QueryClientProvider client={qc}><InvoicesPage /></QueryClientProvider>);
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
    expect((await screen.findByRole('alert')).textContent).toContain('We could not load your invoices');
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

  it('marking as sent asks first and sends only the status', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as sent' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('no email is sent');
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/v1/invoices/i1', { status: 'SENT' }));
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
