import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../services/api';
import { useAuth } from '../auth/public';
import { DataTable, Column } from '../components/DataTable';
import { Payment } from '../types';
import { formatINR, formatDate } from '../utils/crm';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '../components/notifications/notify';
import { Plus, X, ChevronDown, CreditCard, FileText, IndianRupee } from 'lucide-react';

const paymentSchema = z.object({
  invoiceId: z.string().min(1, 'Invoice required'),
  amount: z.number().min(0.01, 'Amount must be greater than zero'),
  method: z.enum(['CREDIT_CARD', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'NEFT', 'RTGS', 'IMPS', 'OTHER']).optional(),
  referenceNumber: z.string().optional(),
  bankName: z.string().optional(),
  chequeNumber: z.string().optional(),
  status: z.enum(['PENDING', 'RECEIVED', 'FAILED', 'REFUNDED', 'CANCELLED']).optional(),
  receivedBy: z.string().optional(),
  notes: z.string().optional(),
  paidAt: z.string().optional(),
});

type PaymentForm = z.infer<typeof paymentSchema>;

export function PaymentsPage() {
  const { user } = useAuth();
  const tenantId = (user as any)?.tenantId || localStorage.getItem('tenantId') || '';
  const [isModalOpen, setIsModalOpen] = useState(false);

  const queryClient = useQueryClient();
  const { data: paymentsData, isLoading } = useQuery({
    queryKey: ['payments', tenantId],
    queryFn: () => api.get('/api/v1/payments').then(r => r.data),
  });
  const { data: invoicesData } = useQuery({
    queryKey: ['invoices', tenantId, 'SENT'],
    queryFn: () => api.get('/api/v1/invoices?status=SENT').then(r => r.data),
  });
  const createMut = useMutation({
    mutationFn: ({ tenantId: _tid, ...payment }: any) => api.post('/api/v1/payments', payment).then(r => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payments'] });
      queryClient.invalidateQueries({ queryKey: ['invoices'] });
    },
  });

  const formMethods = useForm<PaymentForm>({ 
    resolver: zodResolver(paymentSchema),
    defaultValues: { amount: 0, method: 'BANK_TRANSFER', status: 'RECEIVED' }
  });

  const selectedInvoiceId = useWatch({ control: formMethods.control, name: 'invoiceId' });
  const selectedInvoice = invoicesData?.data?.find((inv: any) => inv.id === selectedInvoiceId);

  // Auto-fill amount if invoice is selected
  useEffect(() => {
    if (selectedInvoice && !formMethods.formState.isDirty) {
      const amountDue = selectedInvoice.totalAmount || selectedInvoice.amount || 0;
      formMethods.setValue('amount', Number(amountDue));
    }
  }, [selectedInvoice, formMethods]);

  const onSubmit = async (data: PaymentForm) => {
    try {
      await createMut.mutateAsync({ tenantId, ...data });
      toast.success('Payment recorded successfully');
      setIsModalOpen(false);
      formMethods.reset();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to record payment');
    }
  };

  const columns: Column<Payment>[] = [
    { key: 'referenceNumber', label: 'Ref No.', render: (val, p) => <span className="font-medium text-[var(--text-primary)]">{val || String(p.id).slice(0, 8)}</span> },
    { key: 'invoiceId', label: 'Invoice', render: (val) => <span className="text-[var(--text-secondary)] font-medium">{(val as string).slice(0, 8)}</span> },
    { key: 'amount', label: 'Amount', align: 'right', render: (val) => <span className="font-semibold text-[var(--text-primary)]">{formatINR(Number(val))}</span> },
    { key: 'method', label: 'Method', render: (val) => String(val).replace(/_/g, ' ') },
    { 
      key: 'status', 
      label: 'Status',
      render: (val) => {
        const status = String(val);
        const isSuccess = status === 'RECEIVED';
        const isWarning = status === 'PENDING';
        
        return (
          <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
            isSuccess ? 'bg-green-100 text-green-700 border border-green-200' :
            isWarning ? 'bg-yellow-100 text-yellow-700 border border-yellow-200' :
            'bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-light)]'
          }`}>
            {status}
          </span>
        );
      }
    },
    { key: 'paidAt', label: 'Date', render: (val) => val ? formatDate(String(val), { utc: true }) : '-' },
  ];

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Payments</h1>
          <p className="text-sm text-[var(--text-tertiary)]">Track and manage incoming transactions</p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button className="flex items-center gap-2 bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-[var(--text-inverse)] px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm" onClick={() => setIsModalOpen(true)}>
            <Plus size={16} /> Record Payment
          </button>
        </div>
      </div>

      {paymentsData?.data && paymentsData.data.length === 0 && !isLoading ? (
        <div className="flex flex-col items-center justify-center py-24 bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] border-dashed">
          <CreditCard size={48} className="text-[var(--text-tertiary)] mb-4" />
          <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">No payments recorded</h2>
          <p className="text-sm text-[var(--text-tertiary)]">Record your first payment to keep track of revenue.</p>
        </div>
      ) : (
        <div className="bg-[var(--surface-overlay)] rounded-xl border border-[var(--border-light)] shadow-sm overflow-hidden">
          <DataTable data={paymentsData?.data || []} columns={columns} isLoading={isLoading} rowKey="id" />
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-[var(--surface-overlay)] w-full max-w-2xl rounded-2xl shadow-2xl border border-[var(--border-light)] overflow-hidden my-8">
            <div className="px-6 py-5 border-b border-[var(--border-light)] flex justify-between items-center bg-[var(--surface-overlay)] sticky top-0 z-10">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">Record New Payment</h2>
              <button type="button" onClick={() => setIsModalOpen(false)} className="p-2 -mr-2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-muted)] rounded-lg transition-colors">
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={formMethods.handleSubmit(onSubmit)}>
              <div className="p-6 space-y-8 max-h-[70vh] overflow-y-auto">
                
                {/* 1. Invoice Selection */}
                <section>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2"><FileText size={16} className="text-[var(--text-tertiary)]"/> Invoice Details</h3>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Select Invoice</label>
                      <div className="relative">
                        <select className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2.5 pl-3.5 pr-10 text-sm text-[var(--text-primary)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)] transition-all shadow-sm" {...formMethods.register('invoiceId')}>
                          <option value="">Select Invoice...</option>
                          {invoicesData?.data?.map((inv: any) => (
                            <option key={inv.id} value={inv.id}>{inv.invoiceNumber || inv.id.slice(0,8)} - {formatINR(Number(inv.totalAmount || inv.amount))}</option>
                          ))}
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                          <ChevronDown size={16} />
                        </div>
                      </div>
                      {formMethods.formState.errors.invoiceId && <p className="text-xs text-red-500 mt-1.5 font-medium">{formMethods.formState.errors.invoiceId.message}</p>}
                    </div>

                    {selectedInvoice && (
                      <div className="bg-[var(--bg-subtle)] border border-[var(--border-light)] rounded-lg p-4 flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <div className="text-sm font-semibold text-[var(--text-primary)]">Invoice {selectedInvoice.invoiceNumber || selectedInvoice.id.slice(0,8)}</div>
                          <div className="text-xs font-medium px-2 py-1 bg-[var(--bg-muted)] text-[var(--text-secondary)] rounded-md">{selectedInvoice.status}</div>
                        </div>
                        <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                          <span className="flex items-center gap-1"><IndianRupee size={12}/> Total: {formatINR(Number(selectedInvoice.totalAmount || selectedInvoice.amount))}</span>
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
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Amount (₹)</label>
                      <input type="number" step="0.01" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('amount', { valueAsNumber: true })} />
                      {formMethods.formState.errors.amount && <p className="text-xs text-red-500 mt-1">{formMethods.formState.errors.amount.message}</p>}
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Date Paid</label>
                      <input type="date" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('paidAt')} />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Payment Method</label>
                      <div className="relative">
                        <select className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 pl-3.5 pr-10 text-sm text-[var(--text-primary)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('method')}>
                          <option value="BANK_TRANSFER">Bank Transfer</option>
                          <option value="CREDIT_CARD">Credit Card</option>
                          <option value="UPI">UPI</option>
                          <option value="NEFT">NEFT</option>
                          <option value="RTGS">RTGS</option>
                          <option value="IMPS">IMPS</option>
                          <option value="CHEQUE">Cheque</option>
                          <option value="CASH">Cash</option>
                          <option value="OTHER">Other</option>
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                          <ChevronDown size={16} />
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Status</label>
                      <div className="relative">
                        <select className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 pl-3.5 pr-10 text-sm text-[var(--text-primary)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('status')}>
                          <option value="PENDING">Pending</option>
                          <option value="RECEIVED">Received</option>
                          <option value="FAILED">Failed</option>
                          <option value="REFUNDED">Refunded</option>
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-[var(--text-tertiary)]">
                          <ChevronDown size={16} />
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <hr className="border-[var(--border-light)]" />

                {/* 3. Transaction Details */}
                <section>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-4 flex items-center gap-2">Transaction Details</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-5">
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Reference / UTR Number</label>
                      <input type="text" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('referenceNumber')} placeholder="e.g. UTR123456" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Bank Name</label>
                      <input type="text" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('bankName')} placeholder="e.g. HDFC Bank" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Cheque Number</label>
                      <input type="text" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('chequeNumber')} placeholder="If applicable" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Received By</label>
                      <input type="text" className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm" {...formMethods.register('receivedBy')} placeholder="Name of recipient" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">Notes</label>
                    <textarea className="w-full bg-[var(--surface-overlay)] border border-[var(--border-medium)] rounded-lg py-2 px-3.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] shadow-sm resize-y" rows={2} {...formMethods.register('notes')} placeholder="Any additional notes..." />
                  </div>
                </section>
              </div>

              <div className="px-6 py-4 bg-[var(--bg-subtle)] border-t border-[var(--border-light)] flex justify-end gap-3 rounded-b-2xl">
                <button type="button" className="px-4 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-primary)] transition-colors" onClick={() => setIsModalOpen(false)}>Cancel</button>
                <button type="submit" className="px-5 py-2.5 rounded-lg text-sm font-semibold text-[var(--text-inverse)] bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed" disabled={createMut.isPending}>
                  {createMut.isPending ? 'Saving...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
