import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { FileView, longerLine, PortalFrame, PortalLead, type PortalFile, type PortalFirm } from './FileView';

afterEach(cleanup);
const firm: PortalFirm = { name: 'V4UB Solutions', color: '#1F4E5F', logoUrl: null, language: 'en', welcome: null, contact: { email: 'office@v4ub.test', phone: '+919825010001', address: '12 MG Road, Pune' } };
const file: PortalFile = {
  caseNumber: 'V4UB-7K3M-92QD', state: 'IN_REVIEW', done: 1, needed: 0, late: false, expected: '2027-01-12',
  history: [{ at: '2026-12-12T06:00:00Z', step: 'RECEIVED' }, { at: '2026-12-15T20:30:00Z', step: 'IN_REVIEW' }],
  documents: [], updates: [],
};
const show = (more: Partial<PortalFile> = {}, lang: 'en' | 'hi' = 'en') => render(<PortalFrame firm={firm} lang={lang}><FileView firm={firm} lang={lang} file={{ ...file, ...more }} /></PortalFrame>);
const title = () => screen.getByRole('heading', { level: 2 }).textContent;
const text = () => document.body.textContent!.replaceAll('\u00A0', ' ');
/** Everything but the corner with the drawn mark of HPX Eigen. */
const page = () => screen.getByRole('main');

describe('the names on the page', () => {
  it('HPX Eigen stands in its corner, the firm is the headline, the sentence comes under it', () => {
    show();
    const corner = screen.getByRole('banner');
    expect(corner.textContent!.replaceAll('\u00A0', ' ')).toBe('HPX EIGEN CRM');
    expect(within(corner).getByRole('img').getAttribute('src')).toBe('/brand/hpx-mark.png');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('V4UB Solutions');
    expect(page().textContent).not.toMatch(/hpx|eigen/i);
  });

  it('without a firm the sentence is the headline, and no firm is guessed', () => {
    render(<PortalFrame firm={null} lang="en"><PortalLead firm={null} title="Where is your file?" /></PortalFrame>);
    expect(screen.getAllByRole('heading').map((h) => [h.tagName, h.textContent])).toEqual([['H1', 'Where is your file?']]);
    expect(screen.queryByRole('contentinfo')).toBeNull();
  });

  it.each([['aa aa aa', 4 * 0.57 + 0.25], ['Saral', 0.7 + 2 * 0.57 + 0.36 + 0.25], ['क्षमा', 3 * 0.7]])('the headline is measured by the longer of its two lines: %s', (name, ems) => {
    expect(longerLine(name)).toBeCloseTo(ems, 5);
  });
});

describe('the sentence that leads', () => {
  it('says where the file is, what to do and what comes next', () => {
    show();
    expect(title()).toBe('Your documents are being checked');
    expect(text()).toContain('Nothing is needed from you.');
    expect(text()).toContain('Next: your documents are verified. Expected by 12/01/2027.');
  });

  it.each<[Partial<PortalFile>, string]>([
    [{ state: 'ARRIVED' }, 'Your file arrived on 12/12/2026'],
    [{ state: 'VERIFIED', done: 3 }, 'Your documents are verified'],
    [{ state: 'PROCESSING', done: 3 }, 'Your file is being worked on'],
    [{ state: 'BACK' }, 'Your file has gone back a step and is being checked again'],
    [{ state: 'COMPLETED', done: 5 }, 'Your file is complete'],
    [{ needed: 1 }, '1 document is needed from you'],
    [{ needed: 2, state: 'BACK' }, '2 documents are needed from you'],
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
    expect(container.querySelector('.portal-seal svg')!.getAttribute('aria-hidden')).toBe('true'); // the line under it says it to everybody
    expect(container.querySelector('.portal-seal')!.textContent).toBe('VS1 of 5 stages finished');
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
    expect(within(list).getByRole('link').getAttribute('href')).toBe('mailto:office@v4ub.test?subject=V4UB-7K3M-92QD');
    expect(list.compareDocumentPosition(document.querySelector('.portal-seal')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Documents' })).getAllByRole('listitem').map((r) => r.textContent)).toEqual(['PAN cardAccepted']);
  });

  it('gives the phone number where the firm has no email', () => {
    render(<FileView firm={{ ...firm, contact: { ...firm.contact, email: null } }} lang="en" file={{ ...file, needed: 2, documents: [{ name: 'PAN card', state: 'SEND' }, { name: 'Bank statement', state: 'SEND' }] }} />);
    expect(text()).toContain('Send them to +91 98250 10001');
  });

  it('an unusual email address keeps to itself: nothing in it becomes a second recipient or another subject', () => {
    render(<PortalFrame firm={{ ...firm, contact: { ...firm.contact, email: 'a?bcc=b&c#d%0a@v4ub.test' } }} lang="en"><p /></PortalFrame>);
    const { search, hash, pathname } = new URL(screen.getByRole<HTMLAnchorElement>('link', { name: /@/ }).href);
    expect([decodeURIComponent(pathname), search, hash]).toEqual(['a?bcc=b&c#d%0a@v4ub.test', '', '']);
  });

  it('leaves out what the firm does not show', () => {
    show({ documents: null, updates: null });
    expect(screen.queryByRole('region', { name: 'Documents' })).toBeNull();
    expect(screen.queryByRole('region', { name: /Messages/ })).toBeNull();
  });

  it('shows what staff wrote as text, never as markup', () => {
    show({ updates: [{ at: '2026-12-16T06:00:00Z', text: '<img src=x onerror=alert(1)> Filed today' }] });
    expect(within(page()).queryByRole('img')).toBeNull();
    expect(text()).toContain('<img src=x onerror=alert(1)> Filed today');
  });

  it('ends with ways to reach the firm that a phone can use', () => {
    show();
    const end = screen.getByRole('contentinfo');
    expect(screen.getByRole('link', { name: '+91 98250 10001' }).getAttribute('href')).toBe('tel:+919825010001');
    expect(screen.getByRole('link', { name: 'office@v4ub.test' }).getAttribute('href')).toBe('mailto:office@v4ub.test');
    expect(end.textContent).toContain('12 MG Road, Pune');
    expect(end.innerHTML).not.toMatch(/hpx|eigen/i);
  });
});

describe('in Hindi', () => {
  it('speaks Hindi throughout and says so to screen readers', () => {
    const { container } = show({ needed: 2, late: true, documents: [{ name: 'Bank statement', state: 'SEND' }], updates: [{ at: '2026-12-16T06:00:00Z', text: 'ok' }] }, 'hi');
    expect(container.querySelector('.portal')!.getAttribute('lang')).toBe('hi');
    expect(title()).toBe('आपसे 2 दस्तावेज़ चाहिए');
    const own = text().replaceAll(/HPX EIGEN CRM|V4UB Solutions|V4UB-7K3M-92QD|Bank statement|office@v4ub\.test|12 MG Road, Pune|VS|ok/g, '');
    expect(own.match(/[A-Za-z]{2,}/g) ?? []).toEqual([]);
  });
});
