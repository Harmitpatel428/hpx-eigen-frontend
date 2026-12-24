import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { FileView, PortalFrame, type PortalFile, type PortalFirm } from './FileView';

afterEach(cleanup);
const firm: PortalFirm = { name: 'V4UB Solutions', color: '#1F4E5F', logoUrl: null, language: 'en', welcome: null, contact: { email: 'office@v4ub.test', phone: '+919825010001', address: '12 MG Road, Pune' } };
const file: PortalFile = {
  caseNumber: 'V4UB-7K3M-92QD', state: 'IN_REVIEW', done: 1, needed: 0, late: false, expected: '2027-01-12',
  history: [{ at: '2026-12-12T06:00:00Z', step: 'RECEIVED' }, { at: '2026-12-15T20:30:00Z', step: 'IN_REVIEW' }],
  documents: [], updates: [],
};
const show = (more: Partial<PortalFile> = {}, lang: 'en' | 'hi' = 'en') => render(<PortalFrame firm={firm} lang={lang}><FileView firm={firm} lang={lang} file={{ ...file, ...more }} /></PortalFrame>);
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const text = () => document.body.textContent!;

describe('the sentence that leads', () => {
  it('says where the file is, what to do and what comes next', () => {
    show();
    expect(title()).toBe('V4UB Solutions is checking your documents');
    expect(text()).toContain('Nothing is needed from you.');
    expect(text()).toContain('Next: your documents are verified. Expected by 12/01/2027.');
  });

  it.each<[Partial<PortalFile>, string]>([
    [{ state: 'ARRIVED' }, 'Your file arrived on 12/12/2026'],
    [{ state: 'VERIFIED', done: 3 }, 'Your documents are verified'],
    [{ state: 'PROCESSING', done: 3 }, 'V4UB Solutions is working on your file'],
    [{ state: 'BACK' }, 'Your file has gone back a step and is being checked again'],
    [{ state: 'COMPLETED', done: 5 }, 'Your file is complete'],
    [{ needed: 1 }, 'V4UB Solutions needs 1 document from you'],
    [{ needed: 2, state: 'BACK' }, 'V4UB Solutions needs 2 documents from you'],
  ])('%j', (more, expected) => { show(more); expect(title()).toBe(expected); });

  it('never says "nothing is needed" when the firm keeps something open that it did not show', () => {
    show({ needed: null });
    expect(text()).not.toContain('Nothing is needed');
    expect(text()).toContain('V4UB Solutions will tell you if it needs anything.');
  });

  it('admits a delay instead of repeating a date that has passed', () => {
    show({ late: true, expected: '2026-12-12' });
    expect(text()).toContain('This is taking longer than planned. It was expected by 12/12/2026.');
    expect(text()).not.toContain('Expected by 12/12/2026');
  });

  it('a finished file has its finish date and nothing left to wait for', () => {
    show({ state: 'COMPLETED', done: 5, history: [...file.history, { at: '2026-12-20T06:00:00Z', step: 'COMPLETED' }] });
    expect(text()).toContain('Finished on 20/12/2026.');
    expect(text()).not.toMatch(/Next:|Expected/);
  });
});

describe('below the sentence', () => {
  it('the seal has one engraved ring per finished stage, one being cut, the rest open', () => {
    const { container } = show();
    const rings = [...container.querySelectorAll('[data-ring]')].map((r) => r.getAttribute('data-ring'));
    expect(rings).toEqual(['engraved', 'now', 'open', 'open', 'open']);
    expect(screen.getByRole('img', { name: '1 of 5 stages finished' })).toBeTruthy();
  });

  it('a verified file waits for its next stage: no ring is being cut', () => {
    const { container } = show({ state: 'VERIFIED', done: 3 });
    expect(container.querySelectorAll('[data-ring="now"]')).toHaveLength(0);
  });

  it('the history has real dates, in Indian time', () => {
    show();
    const rows = within(screen.getByRole('region', { name: 'History' })).getAllByRole('listitem').map((r) => r.textContent);
    expect(rows).toEqual(['12/12/2026Application received', '16/12/2026Documents under review']); // 20:30 UTC is the next day in India
  });

  it('what the client must send stands before everything else, with where to send it', () => {
    show({ needed: 1, documents: [{ name: 'PAN card', state: 'ACCEPTED' }, { name: 'Bank statement', state: 'SEND_AGAIN' }] });
    const list = screen.getByRole('region', { name: 'What to send' });
    expect(within(list).getAllByRole('listitem').map((r) => r.textContent)).toEqual(['Bank statementSend this again']);
    expect(list.textContent).toContain('Send it to office@v4ub.test');
    expect(list.compareDocumentPosition(screen.getByRole('img')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Documents' })).getAllByRole('listitem').map((r) => r.textContent)).toEqual(['PAN cardAccepted']);
  });

  it('gives the phone number where the firm has no email', () => {
    render(<FileView firm={{ ...firm, contact: { ...firm.contact, email: null } }} lang="en" file={{ ...file, needed: 2, documents: [{ name: 'PAN card', state: 'SEND' }, { name: 'Bank statement', state: 'SEND' }] }} />);
    expect(text()).toContain('Send them to +91 98250 10001');
  });

  it('leaves out what the firm does not show', () => {
    show({ documents: null, updates: null });
    expect(screen.queryByRole('region', { name: 'Documents' })).toBeNull();
    expect(screen.queryByRole('region', { name: /Messages/ })).toBeNull();
  });

  it('shows what staff wrote as text, never as markup', () => {
    show({ updates: [{ at: '2026-12-16T06:00:00Z', text: '<img src=x onerror=alert(1)> Filed today' }] });
    expect(document.querySelector('.file img')).toBeNull();
    expect(text()).toContain('<img src=x onerror=alert(1)> Filed today');
  });

  it('ends with ways to reach the firm that a phone can use, and with no other brand', () => {
    show();
    expect(screen.getByRole('link', { name: '+91 98250 10001' }).getAttribute('href')).toBe('tel:+919825010001');
    expect(screen.getByRole('link', { name: 'office@v4ub.test' }).getAttribute('href')).toBe('mailto:office@v4ub.test');
    expect(text()).toContain('12 MG Road, Pune');
    expect(document.body.innerHTML).not.toMatch(/hpx|eigen/i);
  });
});

describe('in Hindi', () => {
  it('speaks Hindi throughout and says so to screen readers', () => {
    const { container } = show({ needed: 2, late: true, documents: [{ name: 'Bank statement', state: 'SEND' }], updates: [{ at: '2026-12-16T06:00:00Z', text: 'ok' }] }, 'hi');
    expect(container.querySelector('.portal')!.getAttribute('lang')).toBe('hi');
    expect(title()).toBe('V4UB Solutions को आपसे 2 दस्तावेज़ चाहिए');
    const own = text().replaceAll(/V4UB Solutions|V4UB-7K3M-92QD|Bank statement|office@v4ub\.test|12 MG Road, Pune|VS|ok/g, '');
    expect(own.match(/[A-Za-z]{2,}/g) ?? []).toEqual([]);
  });
});
