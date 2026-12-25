import React from 'react';
import { Document, Page, View, Text, StyleSheet, Font, Image, Svg, Path, pdf } from '@react-pdf/renderer';
import { formatINRFull, formatDateDMY } from '../../utils/crm';
import { toPaise } from '../../utils/invoiceTotals';
import { INVOICE_STATUS, usableName } from '../../utils/invoiceLabels';
import { Invoice } from '../../types';
import { firmColors } from '../../brand/color';
import { initials, markRing, strandPath } from '../../brand/engraving';
import { Words } from './Words';
// Inter, the app's font (SIL Open Font License 1.1). The built-in Helvetica has no
// rupee glyph and printed "¹" instead, so ₹72,500 read as 172,500.
import inter400 from './fonts/inter-400.woff';
import inter600 from './fonts/inter-600.woff';

Font.register({
  family: 'Inter',
  fonts: [{ src: inter400, fontWeight: 400 }, { src: inter600, fontWeight: 600 }],
});
// Names are not split ("Docu-mentation"), unless one word is too long for a line.
Font.registerHyphenationCallback((word) => word.match(/.{1,28}/gu) ?? [word]);

interface InvoicePdfProps {
  invoice: Invoice;
  /** The firm as it is called today. */
  firm: { name: string; color: string | null };
  logo?: Blob | null;
}

const styles = StyleSheet.create({
  page: {
    padding: 48,
    fontSize: 11,
    fontFamily: 'Inter',
    color: '#475569',
    backgroundColor: '#ffffff',
  },
  header: {
    marginBottom: 36,
    paddingBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  brandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 24,
  },
  brandBlock: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 24,
  },
  mark: {
    width: 40,
    height: 40,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rings: { position: 'absolute', top: 0, left: 0, width: 40, height: 40 },
  logo: {
    height: 40,
    maxWidth: 130,
    objectFit: 'contain',
    marginRight: 12,
  },
  invoiceTitleBlock: {
    alignItems: 'flex-end',
  },
  invoiceTitle: {
    fontSize: 28,
    fontWeight: 600,
    color: '#0f172a',
    letterSpacing: -0.5,
  },
  metaGrid: {
    flexDirection: 'row',
  },
  metaCell: {
    flex: 1,
    paddingRight: 16,
  },
  metaLabel: {
    fontSize: 8,
    color: '#94a3b8',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    fontWeight: 600,
  },
  metaValue: {
    fontSize: 11,
    color: '#0f172a',
    fontWeight: 600,
  },
  badgeWrap: {
    flexDirection: 'row',
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: 600,
    color: '#ffffff',
  },
  billToSection: {
    marginBottom: 32,
  },
  sectionLabel: {
    fontSize: 8,
    fontWeight: 600,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  table: {
    marginBottom: 28,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: '#f8fafc',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  tableHeaderText: {
    fontSize: 9,
    fontWeight: 600,
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tableRowLast: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  col1: { flex: 4 },
  col2: { flex: 1, textAlign: 'right' },
  col3: { flex: 2, textAlign: 'right' },
  col4: { flex: 2, textAlign: 'right' },
  cellText: {
    fontSize: 11,
    color: '#0f172a',
  },
  cellSubText: {
    fontSize: 9,
    color: '#94a3b8',
    marginTop: 2,
  },
  totalsWrapper: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 36,
  },
  totalsBlock: {
    width: 220,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  totalLabel: {
    fontSize: 11,
    color: '#475569',
  },
  totalValue: {
    fontSize: 11,
    color: '#0f172a',
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    marginVertical: 10,
  },
  grandTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  grandTotalLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: '#0f172a',
  },
  grandTotalValue: {
    fontSize: 13,
    fontWeight: 600,
    color: '#0f172a',
  },
  footer: {
    marginTop: 40,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLeft: {
    fontSize: 9,
    color: '#94a3b8',
  },
});

/** The firm's small mark, as FirmMark draws it on screen, in the shapes a PDF knows. */
function Mark({ name, color }: { name: string; color: string | null }) {
  const ring = markRing(name);
  const { lineLight, textLight } = firmColors(color);
  return (
    <View style={styles.mark}>
      <Svg viewBox="-100 -100 200 200" style={styles.rings}>
        {Array.from({ length: ring.copies }, (_, i) => (
          <Path key={i} d={strandPath(ring)} fill="none" stroke={lineLight} strokeWidth={4} transform={`rotate(${(360 / (ring.n * ring.copies)) * i})`} />
        ))}
      </Svg>
      <Words look={{ fontSize: 13.6, fontWeight: 600, color: textLight }} width={26}>{initials(name)}</Words>
    </View>
  );
}

function getStatusBadgeColor(status: string): string {
  switch (status) {
    case 'PAID':           return '#16a34a';
    case 'SENT':           return '#0f172a';
    case 'PARTIALLY_PAID': return '#2563eb';
    case 'OVERDUE':        return '#dc2626';
    case 'CANCELLED':      return '#94a3b8';
    default:               return '#64748b'; // DRAFT
  }
}

function formatLocalDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  return formatDateDMY(isoDate, { utc: true }) || '-';
}

export const invoicePdf = (props: InvoicePdfProps) => pdf(<InvoicePdfDocument {...props} />).toBlob();

export function InvoicePdfDocument({ invoice, firm, logo }: InvoicePdfProps) {
  // Sent under an earlier name: it keeps that name, and that name's mark instead of today's logo.
  const issuer = invoice.issuerName ?? firm.name;
  const number = invoice.invoiceNumber || `INV-${invoice.id.slice(0, 8).toUpperCase()}`;
  const statusColor = getStatusBadgeColor(invoice.status);

  const who = invoice.opportunity?.lead ?? invoice.opportunity?.contact;
  const person = [who?.firstName, who?.lastName].map(usableName).filter(Boolean).join(' ');
  const billTo = usableName(invoice.billingName) || person;
  const secondLine = person.toLowerCase() === billTo.toLowerCase() ? '' : person;
  const opportunityTitle = invoice.opportunity?.title || 'Professional Services';

  const amount   = Number(invoice.amount);
  const discount = Number(invoice.discount) || 0;
  const subtotal = (toPaise(invoice.amount) - toPaise(invoice.discount)) / 100;
  const cancelled = invoice.status === 'CANCELLED';
  const due = !cancelled && invoice.dueDate ? formatLocalDate(invoice.dueDate) : '';

  return (
    <Document title={`Invoice ${number}`} author={issuer} creator={issuer} producer={issuer} language="en">
      <Page size="A4" style={styles.page}>

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.brandBlock}>
              {logo && issuer === firm.name ? <Image src={logo} style={styles.logo} /> : <Mark name={issuer} color={firm.color} />}
              <View style={{ flex: 1 }}><Words look={{ fontSize: 16, fontWeight: 600, color: '#0f172a' }} width={logo ? 210 : 290}>{issuer}</Words></View>
            </View>
            <View style={styles.invoiceTitleBlock}>
              <Text style={styles.invoiceTitle}>INVOICE</Text>
            </View>
          </View>

          <View style={styles.metaGrid}>
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Invoice No.</Text>
              <Text style={styles.metaValue}>{number}</Text>
            </View>
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Status</Text>
              <View style={styles.badgeWrap}>
                <View style={[styles.badge, { backgroundColor: statusColor }]}>
                  <Text style={styles.badgeText}>
                    {INVOICE_STATUS[invoice.status].label}
                  </Text>
                </View>
              </View>
            </View>
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Invoice Date</Text>
              <Text style={styles.metaValue}>{formatLocalDate(invoice.invoiceDate)}</Text>
            </View>
            <View style={styles.metaCell}>
              <Text style={styles.metaLabel}>Due Date</Text>
              <Text style={styles.metaValue}>{formatLocalDate(invoice.dueDate)}</Text>
            </View>
          </View>
        </View>

        {/* Bill To */}
        <View style={styles.billToSection}>
          <Text style={styles.sectionLabel}>Bill To</Text>
          <Words look={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }} style={{ marginBottom: 4 }}>{billTo}</Words>
          {secondLine ? <Words look={{ fontSize: 11, color: '#475569' }}>{secondLine}</Words> : null}
        </View>

        {/* Line Items Table */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderText, styles.col1]}>Description</Text>
            <Text style={[styles.tableHeaderText, styles.col2]}>Qty</Text>
            <Text style={[styles.tableHeaderText, styles.col3]}>Unit Price</Text>
            <Text style={[styles.tableHeaderText, styles.col4]}>Amount</Text>
          </View>
          <View style={styles.tableRowLast}>
            <View style={styles.col1}>
              <Words look={{ fontSize: 11, color: '#0f172a' }} width={190}>{opportunityTitle}</Words>
              {discount > 0 && (
                <Text style={styles.cellSubText}>
                  Discount: {formatINRFull(discount)}
                </Text>
              )}
            </View>
            <Text style={[styles.cellText, styles.col2]}>1</Text>
            <Text style={[styles.cellText, styles.col3]}>{formatINRFull(amount)}</Text>
            <Text style={[styles.cellText, styles.col4]}>{formatINRFull(subtotal)}</Text>
          </View>
        </View>

        {/* Totals */}
        <View style={styles.totalsWrapper}>
          <View style={styles.totalsBlock}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Subtotal</Text>
              <Text style={styles.totalValue}>{formatINRFull(subtotal)}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>
                GST ({Number(invoice.taxPercentage) || 0}%)
              </Text>
              <Text style={styles.totalValue}>{formatINRFull(Number(invoice.taxAmount) || 0)}</Text>
            </View>
            {Number(invoice.otherCharges) > 0 && (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Other Charges</Text>
                <Text style={styles.totalValue}>
                  {formatINRFull(Number(invoice.otherCharges))}
                </Text>
              </View>
            )}
            <View style={styles.divider} />
            <View style={styles.grandTotalRow}>
              <Text style={styles.grandTotalLabel}>Total</Text>
              <Text style={styles.grandTotalValue}>{formatINRFull(Number(invoice.totalAmount))}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Paid</Text>
              <Text style={styles.totalValue}>{formatINRFull(Number(invoice.paidAmount))}</Text>
            </View>
            {!cancelled && (
              <View style={styles.grandTotalRow}>
                <Text style={styles.grandTotalLabel}>Balance Due</Text>
                <Text style={styles.grandTotalValue}>{formatINRFull(Number(invoice.balance))}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerLeft}>
            Thank you for your business.{due ? ` Payment due by ${due}.` : ''}
          </Text>
          <View style={{ flex: 1, alignItems: 'flex-end', paddingLeft: 24 }}><Words look={{ fontSize: 9, color: '#94a3b8' }} style={{ textAlign: 'right' }} width={220}>{issuer}</Words></View>
        </View>

      </Page>
    </Document>
  );
}
