import React, { useRef, useState, Suspense } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuth } from '../auth/public';
import { DataTable, Column } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';
import { LoadError } from '../components/dashboard/OverviewSection';
import { Invoice, Lead } from '../types';
import { formatINRFull, formatDate, debounce } from '../utils/crm';
import { INVOICE_STATUS, usableName } from '../utils/invoiceLabels';
import { invoiceTotals, toPaise } from '../utils/invoiceTotals';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '../components/notifications/notify';
import { Plus, X, ChevronDown, FileText, User, IndianRupee, Pencil, Send, Ban } from 'lucide-react';

// @react-pdf/renderer is ~470 KB gzipped; load it as its own chunk only when an
// invoice row's download control renders, not as part of the InvoicesPage chunk.
const InvoiceDownloadLink = React.lazy(() => import('../components/pdf/InvoiceDownloadLink'));

const personName = (p?: { firstName?: string; lastName?: string }) =>
  [p?.firstName, p?.lastName].filter(Boolean).join(' ');
const clientLabel = (lead: Lead) =>
  usableName(lead.company) ? `${personName(lead)} (${usableName(lead.company)})` : personName(lead);

const invoiceNo = (inv: Invoice) => inv.invoiceNumber || String(inv.id).slice(0, 8);

const serverMessage = (err: any, fallback: string): string => err?.response?.data?.message || fallback;

// Money stays text from the input to the server, so nothing passes through a float.
const DECIMAL = /^\d+(\.\d{1,2})?$/;
// Commas are refused, not stripped: a mistyped "12,50" must not become 1250.
const figure = z.string().trim();
const optionalFigure = figure.transform(v => v || '0')
  .refine(v => DECIMAL.test(v), 'Enter zero or more, with at most two decimals');

const invoiceShape = {
  leadId: z.string().min(1, 'Choose a client'),
  billingName: z.string().trim().min(1, 'Billing name is required')
    .max(200, 'Billing name must be at most 200 characters')
    .refine(v => !v || usableName(v), "Enter the client's name"),
  invoiceNumber: z.string().trim().max(200, 'Invoice number must be at most 200 characters'),
  invoiceDate: z.string(),
  dueDate: z.string(),
  amount: figure.refine(v => DECIMAL.test(v) && toPaise(v) > 0, 'Enter an amount above zero, with at most two decimals'),
  taxPercentage: figure.transform(v => v || '0')
    .refine(v => DECIMAL.test(v) && toPaise(v) <= 10000, 'Enter a tax rate from 0 to 100, with at most two decimals'),
  discount: optionalFigure,
  otherCharges: optionalFigure,
  paymentTerms: z.string().max(200, 'Payment terms must be at most 200 characters'),
  internalNotes: z.string().max(5000, 'Internal notes must be at most 5000 characters'),
  status: z.enum(['DRAFT', 'SENT']),
};

const withCrossChecks = (shape: typeof invoiceShape) => z.object(shape)
  .refine(f => toPaise(f.discount) <= toPaise(f.amount), { path: ['discount'], message: 'Discount cannot be more than the amount' })
  .refine(f => !f.dueDate || !f.invoiceDate || f.dueDate >= f.invoiceDate, { path: ['dueDate'], message: 'Due date cannot be before invoice date' });

const createSchema = withCrossChecks(invoiceShape);
// An emptied date or number would be silently kept by the server. Old drafts may have no number.
const draftShape = { ...invoiceShape, invoiceDate: invoiceShape.invoiceDate.min(1, 'Invoice date is required') };
const unnumberedSchema = withCrossChecks(draftShape);
const editSchema = withCrossChecks({
  ...draftShape,
  invoiceNumber: invoiceShape.invoiceNumber.min(1, 'Invoice number is required'),
});

type InvoiceForm = z.infer<typeof createSchema>;

const INPUT = 'w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm';
const LABEL = 'block text-xs font-medium text-[var(--text-secondary)] mb-1.5';

const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? <p id={id} role="alert" className="text-xs text-[var(--color-danger)] mt-1 font-medium">{message}</p> : null;

/** Create, or edit a draft. Mounted per opening, so each opening gets its own request key. */
function InvoiceFormModal({ invoice, onClose }: { invoice?: Invoice; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const unanswered = useRef(false);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [applyTerm] = useState(() => debounce(setTerm, 300));
  const [client, setClient] = useState<Lead>();
  // The amount the last picked client filled in, so it does not follow to another client.
  const [filled, setFilled] = useState('');

  // The leads API matches the whole text against each field, so "Asha Rao" finds nothing:
  // ask for the longest word and match the rest here. A phone number goes whole.
  const trimmed = term.trim().toLowerCase();
  const words = /^[\d\s+()-]+$/.test(trimmed) ? [trimmed] : trimmed.split(/\s+/).filter(Boolean);
  const query = words.reduce((longest, w) => w.length > longest.length ? w : longest, '');
  const clients = useQuery({
    queryKey: ['invoice-clients', query],
    queryFn: () => api.get('/api/v1/leads', { params: { search: query || undefined, pageSize: 50 } })
      .then(r => r.data.data as Lead[]),
    enabled: !invoice,
  });
  const found = clients.data ?? [];
  // One word is left to the server, which also matches contacts and reformatted phone numbers.
  const results = words.length < 2 ? found : found.filter(l => {
    const text = [l.firstName, l.lastName, l.company, l.email, l.phone].join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  });
  // Keep the chosen client selectable when a later search no longer returns it.
  const options = client && !results.some(l => l.id === client.id) ? [client, ...results] : results;

  const { register, handleSubmit, setValue, getValues, control, formState: { errors, isSubmitted } } = useForm<InvoiceForm>({
    resolver: zodResolver(!invoice ? createSchema : invoice.invoiceNumber ? editSchema : unnumberedSchema),
    defaultValues: {
      // A draft keeps its client; the value only satisfies the schema and is never sent.
      leadId: invoice ? invoice.opportunityId || invoice.id : '',
      billingName: invoice?.billingName ?? '',
      invoiceNumber: invoice?.invoiceNumber ?? '',
      invoiceDate: invoice?.invoiceDate?.slice(0, 10) ?? '',
      dueDate: invoice?.dueDate?.slice(0, 10) ?? '',
      amount: String(invoice?.amount ?? ''),
      taxPercentage: String(invoice?.taxPercentage ?? '0'),
      discount: String(invoice?.discount ?? '0'),
      otherCharges: String(invoice?.otherCharges ?? '0'),
      paymentTerms: invoice?.paymentTerms ?? '',
      internalNotes: invoice?.internalNotes ?? '',
      status: 'DRAFT',
    },
  });
  const a11y = (name: keyof InvoiceForm) => ({
    id: `inv-${name}`,
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `inv-${name}-error` : undefined,
  });
  const error = (name: keyof InvoiceForm) => <FieldError id={`inv-${name}-error`} message={errors[name]?.message} />;

  const [amount = '', discount = '', taxPercentage = '', otherCharges = ''] =
    useWatch({ control, name: ['amount', 'discount', 'taxPercentage', 'otherCharges'] });
  const preview = invoiceTotals({ amount, discount, taxPercentage, otherCharges });

  const pickClient = (id: string) => {
    const lead = options.find(l => l.id === id);
    setClient(lead);
    const revalidate = { shouldValidate: isSubmitted };
    setValue('billingName', usableName(lead?.company), revalidate);
    const expected = Number(lead?.expectedValue) > 0 ? String(lead!.expectedValue) : '';
    if (expected || (filled && getValues('amount') === filled)) {
      setValue('amount', expected, revalidate);
    }
    setFilled(expected);
  };

  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['invoices'] }); };

  const save = useMutation({
    mutationFn: ({ leadId, dueDate, invoiceNumber, invoiceDate, ...fields }: InvoiceForm): Promise<{ data: { data?: Partial<Invoice> } }> => {
      const body = {
        ...fields,
        dueDate: dueDate || null,
        invoiceNumber: invoiceNumber || undefined,
        invoiceDate: invoiceDate || undefined,
      };
      return invoice
        ? api.patch(`/api/v1/invoices/${invoice.id}`, { ...body, updatedAt: invoice.updatedAt })
        : api.post('/api/v1/invoices', { ...body, leadId, idempotencyKey });
    },
    onSuccess: (res) => {
      toast.success(invoice ? 'Invoice saved' : 'Invoice created');
      // Show the saved row at once: "Mark as sent" may be pressed before the list has reloaded.
      if (invoice) {
        queryClient.setQueriesData<Invoice[]>({ queryKey: ['invoices'] }, list =>
          list?.map(row => row.id === invoice.id ? { ...row, ...res.data?.data } : row));
      }
      onClose();
    },
    // Without an answer the save may have happened. A new invoice can be sent again (same key);
    // an edit cannot, because an invoice that went out as Sent no longer takes one.
    onError: (err: any) => {
      if (!err?.response) unanswered.current = true;
      toast.error(err?.response
        ? serverMessage(err, 'The invoice could not be saved. Try again.')
        : invoice ? 'We could not confirm the save. Check the invoice list before trying again.'
          : 'We could not confirm the save. Press Save Invoice again; it will not be saved twice.');
    },
    onSettled: refresh,
  });

  // The server may have saved it since the last refresh.
  const close = () => {
    if (unanswered.current) refresh();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div role="dialog" aria-modal="true" aria-labelledby="inv-form-title" className="bg-[var(--surface-overlay)] w-full max-w-2xl rounded-2xl shadow-2xl border border-[var(--border-light)] overflow-hidden my-8">
        <div className="px-6 py-5 border-b border-[var(--border-light)] flex justify-between items-center bg-[var(--surface-overlay)] sticky top-0 z-10">
          <h2 id="inv-form-title" className="text-lg font-semibold text-[var(--text-primary)]">{invoice ? 'Edit Draft Invoice' : 'Create New Invoice'}</h2>
          <button type="button" aria-label="Close" onClick={close} disabled={save.isPending} className="disabled:opacity-50 p-2 -mr-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)] rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit(data => save.mutate(data))}>
          <div className="p-6 space-y-8 max-h-[70vh] overflow-y-auto">

            {/* 1. Customer */}
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><User size={16} className="text-[var(--text-tertiary)]"/> Customer Details</h3>
              <div className="space-y-4">
                {invoice ? (
                  <div>
                    <span className={LABEL}>Client</span>
                    <p className="text-sm text-[var(--text-primary)]">{personName(invoice.opportunity?.lead) || invoice.billingName}</p>
                  </div>
                ) : (
                  <div>
                    <label htmlFor="inv-leadId" className={LABEL}>Client</label>
                    <input type="search" aria-label="Search clients" placeholder="Search by name, company, email or phone" className={`${INPUT} mb-2`} value={search} onChange={e => { setSearch(e.target.value); applyTerm(e.target.value); }} />
                    <div className="relative">
                      <select {...register('leadId', { onChange: e => pickClient(e.target.value) })} {...a11y('leadId')} className={`${INPUT} appearance-none pr-10`}>
                        <option value="">{clients.isPending ? 'Loading clients...' : 'Select client...'}</option>
                        {options.map(lead => <option key={lead.id} value={lead.id}>{clientLabel(lead)}</option>)}
                      </select>
                      <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                        <ChevronDown size={16} />
                      </div>
                    </div>
                    {clients.isError && (
                      <p role="alert" className="text-xs text-[var(--color-danger)] mt-1 font-medium">
                        {(clients.error as any)?.response?.status === 403
                          ? 'You do not have access to clients, so you cannot create an invoice. Ask your administrator.'
                          : <>We could not load clients. <button type="button" className="underline" onClick={() => { void clients.refetch(); }}>Retry</button></>}
                      </p>
                    )}
                    {clients.isSuccess && results.length === 0 && (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">{words.length ? 'No clients match your search.' : 'No clients yet. Add a lead first.'}</p>
                    )}
                    {error('leadId')}
                  </div>
                )}
                <div>
                  <label htmlFor="inv-billingName" className={LABEL}>Billing Name</label>
                  <input type="text" className={INPUT} {...register('billingName')} {...a11y('billingName')} />
                  {client && !usableName(client.company) && (
                    <p className="text-xs text-[var(--text-secondary)] mt-1">This client has no company name. Enter the name to print on the invoice.</p>
                  )}
                  {error('billingName')}
                </div>
              </div>
            </section>

            <hr className="border-[var(--border-light)]" />

            {/* 2. Invoice Details */}
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><FileText size={16} className="text-[var(--text-tertiary)]"/> Invoice Information</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="inv-invoiceNumber" className={LABEL}>Invoice Number{!invoice && <span className="text-[var(--text-tertiary)] font-normal"> (Auto if empty)</span>}</label>
                  <input type="text" className={INPUT} {...register('invoiceNumber')} {...a11y('invoiceNumber')} placeholder="INV-..." />
                  {error('invoiceNumber')}
                </div>
                <div>
                  <label htmlFor="inv-status" className={LABEL}>Status</label>
                  <div className="relative">
                    <select className={`${INPUT} appearance-none pr-10`} {...register('status')} {...a11y('status')}>
                      <option value="DRAFT">Draft</option>
                      <option value="SENT">Sent</option>
                    </select>
                    <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                      <ChevronDown size={16} />
                    </div>
                  </div>
                </div>
                <div>
                  <label htmlFor="inv-invoiceDate" className={LABEL}>Invoice Date</label>
                  <input type="date" className={INPUT} {...register('invoiceDate')} {...a11y('invoiceDate')} />
                  {error('invoiceDate')}
                </div>
                <div>
                  <label htmlFor="inv-dueDate" className={LABEL}>Due Date</label>
                  <input type="date" className={INPUT} {...register('dueDate')} {...a11y('dueDate')} />
                  {error('dueDate')}
                </div>
              </div>
            </section>

            <hr className="border-[var(--border-light)]" />

            {/* 3. Financials */}
            <section>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><IndianRupee size={16} className="text-[var(--text-tertiary)]"/> Financials</h3>
              <div className="bg-[var(--bg-subtle)] border border-[var(--border-light)] rounded-xl p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {([
                    ['amount', 'Subtotal Amount (₹)'],
                    ['discount', 'Discount (₹)'],
                    ['taxPercentage', 'Tax (%)'],
                    ['otherCharges', 'Other Charges (₹)'],
                  ] as const).map(([name, label]) => (
                    <div key={name}>
                      <label htmlFor={`inv-${name}`} className={LABEL}>{label}</label>
                      <input type="text" inputMode="decimal" className={`${INPUT} text-right`} {...register(name)} {...a11y(name)} />
                      {error(name)}
                    </div>
                  ))}
                </div>

                <div className="pt-4 mt-4 border-t border-[var(--border-light)]">
                  <div className="flex justify-between items-center text-sm text-[var(--text-secondary)] mb-2">
                    <span>Tax Amount:</span>
                    <span className="font-medium">{formatINRFull(preview.taxAmount / 100)}</span>
                  </div>
                  <div className="flex justify-between items-center text-base font-bold text-[var(--text-primary)]">
                    <span>Total Amount:</span>
                    <span>{formatINRFull(preview.totalAmount / 100)}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* 4. Additional Information */}
            <section>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label htmlFor="inv-paymentTerms" className={LABEL}>Payment Terms</label>
                  <input type="text" className={INPUT} {...register('paymentTerms')} {...a11y('paymentTerms')} placeholder="e.g. Net 30" />
                  {error('paymentTerms')}
                </div>
                <div>
                  <label htmlFor="inv-internalNotes" className={LABEL}>Internal Notes</label>
                  <input type="text" className={INPUT} {...register('internalNotes')} {...a11y('internalNotes')} placeholder="Private notes" />
                  {error('internalNotes')}
                </div>
              </div>
            </section>

          </div>

          <div className="px-6 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-light)] flex justify-end gap-3 rounded-b-2xl">
            <button type="button" className="px-4 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed" onClick={close} disabled={save.isPending}>Cancel</button>
            <button type="submit" className="px-5 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-inverse)] bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed" disabled={save.isPending}>
              {save.isPending ? 'Saving...' : 'Save Invoice'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function InvoicesPage() {
  const { user, permissions } = useAuth();
  const tenantId = (user as any)?.tenantId || localStorage.getItem('tenantId') || '';
  const canView = permissions.can('invoice:view');
  const canCreate = permissions.can('invoice:create');
  const canEdit = permissions.can('invoice:edit');
  // null = closed; {} = new invoice
  const [form, setForm] = useState<{ invoice?: Invoice } | null>(null);
  const [confirm, setConfirm] = useState<{ invoice: Invoice; status: 'SENT' | 'CANCELLED' } | null>(null);

  const queryClient = useQueryClient();
  const { data: invoices, isLoading, isError, refetch } = useQuery({
    queryKey: ['invoices', tenantId],
    queryFn: () => api.get('/api/v1/invoices').then(r => r.data.data as Invoice[]),
    enabled: canView,
  });

  const changeStatus = useMutation({
    mutationFn: ({ invoice, status }: { invoice: Invoice; status: 'SENT' | 'CANCELLED' }) =>
      // Sending fixes the amounts, so it must be the version shown in the dialog.
      api.patch(`/api/v1/invoices/${invoice.id}`, status === 'SENT' ? { status, updatedAt: invoice.updatedAt } : { status }),
    onSuccess: (_res, { status }) => {
      toast.success(status === 'SENT' ? 'Invoice marked as sent' : 'Invoice cancelled');
      setConfirm(null);
    },
    onError: (err) => toast.error(serverMessage(err, 'The invoice could not be changed. Try again.')),
    // Also after a refusal: the row on screen may be out of date.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });

  const columns: Column<Invoice>[] = [
    { key: 'invoiceNumber', label: 'Invoice No.', render: (_val, inv) => (
      <>
        <span className="font-medium text-[var(--text-primary)]">{invoiceNo(inv)}</span>
        {inv.billingName && <span className="block text-xs text-[var(--text-tertiary)]">{inv.billingName}</span>}
      </>
    ) },
    { key: 'invoiceDate', label: 'Date', render: (val) => val ? formatDate(String(val), { utc: true }) : '-' },
    { key: 'amount', label: 'Subtotal', align: 'right', render: (val) => <span className="text-[var(--text-tertiary)]">{formatINRFull(Number(val))}</span> },
    { key: 'totalAmount', label: 'Total Amount', align: 'right', render: (val) => <span className="font-semibold text-[var(--text-primary)]">{formatINRFull(Number(val))}</span> },
    { key: 'paidAmount', label: 'Paid', align: 'right', render: (val) => formatINRFull(Number(val)) },
    { key: 'balance', label: 'Balance', align: 'right', render: (val, inv) => inv.status === 'CANCELLED' ? '–' : formatINRFull(Number(val)) },
    { key: 'status', label: 'Status', render: (_val, inv) => (
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${INVOICE_STATUS[inv.status].pill}`}>
        {INVOICE_STATUS[inv.status].label}
      </span>
    ) },
    { key: 'dueDate', label: 'Due Date', render: (val) => val ? formatDate(String(val), { utc: true }) : '-' },
  ];

  const action = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button type="button" className="btn btn-icon" title={label} aria-label={label} onClick={onClick}>{icon}</button>
  );

  if (!canView) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <EmptyState title="Invoices">You do not have access to invoices. Ask your administrator if you need it.</EmptyState>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Invoices</h1>
          <p className="text-sm text-[var(--text-tertiary)]">Manage and track customer invoices</p>
        </div>
        {canCreate && (
          <div style={{ display: 'flex', gap: '12px' }}>
            <button className="flex items-center gap-2 bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--text-inverse)] px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm" onClick={() => setForm({})}>
              <Plus size={16} /> New Invoice
            </button>
          </div>
        )}
      </div>

      {isError ? (
        <LoadError what="your invoices" wholePage onRetry={() => { void refetch(); }} />
      ) : invoices && invoices.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] border-dashed">
          <FileText size={48} className="text-[var(--text-tertiary)] mb-4" />
          <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">No invoices found</h2>
          <p className="text-sm text-[var(--text-tertiary)]">Create a new invoice to get started.</p>
        </div>
      ) : (
        // From md up the actions column stays in view while the rest scrolls; its cells need
        // the row's own opaque background (the header cell already has one).
        <div className="bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] shadow-sm overflow-hidden [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap md:[&_th:last-child]:sticky md:[&_th:last-child]:right-0 md:[&_td:last-child]:sticky md:[&_td:last-child]:right-0 md:[&_td:last-child]:bg-[var(--bg-app)] md:[&_tr:hover_td:last-child]:bg-[var(--bg-subtle)]">
          <DataTable
            data={invoices ?? []}
            columns={columns}
            isLoading={isLoading}
            rowKey="id"
            rowActions={(invoice) => (
              <div className="flex items-center gap-1">
                {canEdit && invoice.status === 'DRAFT' && (
                  <>
                    {action('Edit draft', <Pencil size={15} />, () => setForm({ invoice }))}
                    {action('Mark as sent', <Send size={15} />, () => setConfirm({ invoice, status: 'SENT' }))}
                  </>
                )}
                {canEdit && (invoice.status === 'DRAFT'
                  || (invoice.status !== 'CANCELLED' && Number(invoice.paidAmount) === 0))
                  && action('Cancel invoice', <Ban size={15} />, () => setConfirm({ invoice, status: 'CANCELLED' }))}
                <Suspense fallback={
                  <span className="inline-flex items-center justify-center w-9 h-9">
                    <span className="w-4 h-4 border-2 border-[var(--border-medium)] border-t-[var(--text-primary)] rounded-full animate-spin" />
                  </span>
                }>
                  <InvoiceDownloadLink invoice={invoice} />
                </Suspense>
              </div>
            )}
          />
        </div>
      )}

      {form && <InvoiceFormModal invoice={form.invoice} onClose={() => setForm(null)} />}

      <Modal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        size="sm"
        title={confirm?.status === 'CANCELLED' ? 'Cancel this invoice?' : 'Mark this invoice as sent?'}
        footer={confirm && (
          <div className="flex justify-end gap-3">
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(null)}>
              {confirm.status === 'CANCELLED' ? 'Keep invoice' : 'Not yet'}
            </button>
            <button type="button" className="btn btn-primary" disabled={changeStatus.isPending} onClick={() => changeStatus.mutate(confirm)}>
              {confirm.status === 'CANCELLED' ? 'Cancel invoice' : 'Mark as sent'}
            </button>
          </div>
        )}
      >
        {confirm && (
          <p className="text-sm text-[var(--text-secondary)]">
            {invoiceNo(confirm.invoice)} for {formatINRFull(confirm.status === 'SENT'
              // the server recalculates a draft when it is sent
              ? invoiceTotals(confirm.invoice).totalAmount / 100
              : Number(confirm.invoice.totalAmount))}.{' '}
            {confirm.status === 'CANCELLED'
              ? 'Cancelling cannot be undone.'
              : 'The amounts are fixed after sending. This only changes the status; no email is sent.'}
          </p>
        )}
      </Modal>
    </div>
  );
}
