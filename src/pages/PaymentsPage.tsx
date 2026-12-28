import React, { useCallback, useRef, useState } from 'react';
import { Busy } from '../loading/Busy';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuth } from '../auth/public';
import { showSaved, usePieces } from '../hooks/usePieces';
import { DataTable, Column } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/dashboard/OverviewSection';
import { Invoice, Payment, PaymentMethod, PaymentStatus } from '../types';
import { formatINRFull, formatDate } from '../utils/crm';
import { toPaise } from '../utils/invoiceTotals';
import { INVOICE_STATUS } from '../utils/invoiceLabels';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '../components/notifications/notify';
import { Plus, X, ChevronDown, CreditCard, FileText, CheckCircle2, XCircle, Undo2 } from 'lucide-react';

const METHODS: Record<PaymentMethod, string> = {
  BANK_TRANSFER: 'Bank Transfer', CREDIT_CARD: 'Credit Card', UPI: 'UPI', NEFT: 'NEFT', RTGS: 'RTGS',
  IMPS: 'IMPS', CHEQUE: 'Cheque', CASH: 'Cash', OTHER: 'Other',
};
const PAYMENT_STATUS: Record<PaymentStatus, { label: string; pill: string }> = {
  RECEIVED: { label: 'Received', pill: INVOICE_STATUS.PAID.pill },
  PENDING: { label: 'Pending', pill: INVOICE_STATUS.PARTIALLY_PAID.pill },
  FAILED: { label: 'Failed', pill: INVOICE_STATUS.OVERDUE.pill },
  REFUNDED: { label: 'Refunded', pill: INVOICE_STATUS.SENT.pill },
  CANCELLED: { label: 'Cancelled', pill: INVOICE_STATUS.CANCELLED.pill },
};
type Change = 'RECEIVED' | 'FAILED' | 'REFUNDED';
/** Each change is final, so each is asked about first. */
const CHANGES: Record<Change, { title: string; keep: string; confirm: string; done: string; question: (amount: string, no: string) => string }> = {
  RECEIVED: {
    title: 'Mark as received?', keep: 'Not yet', confirm: 'Mark as received', done: 'Payment marked as received',
    question: (amount, no) => `Mark ${amount} on ${no} as received? The invoice balance goes down by this amount. This cannot be undone, only refunded.`,
  },
  FAILED: {
    title: 'Mark as failed?', keep: 'Not yet', confirm: 'Mark as failed', done: 'Payment marked as failed',
    question: (amount, no) => `Mark ${amount} on ${no} as failed? It will not count towards the invoice. This cannot be undone; record a new payment if the money arrives later.`,
  },
  REFUNDED: {
    title: 'Record a refund?', keep: 'Keep payment', confirm: 'Record refund', done: 'Refund recorded',
    question: (amount, no) => `Refund ${amount} on ${no}. The invoice balance goes back up by this amount. This records a refund but does not move money.`,
  },
};

const invoiceNo = (p: Payment) => p.invoice?.invoiceNumber || p.invoiceId.slice(0, 8);
/** What the server sends of an invoice with money owing. */
type Owing = Pick<Invoice, 'id' | 'invoiceNumber' | 'billingName' | 'status' | 'totalAmount' | 'paidAmount' | 'balance'>;
const isOpen = (inv: Owing) =>
  (inv.status === 'SENT' || inv.status === 'PARTIALLY_PAID' || inv.status === 'OVERDUE') && toPaise(inv.balance) > 0;
const rupees = (value: string) => formatINRFull(Number(value));
// en-CA writes a date as YYYY-MM-DD.
const todayInIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

// Without an answer the change may have been made.
const failureMessage = (err: any, fallback: string, unanswered: string): string => err?.response
  ? err.response.data?.message || fallback
  : unanswered;

const refreshMoney = (queryClient: ReturnType<typeof useQueryClient>) => {
  void queryClient.invalidateQueries({ queryKey: ['payments'] });
  void queryClient.invalidateQueries({ queryKey: ['invoices'] });
};

// Money stays text from the input to the server. Commas are refused, not stripped.
const paymentSchema = z.object({
  invoiceId: z.string().min(1, 'Choose an invoice'),
  amount: z.string().trim()
    .refine(v => /^\d+(\.\d{1,2})?$/.test(v) && toPaise(v) > 0, 'Enter an amount above zero, with at most two decimals'),
  paidAt: z.string().min(1, 'Date paid is required')
    .refine(v => v <= todayInIndia(), 'Date paid cannot be in the future'),
  method: z.enum(Object.keys(METHODS) as [PaymentMethod, ...PaymentMethod[]]),
  status: z.enum(['RECEIVED', 'PENDING', 'FAILED']),
  referenceNumber: z.string().trim().max(200, 'Reference number must be at most 200 characters'),
  bankName: z.string().trim().max(200, 'Bank name must be at most 200 characters'),
  chequeNumber: z.string().trim().max(200, 'Cheque number must be at most 200 characters'),
  receivedBy: z.string().trim().max(200, 'Received by must be at most 200 characters'),
  notes: z.string().trim().max(5000, 'Notes must be at most 5000 characters'),
});

type PaymentForm = z.infer<typeof paymentSchema>;

const INPUT = 'w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm';
const LABEL = 'block text-xs font-medium text-[var(--text-secondary)] mb-1.5';

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? <p id={id} role="alert" className="text-xs text-[var(--color-danger)] mt-1 font-medium">{message}</p> : null;

/** Mounted per opening, so each opening gets its own request key. */
function PaymentFormModal({ tenantId, onClose }: { tenantId: string; onClose: () => void }) {
  const { permissions } = useAuth();
  const canViewInvoices = permissions.can('invoice:view');
  const queryClient = useQueryClient();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const unanswered = useRef(false);

  // Every invoice with money owing; balances must be current here.
  const invoices = useQuery({
    queryKey: ['invoices', 'owing', tenantId],
    queryFn: () => api.get('/api/v1/invoices', { params: { owing: true } }).then(r => r.data.data as Owing[]),
    enabled: canViewInvoices,
    refetchOnMount: 'always',
  });
  // Cached balances may be old: nothing is offered until the fetch made on opening is done.
  // isLoading: Retry after a failure, when there is still nothing to show.
  const loading = canViewInvoices && (!invoices.isFetchedAfterMount || invoices.isLoading);

  const { register, handleSubmit, setValue, setError, control, formState: { errors, isSubmitted } } = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      invoiceId: '', amount: '', paidAt: todayInIndia(), method: 'BANK_TRANSFER', status: 'RECEIVED',
      referenceNumber: '', bankName: '', chequeNumber: '', receivedBy: '', notes: '',
    },
  });
  const a11y = (name: keyof PaymentForm) => ({
    id: `pay-${name}`,
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `pay-${name}-error` : undefined,
  });
  const error = (name: keyof PaymentForm) => <FieldError id={`pay-${name}-error`} message={errors[name]?.message} />;

  const invoiceId = useWatch({ control, name: 'invoiceId' });
  const all = invoices.data ?? [];
  const [picked, setPicked] = useState<Owing>();
  const listed = all.find(inv => inv.id === invoiceId);
  // Paid meanwhile, the chosen invoice is no longer among them. It stays chosen, with its new balance, so a retry can still be sent.
  const paid = useQuery({
    queryKey: ['invoices', 'one', invoiceId],
    queryFn: () => api.get(`/api/v1/invoices/${invoiceId}`).then(r => r.data as Owing),
    enabled: !!invoiceId && !loading && !listed,
  });
  const selected = invoiceId ? listed ?? paid.data ?? picked : undefined;
  const options = all.filter(isOpen);
  if (selected && !options.includes(selected)) options.push(selected);

  const pickInvoice = (id: string) => {
    const invoice = all.find(inv => inv.id === id);
    setPicked(invoice);
    setValue('amount', invoice?.balance ?? '', { shouldValidate: isSubmitted });
  };

  const save = useMutation({
    mutationFn: (payment: PaymentForm) => api.post('/api/v1/payments', { ...payment, idempotencyKey }),
    onSuccess: () => {
      toast.success('Payment recorded');
      onClose();
    },
    // The form stays open so a retry sends the same key.
    onError: (err: any) => {
      if (!err?.response) unanswered.current = true;
      // Sending again from this form is safe (same key); closing it and starting over is not.
      toast.error(failureMessage(err, 'The payment could not be saved. Try again.',
        'The save could not be confirmed. Press Record Payment again; it will not be saved twice.'));
    },
    onSettled: () => refreshMoney(queryClient),
  });

  // The server may have saved it since the last refresh.
  const close = () => {
    if (unanswered.current) refreshMoney(queryClient);
    onClose();
  };

  const submit = (data: PaymentForm) => {
    // An unanswered attempt may be what used up the balance: the server has the key and decides.
    const retry = save.error && !(save.error as any).response
      && save.variables?.invoiceId === data.invoiceId && toPaise(save.variables.amount) === toPaise(data.amount);
    if (!retry && selected && toPaise(data.amount) > toPaise(selected.balance)) {
      setError('amount', { message: `Amount cannot be more than the remaining balance of ${rupees(selected.balance)}.` }, { shouldFocus: true });
      return;
    }
    save.mutate(data);
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-labelledby="pay-form-title" className="bg-[var(--surface-overlay)] w-full max-w-2xl rounded-2xl shadow-2xl border border-[var(--border-light)] overflow-hidden my-8">
        <div className="px-6 py-5 border-b border-[var(--border-light)] flex justify-between items-center bg-[var(--surface-overlay)] sticky top-0 z-10">
          <h2 id="pay-form-title" className="text-lg font-semibold text-[var(--text-primary)]">Record New Payment</h2>
          <button type="button" aria-label="Close" onClick={close} disabled={save.isPending} className="disabled:opacity-50 p-2 -mr-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)] rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>
        
        <form noValidate onSubmit={handleSubmit(submit)}>
          <div className="p-6 space-y-8 max-h-[70vh] overflow-y-auto">
            
            {/* 1. Invoice Selection */}
            {!canViewInvoices ? (
              <p className="text-sm text-[var(--text-secondary)]">You do not have access to invoices, so a payment cannot be recorded. Ask your administrator if you need it.</p>
            ) : (<>
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><FileText size={16} className="text-[var(--text-tertiary)]"/> Invoice Details</h3>
              <div className="space-y-4">
                <div>
                  <label htmlFor="pay-invoiceId" className={LABEL}>Invoice</label>
                  <div className="relative">
                    <select className={`${INPUT} appearance-none pr-10`} {...register('invoiceId', { onChange: e => pickInvoice(e.target.value) })} {...a11y('invoiceId')} disabled={loading}>
                      <option value="">{loading ? 'Loading invoices...' : 'Select invoice...'}</option>
                      {!loading && options.map(inv => (
                        <option key={inv.id} value={inv.id}>{[inv.invoiceNumber || inv.id.slice(0, 8), inv.billingName, `balance ${rupees(inv.balance)}`].filter(Boolean).join(' · ')}</option>
                      ))}
                    </select>
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                      <ChevronDown size={16} />
                    </div>
                  </div>
                  {invoices.isError && (
                    <p role="alert" className="text-xs text-[var(--color-danger)] mt-1 font-medium">
                      Could not load invoices. <button type="button" className="underline" onClick={() => { void invoices.refetch(); }}>Retry</button>
                    </p>
                  )}
                  {!loading && invoices.isSuccess && options.length === 0 && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">No invoices are waiting for payment</p>
                  )}
                  {error('invoiceId')}
                </div>

                {selected && (
                  <div className="bg-[var(--bg-subtle)] border border-[var(--border-light)] rounded-lg p-4 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">Invoice {selected.invoiceNumber || selected.id.slice(0, 8)}</div>
                      <div className={`text-xs font-medium px-2 py-1 rounded-md ${INVOICE_STATUS[selected.status].pill}`}>{INVOICE_STATUS[selected.status].label}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                      <span>Total: {rupees(String(selected.totalAmount))}</span>
                      <span>Paid: {rupees(selected.paidAmount)}</span>
                      <span>Balance: {rupees(selected.balance)}</span>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <hr className="border-[var(--border-light)]" />

            {/* 2. Payment Information */}
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><CreditCard size={16} className="text-[var(--text-tertiary)]"/> Payment Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="pay-amount" className={LABEL}>Amount (₹)</label>
                  <input type="text" inputMode="decimal" className={INPUT} {...register('amount')} {...a11y('amount')} />
                  {error('amount')}
                </div>
                <div>
                  <label htmlFor="pay-paidAt" className={LABEL}>Date Paid</label>
                  <input type="date" max={todayInIndia()} className={INPUT} {...register('paidAt')} {...a11y('paidAt')} />
                  {error('paidAt')}
                </div>
                <div>
                  <label htmlFor="pay-method" className={LABEL}>Payment Method</label>
                  <div className="relative">
                    <select className={`${INPUT} appearance-none pr-10`} {...register('method')} {...a11y('method')}>
                      {Object.entries(METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                      <ChevronDown size={16} />
                    </div>
                  </div>
                  {error('method')}
                </div>
                <div>
                  <label htmlFor="pay-status" className={LABEL}>Status</label>
                  <div className="relative">
                    <select className={`${INPUT} appearance-none pr-10`} {...register('status')} {...a11y('status')}>
                      <option value="RECEIVED">Received</option>
                      <option value="PENDING">Pending</option>
                      <option value="FAILED">Failed</option>
                    </select>
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                      <ChevronDown size={16} />
                    </div>
                  </div>
                  {error('status')}
                </div>
              </div>
            </section>

            <hr className="border-[var(--border-light)]" />

            {/* 3. Transaction Details */}
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">Transaction Details</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
                <div>
                  <label htmlFor="pay-referenceNumber" className={LABEL}>Reference / UTR Number</label>
                  <input type="text" className={INPUT} {...register('referenceNumber')} {...a11y('referenceNumber')} placeholder="e.g. UTR123456" />
                  {error('referenceNumber')}
                </div>
                <div>
                  <label htmlFor="pay-bankName" className={LABEL}>Bank Name</label>
                  <input type="text" className={INPUT} {...register('bankName')} {...a11y('bankName')} placeholder="e.g. HDFC Bank" />
                  {error('bankName')}
                </div>
                <div>
                  <label htmlFor="pay-chequeNumber" className={LABEL}>Cheque Number</label>
                  <input type="text" className={INPUT} {...register('chequeNumber')} {...a11y('chequeNumber')} placeholder="If applicable" />
                  {error('chequeNumber')}
                </div>
                <div>
                  <label htmlFor="pay-receivedBy" className={LABEL}>Received By</label>
                  <input type="text" className={INPUT} {...register('receivedBy')} {...a11y('receivedBy')} placeholder="Name of recipient" />
                  {error('receivedBy')}
                </div>
              </div>
              <div>
                <label htmlFor="pay-notes" className={LABEL}>Notes</label>
                <textarea className={`${INPUT} resize-y`} rows={2} {...register('notes')} {...a11y('notes')} placeholder="Any additional notes..." />
                {error('notes')}
              </div>
            </section>
            </>)}
          </div>

          <div className="px-6 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-light)] flex justify-end gap-3 rounded-b-2xl">
            <button type="button" className="px-4 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed" onClick={close} disabled={save.isPending}>Cancel</button>
            {canViewInvoices && (
              <button type="submit" className="px-5 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-inverse)] bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed" disabled={save.isPending}>
                <Busy on={save.isPending} say="Saving">Record Payment</Busy>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

const COLUMNS: Column<Payment>[] = [
  { key: 'referenceNumber', label: 'Ref No.', render: (val) => <span className="font-medium text-[var(--text-primary)]">{val || '–'}</span> },
  { key: 'invoiceId', label: 'Invoice', render: (_val, p) => (
    <>
      <span className="font-medium text-[var(--text-primary)]">{invoiceNo(p)}</span>
      {p.invoice?.billingName && <span className="block text-xs text-[var(--text-tertiary)]">{p.invoice.billingName}</span>}
    </>
  ) },
  { key: 'amount', label: 'Amount', align: 'right', render: (val) => <span className="font-semibold text-[var(--text-primary)]">{formatINRFull(Number(val))}</span> },
  { key: 'method', label: 'Method', render: (_val, p) => METHODS[p.method] },
  { key: 'status', label: 'Status', render: (_val, p) => (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${PAYMENT_STATUS[p.status].pill}`}>
      {PAYMENT_STATUS[p.status].label}
    </span>
  ) },
  { key: 'paidAt', label: 'Date', render: (val) => val ? formatDate(String(val), { utc: true }) : '-' },
];

export function PaymentsPage() {
  const { user, permissions } = useAuth();
  const tenantId = (user as any)?.tenantId || localStorage.getItem('tenantId') || '';
  const canView = permissions.can('payment:view');
  const canCreate = permissions.can('payment:create');
  const canEdit = permissions.can('payment:edit');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ payment: Payment; status: Change } | null>(null);

  const queryClient = useQueryClient();
  const { rows: payments, end, isLoading, isError, refetch } = usePieces<Payment>('payments', tenantId, canView);

  const changeStatus = useMutation({
    mutationFn: ({ payment, status }: { payment: Payment; status: Change }) =>
      api.patch(`/api/v1/payments/${payment.id}`, { status }),
    onSuccess: (res, { payment, status }) => {
      showSaved<Payment>(queryClient, 'payments', { ...res.data, id: payment.id });
      toast.success(CHANGES[status].done);
      setConfirm(null);
    },
    onError: (err) => toast.error(failureMessage(err, 'The payment could not be changed. Try again.',
      'The save could not be confirmed. Check the payment list before trying again.')),
    // Also after a refusal: the row on screen may be out of date.
    onSettled: () => refreshMoney(queryClient),
  });
  const closeConfirm = () => { if (!changeStatus.isPending) setConfirm(null); };

  const rowActions = useCallback((payment: Payment) => {
    const action = (label: string, icon: React.ReactNode, status: Change) => (
      <button type="button" className="btn btn-icon" title={label} aria-label={label} onClick={() => setConfirm({ payment, status })}>{icon}</button>
    );
    return (
      <div className="flex items-center gap-1">
        {payment.status === 'PENDING' && (
          <>
            {action('Mark as received', <CheckCircle2 size={15} />, 'RECEIVED')}
            {action('Mark as failed', <XCircle size={15} />, 'FAILED')}
          </>
        )}
        {payment.status === 'RECEIVED' && action('Refund', <Undo2 size={15} />, 'REFUNDED')}
      </div>
    );
  }, []);

  if (!canView) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <EmptyState title="Payments">You do not have access to payments. Ask your administrator if you need it.</EmptyState>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Payments</h1>
          <p className="text-sm text-[var(--text-tertiary)]">Track and manage incoming transactions</p>
        </div>
        {canCreate && (
          <div style={{ display: 'flex', gap: '12px' }}>
            <button className="flex items-center gap-2 bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--text-inverse)] px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm" onClick={() => setIsModalOpen(true)}>
              <Plus size={16} /> Record Payment
            </button>
          </div>
        )}
      </div>

      {isError ? (
        <LoadError what="your payments" wholePage onRetry={() => { void refetch(); }} />
      ) : payments && payments.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] border-dashed">
          <CreditCard size={48} className="text-[var(--text-tertiary)] mb-4" />
          <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">No payments recorded</h2>
          <p className="text-sm text-[var(--text-tertiary)]">Record your first payment to keep track of revenue.</p>
        </div>
      ) : (
        // From md up the actions column stays in view while the rest scrolls; its cells need
        // the row's own opaque background (the header cell already has one).
        <div className={`bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] shadow-sm overflow-hidden [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap ${canEdit ? 'md:[&_th:last-child]:sticky md:[&_th:last-child]:right-0 md:[&_td:last-child]:sticky md:[&_td:last-child]:right-0 md:[&_td:last-child]:bg-[var(--bg-app)] md:[&_tr:hover_td:last-child]:bg-[var(--bg-subtle)]' : ''}`}>
          <DataTable
            data={payments ?? []}
            columns={COLUMNS}
            isLoading={isLoading}
            rowKey="id"
            rowActions={canEdit ? rowActions : undefined}
          />
          {end}
        </div>
      )}

      {isModalOpen && <PaymentFormModal tenantId={tenantId} onClose={() => setIsModalOpen(false)} />}

      <Modal
        isOpen={!!confirm}
        onClose={closeConfirm}
        size="sm"
        title={confirm ? CHANGES[confirm.status].title : ''}
        footer={confirm && (
          <div className="flex justify-end gap-3">
            <button type="button" className="btn btn-secondary" disabled={changeStatus.isPending} onClick={closeConfirm}>{CHANGES[confirm.status].keep}</button>
            <button type="button" className="btn btn-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate(confirm)}>{CHANGES[confirm.status].confirm}</button>
          </div>
        )}
      >
        {confirm && (
          <p className="text-sm text-[var(--text-secondary)]">
            {CHANGES[confirm.status].question(formatINRFull(Number(confirm.payment.amount)), invoiceNo(confirm.payment))}
          </p>
        )}
      </Modal>
    </div>
  );
}
