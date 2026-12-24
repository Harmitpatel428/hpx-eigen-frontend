// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { Image } from '@react-pdf/renderer';
import type { Invoice } from '../../types';
import { InvoicePdfDocument } from './InvoicePdfDocument';

const firm = { name: 'V4UB Solutions', color: '#7A1F3D', logoUrl: '/api/v1/portal/logo/abc' };
const logo = new Blob(['a picture']);
const invoice = { id: 'i-1', invoiceNumber: 'INV-000007', status: 'SENT', invoiceDate: '2026-12-01', dueDate: null, billingName: 'Shah Textiles', issuerName: 'V4UB Solutions', amount: '1000', discount: '0', otherCharges: '0', taxPercentage: '18', taxAmount: '180', totalAmount: '1180', paidAmount: '0', balance: '1180' } as Invoice;

/** Everything the document would print, and its pictures. */
function read(node: ReactNode, out = { words: [] as string[], pictures: [] as unknown[], attributes: '' }): typeof out {
  if (Array.isArray(node)) node.forEach((n) => read(n, out));
  else if (typeof node === 'string' || typeof node === 'number') out.words.push(String(node));
  else if (node && typeof node === 'object' && 'props' in node) {
    const { type, props } = node as { type: unknown; props: { children?: ReactNode; src?: unknown } };
    if (type === Image) out.pictures.push(props.src);
    out.attributes += JSON.stringify({ ...props, children: undefined });
    read(typeof type === 'function' ? type(props) : props.children, out);
  }
  return out;
}
const show = (changes: Partial<Invoice>, withLogo: Blob | null = null) => read(InvoicePdfDocument({ invoice: { ...invoice, ...changes }, firm, logo: withLogo }));

afterEach(() => { vi.unstubAllGlobals(); });

/** A browser's canvas in which every letter is 10 wide. Keeps what was written on it. */
function canvas() {
  const written: string[] = [];
  const pen = { measureText: (text: string) => ({ width: text.length * 10 }), fillText: (text: string) => { written.push(text); }, scale() {} };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen, toDataURL: () => `data:image/png;drawn ${written.join('/')}` }) });
  return written;
}

describe('an invoice', () => {
  it('names the firm that sent it at the top and at the foot, and HPX nowhere, not even in the file details', () => {
    const { words, attributes } = show({});
    expect(words.filter((word) => word === 'V4UB Solutions')).toHaveLength(2);
    expect(words.join(' ') + attributes).not.toMatch(/hpx|eigen/i);
  });

  it('shows the logo; without one, the mark drawn from the name', () => {
    expect(show({}, logo)).toMatchObject({ pictures: [logo] });
    expect(show({}, logo).words).not.toContain('VS');
    expect(show({})).toMatchObject({ pictures: [], words: expect.arrayContaining(['VS']) });
  });

  it('that was sent before a rename keeps the old name and its mark, never the new logo', () => {
    const { words, pictures } = show({ issuerName: 'Rao Advisory' }, logo);
    expect(words).toEqual(expect.arrayContaining(['Rao Advisory', 'RA']));
    expect(words).not.toContain('V4UB Solutions');
    expect(pictures).toEqual([]);
  });

  it('that is still a draft shows the present name', () => {
    expect(show({ status: 'DRAFT', issuerName: null }, logo)).toMatchObject({ pictures: [logo], words: expect.arrayContaining(['V4UB Solutions']) });
  });

  it('has names in scripts its font lacks drawn by the browser, instead of printing wrong letters', () => {
    canvas();
    const { words, pictures } = show({ issuerName: 'सरल', billingName: 'શાહ ટેક્સટાઇલ્સ', opportunity: { title: 'GST filing' } } as Partial<Invoice>);
    expect(words.join(' ')).not.toMatch(/[\u0900-\u0AFF]/);
    expect(pictures).toEqual([expect.stringContaining('स'), expect.stringContaining('सरल'), expect.stringContaining('શાહ ટેક્સટાઇલ્સ'), expect.stringContaining('सरल')]);
    expect(words).toContain('GST filing');
  });

  it('prints European names as text, so they can be searched and copied', () => {
    canvas();
    expect(show({ issuerName: 'Østergård & Łódź — Ελλάδα, Привет №1' }).pictures).toEqual([]);
  });

  it('wraps a long drawn name between words', () => {
    const written = canvas();
    show({ billingName: 'क'.repeat(30) + ' ' + 'ख'.repeat(30) });
    expect(written).toEqual(['क'.repeat(30), 'ख'.repeat(30)]);
  });
});
