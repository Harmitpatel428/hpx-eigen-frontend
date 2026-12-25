import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InvoicesPage } from './InvoicesPage';
import { PaymentsPage } from './PaymentsPage';
import { DataTable } from '../components/DataTable';
import { usePieces } from '../hooks/usePieces';
import { api } from '../services/api';
import { toast } from '../components/notifications/notify';

vi.setConfig({ testTimeout: 60000 });
const pdf = vi.hoisted(() => ({ loaded: vi.fn(), made: vi.fn() }));
vi.mock('../components/pdf/InvoicePdfDocument', () => {
  pdf.loaded();
  return { invoicePdf: async (...asked: unknown[]) => { pdf.made(...asked); return new Blob(['pdf']); } };
});
const me = { user: { tenantId: 't1', firm: { name: 'V4UB Solutions', color: '#123456', logoUrl: null } }, permissions: { can: () => true } };
vi.mock('../auth/public', () => ({ useAuth: () => me }));
vi.mock('../auth/context/AuthContext', () => ({ useAuth: () => me }));
vi.mock('../services/api', () => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock('../components/notifications/notify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type Row = { id: string; [field: string]: unknown };
const invoice = (n: number, over: object = {}): Row => ({
  id: `i${n}`, invoiceNumber: `INV-${n}`, billingName: 'Asha Traders', invoiceDate: '2026-12-01T00:00:00.000Z', dueDate: null,
  amount: '100', taxPercentage: '0', discount: '0', otherCharges: '0', taxAmount: '0', totalAmount: '100.00', paidAmount: '0.00', refundedAmount: '0.00', balance: '100.00',
  status: 'DRAFT', paymentTerms: null, internalNotes: null, updatedAt: '2026-12-01T10:00:00.123Z', opportunity: { lead: { firstName: 'Asha', lastName: 'Rao' } }, ...over,
});
const payment = (n: number): Row => ({
  id: `p${n}`, invoiceId: 'i1', amount: '10.00', method: 'CASH', status: 'RECEIVED', referenceNumber: `REF-${n}`, paidAt: '2026-12-01T00:00:00.000Z', invoice: { id: 'i1', invoiceNumber: 'INV-1', billingName: null },
});
const many = <T,>(count: number, make: (n: number) => T) => Array.from({ length: count }, (_, n) => make(n + 1));

let server: { invoices: Row[]; payments: Row[]; old?: boolean };
/** Requests with this mark wait until let go, or fail. */
let wait: Record<string, Promise<unknown>>;
const get = vi.mocked(api.get), patch = vi.mocked(api.patch), post = vi.mocked(api.post);
const lists = (name = 'invoices') => get.mock.calls.filter(([url]) => url === `/api/v1/${name}`).map(([, config]) => (config as { params?: object } | undefined)?.params ?? {});
const show = (page: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{page}</QueryClientProvider>);
const rows = () => [...document.querySelectorAll('tbody tr')].map((row) => /(INV|REF)-\d+/.exec(row.textContent!)![0]);
const row = (no: string) => screen.getByText(no).closest('tr')!;
/** Hundreds of rows take the test's browser a while. */
const drawn = (count: number) => waitFor(() => expect(document.querySelectorAll('tbody tr')).toHaveLength(count), { timeout: 20000 });
function gate() { let open!: () => void, fail!: () => void; const promise = new Promise<void>((yes, no) => { open = yes; fail = () => no(new Error('500')); }); promise.catch(() => undefined); return { promise, open, fail }; }

beforeEach(() => {
  vi.clearAllMocks();
  wait = {};
  server = { invoices: many(120, invoice), payments: many(120, payment) };
  get.mockImplementation((async (url: string, config?: { params?: { limit?: number; after?: string; owing?: boolean } }) => {
    const [, name, id] = /^\/api\/v1\/(invoices|payments)(?:\/(.+))?$/.exec(url)! as unknown as [string, 'invoices' | 'payments', string?];
    const all = server[name], { limit, after, owing } = config?.params ?? {};
    await wait[id ?? after ?? (owing ? 'owing' : 'first')];
    if (id) return { data: all.find((r) => r.id === id) };
    if (server.old) return { data: { data: all, total: all.length } };
    if (owing) return { data: { data: all.filter((r) => r.status === 'SENT' && r.balance !== '0.00') } };
    const from = after ? all.findIndex((r) => r.id === after) + 1 : 0, piece = all.slice(from, from + limit!);
    return { data: { data: piece, next: from + limit! < all.length ? piece.at(-1)!.id : null } };
  }) as never);
  patch.mockResolvedValue({ data: {} } as never);
  post.mockResolvedValue({ data: {} } as never);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe.each([['invoices', InvoicesPage, 'INV', invoice], ['payments', PaymentsPage, 'REF', payment]] as const)('the list of %s', (name, Page, no, make) => {
  it('shows its first hundred at once and the rest as they come, in order', async () => {
    server[name] = many(320, make);
    const second = gate();
    wait[server[name][99].id] = second.promise;
    show(<Page />);
    await drawn(100);
    expect(rows()).toEqual(many(100, (n) => `${no}-${n}`));
    second.open();
    await drawn(server[name].length);
    expect(rows()).toEqual(server[name].map((_, n) => `${no}-${n + 1}`));
    expect(lists(name)[0]).toEqual({ limit: 100 });
    expect(lists(name)[1]).toEqual({ limit: 200, after: server[name][99].id });
    expect(lists(name)).toHaveLength(3);
  });

  it('keeps what it has when a further piece fails, and asks for that piece again', async () => {
    const second = gate();
    wait[server[name][99].id] = second.promise;
    show(<Page />);
    await drawn(100);
    second.fail();
    expect((await screen.findByRole('alert', {}, { timeout: 20000 })).textContent).toContain(`We could not load the rest of your ${name}`);
    expect(rows()).toHaveLength(100);
    const asked = lists(name).length;
    delete wait[server[name][99].id];
    fireEvent.click(screen.getByText('Retry'));
    await drawn(server[name].length);
    expect(lists(name)[asked]).toEqual({ limit: 200, after: server[name][99].id });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('works with a server that does not know pieces yet', async () => {
    server.old = true;
    show(<Page />);
    await drawn(server[name].length);
    expect(lists(name)).toHaveLength(1);
  });
});

describe('a list past a thousand rows', () => {
  it('goes on only when its end comes near', async () => {
    let seen!: (entries: Array<{ isIntersecting: boolean }>) => void;
    vi.stubGlobal('IntersectionObserver', class { constructor(callback: typeof seen) { seen = callback; } observe() {} disconnect() {} });
    const List = () => { const { rows: now, end } = usePieces<Row>('invoices', 't1', true); return <><table><tbody>{now?.map((r) => <tr key={r.id}><td>{String(r.invoiceNumber)}</td></tr>)}</tbody></table>{end}</>; };
    server.invoices = many(3000, invoice);
    show(<List />);
    await drawn(1100);
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)); });
    expect(lists()).toHaveLength(6);
    // The end is near until the new rows push it away, which a browser reports after drawing them.
    act(() => seen([{ isIntersecting: true }]));
    await waitFor(() => { if (rows().length > 1100) { seen([{ isIntersecting: false }]); return; } throw new Error('nothing new yet'); }, { timeout: 20000, interval: 1 });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 300)); });
    expect(document.querySelectorAll('tbody tr').length).toBeLessThanOrEqual(1500);
  });
});

describe('Invoices', () => {
  it('a draft saved far down the list changes in its place, before the list has reloaded', async () => {
    show(<InvoicesPage />);
    await drawn(120);
    fireEvent.click(within(row('INV-115')).getByRole('button', { name: 'Edit draft' }));
    fireEvent.change(screen.getByLabelText('Subtotal Amount (₹)'), { target: { value: '777' } });
    patch.mockResolvedValueOnce({ data: { id: 'i115', amount: '777', totalAmount: '777.00', updatedAt: 'later' } } as never);
    wait.first = new Promise(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Save Invoice' }));
    await waitFor(() => expect(within(row('INV-115')).getAllByText('₹777.00')).toHaveLength(2));
    expect(rows()).toHaveLength(120);
    expect(row('INV-115').textContent).toContain('Asha Traders');
  });

  it('a new status shows at once, before the list has reloaded', async () => {
    show(<InvoicesPage />);
    await drawn(120);
    fireEvent.click(within(row('INV-3')).getByRole('button', { name: 'Mark as sent' }));
    patch.mockResolvedValueOnce({ data: { id: 'i3', status: 'SENT' } } as never);
    wait.first = new Promise(() => undefined);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as sent' }));
    await waitFor(() => expect(within(row('INV-3')).getByText('Sent')).toBeTruthy());
    expect(within(row('INV-4')).getByText('Draft')).toBeTruthy();
  });

  it('brings the PDF code only when a PDF is about to be asked for', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:pdf', revokeObjectURL: () => undefined }));
    show(<InvoicesPage />);
    await drawn(120);
    const button = within(row('INV-2')).getByRole('button', { name: 'Download PDF' });
    expect(pdf.loaded).not.toHaveBeenCalled();
    fireEvent.pointerEnter(button);
    await waitFor(() => expect(pdf.loaded).toHaveBeenCalledTimes(1));
    expect(pdf.made).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(pdf.made).toHaveBeenCalledWith({ invoice: expect.objectContaining({ id: 'i2' }), firm: me.user.firm, logo: null }));
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('Payments', () => {
  it('draws no row again while a change is saved, and sends no second one', async () => {
    show(<PaymentsPage />);
    await drawn(120);
    let answer!: (reply: { data: object }) => void;
    patch.mockReturnValueOnce(new Promise((ok) => { answer = ok; }) as never);
    const refund = (no: string) => within(row(no)).getByRole('button', { name: 'Refund' }), confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Record refund' });
    fireEvent.click(refund('REF-7'));
    const changed = vi.fn(), eye = new MutationObserver(changed);
    eye.observe(document.querySelector('tbody')!, { subtree: true, childList: true, attributes: true });
    fireEvent.click(confirm());
    await waitFor(() => expect(confirm()).toHaveProperty('disabled', true));
    fireEvent.click(refund('REF-8'));
    fireEvent.click(confirm());
    expect(changed).not.toHaveBeenCalled();
    eye.disconnect();
    server.payments[6] = { ...payment(7), status: 'REFUNDED' };
    await act(async () => answer({ data: server.payments[6] }));
    await waitFor(() => expect(row('REF-7').textContent).toContain('Refunded'));
    expect(patch.mock.calls).toEqual([['/api/v1/payments/p7', { status: 'REFUNDED' }]]);
  });
});

describe('recording a payment', () => {
  it('asks only for invoices with money owing, and keeps the chosen one when it is paid meanwhile', async () => {
    server.invoices = [invoice(1, { status: 'SENT' }), invoice(2, { status: 'PAID', balance: '0.00' }), invoice(3, { status: 'SENT' })];
    show(<PaymentsPage />);
    await drawn(120);
    fireEvent.click(screen.getByRole('button', { name: 'Record Payment' }));
    const select = screen.getByLabelText('Invoice') as HTMLSelectElement;
    await waitFor(() => expect(select.options).toHaveLength(3));
    expect(lists()).toEqual([{ owing: true }]);
    fireEvent.change(select, { target: { value: 'i1' } });
    // Someone else records the whole amount; this form's own attempt fails.
    server.invoices[0] = invoice(1, { status: 'PAID', paidAmount: '100.00', balance: '0.00' });
    post.mockRejectedValueOnce({ response: { data: { message: 'Amount is more than the remaining balance.' } } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Record Payment' }));
    expect(await screen.findByText('Balance: ₹0.00')).toBeTruthy();
    expect(select.value).toBe('i1');
    expect([...select.options].map((o) => o.value)).toEqual(['', 'i3', 'i1']);
  });
});

describe('DataTable', () => {
  it('draws only rows that are new or have changed', () => {
    const drawn = vi.fn((value: string) => value), data = many(3, (n) => ({ id: `r${n}`, name: `Row ${n}` }));
    const table = (rowsNow: typeof data) => <DataTable data={rowsNow} columns={columns} rowKey="id" />, columns = [{ key: 'name', label: 'Name', render: drawn }];
    const view = render(table(data));
    expect(drawn).toHaveBeenCalledTimes(3);
    view.rerender(table([data[0], { id: 'r2', name: 'Changed' }, data[2], { id: 'r4', name: 'Row 4' }]));
    expect(drawn.mock.calls.slice(3).map(([value]) => value)).toEqual(['Changed', 'Row 4']);
    expect(screen.getAllByRole('row')).toHaveLength(5);
  });
});
