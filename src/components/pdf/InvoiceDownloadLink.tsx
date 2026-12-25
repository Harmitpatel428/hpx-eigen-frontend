import { useState } from 'react';
import { Download } from 'lucide-react';
import type { Invoice } from '../../types';
import { toast } from '../notifications/notify';
import { useAuth } from '../../auth/context/AuthContext';
import { logoSrc } from '../../brand/logo';

// With its library the PDF code is larger than the rest of the software together,
// so it comes when a PDF is about to be asked for, not with the list.
const pdfCode = () => import('./InvoicePdfDocument');
const fetchAhead = () => { void pdfCode().catch(() => undefined); };

export default function InvoiceDownloadLink({ invoice }: { invoice: Invoice }) {
  const [busy, setBusy] = useState(false);
  const firm = useAuth().user?.firm;

  const download = async () => {
    if (!firm) return;
    setBusy(true);
    try {
      // Without its logo the invoice shows the firm's drawn mark: better than no invoice.
      const logo = firm.logoUrl && await fetch(logoSrc(firm.logoUrl)).then((r) => (r.ok ? r.blob() : null), () => null);
      const { invoicePdf } = await pdfCode();
      const url = URL.createObjectURL(await invoicePdf({ invoice, firm, logo: logo || null }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `Invoice-${invoice.invoiceNumber || invoice.id.slice(0, 8)}.pdf`;
      link.click();
      // Some browsers read the blob after click() returns.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error('The PDF could not be made. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className="btn btn-icon" disabled={busy} onClick={() => { void download(); }} onPointerEnter={fetchAhead} onFocus={fetchAhead}
      title={busy ? 'Preparing PDF...' : 'Download PDF'} aria-label="Download PDF" aria-busy={busy}>
      {busy
        ? <span className="w-4 h-4 border-2 border-[var(--border-medium)] border-t-[var(--text-primary)] rounded-full animate-spin" />
        : <Download size={15} />}
    </button>
  );
}
