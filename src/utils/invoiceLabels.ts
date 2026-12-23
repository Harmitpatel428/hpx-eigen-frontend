import type { InvoiceStatus } from '../types';

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; pill: string }> = {
  DRAFT: { label: 'Draft', pill: 'bg-[var(--bg-muted)] text-[var(--text-secondary)]' },
  SENT: { label: 'Sent', pill: 'bg-[var(--bg-muted)] text-[var(--text-secondary)]' },
  PARTIALLY_PAID: { label: 'Partially paid', pill: 'bg-[var(--color-info-tint)] text-[var(--color-info)]' },
  PAID: { label: 'Paid', pill: 'bg-[var(--color-success-tint)] text-[var(--color-success)]' },
  OVERDUE: { label: 'Overdue', pill: 'bg-[var(--color-danger-tint)] text-[var(--color-danger)]' },
  CANCELLED: { label: 'Cancelled', pill: 'bg-[var(--bg-muted)] text-[var(--text-tertiary)]' },
};

/** A name that can be shown or billed, or ''. Old records hold placeholders. */
export const usableName = (name: string | null | undefined) => {
  const text = name?.trim() ?? '';
  return ['-', 'n/a', 'company not set'].includes(text.toLowerCase()) ? '' : text;
};
