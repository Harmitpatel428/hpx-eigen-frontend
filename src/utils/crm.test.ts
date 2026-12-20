import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { displayName, mergeLeadOwner, resolveDisplayContact, initialsOf, formatDateDMY, formatDate, formatDateTime, formatRelativeTime } from './crm';
import type { Contact } from '../types';
import type { Lead } from '../types';

describe('displayName', () => {
  it('returns "First Last" when both name fields are set', () => {
    expect(displayName({ firstName: 'Nisha', lastName: 'Patel', email: 'nisha@test.com' })).toBe('Nisha Patel');
  });

  it('returns email when firstName and lastName are null', () => {
    expect(displayName({ firstName: null, lastName: null, email: 'anon@test.com' })).toBe('anon@test.com');
  });

  it('returns email when name fields are undefined', () => {
    expect(displayName({ email: 'anon@test.com' })).toBe('anon@test.com');
  });

  it('returns "Unknown" when all fields are missing or null', () => {
    expect(displayName({})).toBe('Unknown');
    expect(displayName({ firstName: null, lastName: null, email: null })).toBe('Unknown');
  });

  it('uses only firstName when lastName is null', () => {
    expect(displayName({ firstName: 'Anil', lastName: null, email: 'anil@test.com' })).toBe('Anil');
  });

  it('falls through whitespace-only names to email (not a blank label)', () => {
    expect(displayName({ firstName: '  ', lastName: '\t', email: 'ws@test.com' })).toBe('ws@test.com');
  });

  it('falls to "User <id-prefix>" when name and email are empty but an id is present', () => {
    expect(displayName({ firstName: null, lastName: null, email: null, id: 'ea2578d5-1111-2222-3333-444455556666' })).toBe('User ea2578d5');
  });

  it('two distinct name-less, email-less users get distinct labels via id', () => {
    const a = displayName({ email: null, id: 'aaaaaaaa-0000' });
    const b = displayName({ email: null, id: 'bbbbbbbb-0000' });
    expect(a).not.toBe(b);
  });
});

// ── mergeLeadOwner ─────────────────────────────────────────────────────────────

const BASE: Lead = {
  id: 'lead-1',
  firstName: 'Ravi', lastName: 'Kumar',
  email: null, phone: null, company: null,
  source: 'OTHER', status: 'NEW', score: null, stage: null,
  followUpDate: null, expectedValue: null, priority: 'LOW',
  expectedCloseDate: null, country: null, state: null, city: null,
  area: null, postalCode: null, freeformAddress: null,
  ownerId: 'user-old',
  owner: { id: 'user-old', firstName: 'Old', lastName: 'Owner' },
  notes: null, tags: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
};

describe('mergeLeadOwner', () => {
  it('returns updated.owner when a new owner is provided', () => {
    const newOwner = { id: 'user-new', firstName: 'New', lastName: 'Owner' };
    const result = mergeLeadOwner(BASE, { id: 'lead-1', ownerId: 'user-new', owner: newOwner });
    expect(result.owner).toEqual(newOwner);
  });

  it('returns null when owner is explicitly null (unassign)', () => {
    // This is the D2 bug: `updated.owner ?? prev.owner` returns prev.owner for null.
    const result = mergeLeadOwner(BASE, { id: 'lead-1', ownerId: null, owner: null });
    expect(result.owner).toBeNull();
  });

  it('preserves prev.owner when the owner key is absent from updated', () => {
    const result = mergeLeadOwner(BASE, { id: 'lead-1', firstName: 'Rohan' });
    expect(result.owner).toEqual(BASE.owner);
  });

  it('returns prev unchanged when IDs do not match', () => {
    const result = mergeLeadOwner(BASE, { id: 'lead-99', owner: null });
    expect(result).toBe(BASE); // reference equality — no new object created
  });

  it('merges scalar fields correctly alongside owner', () => {
    const result = mergeLeadOwner(BASE, {
      id: 'lead-1',
      firstName: 'Rohan',
      owner: { id: 'user-2', firstName: 'A', lastName: 'B' },
    });
    expect(result.firstName).toBe('Rohan');
    expect(result.lastName).toBe('Kumar'); // unchanged
    expect(result.owner?.id).toBe('user-2');
  });
});

// ── resolveDisplayContact ────────────────────────────────────────────────────

const LEAD = { firstName: 'Basant', lastName: 'Gupta', phone: '9876543210', email: 'basant@test.com' };
const MAIN_CONTACT: Pick<Contact, 'firstName' | 'lastName' | 'phone' | 'email' | 'isMain'> = {
  firstName: 'Rakhesh', lastName: 'Sharma', phone: '1234567890', email: 'rakhesh@test.com', isMain: true,
};

describe('resolveDisplayContact', () => {
  it('[1] contacts empty -> lead name/phone/email, source lead', () => {
    const r = resolveDisplayContact(LEAD, []);
    expect(r).toEqual({ name: 'Basant Gupta', phone: '9876543210', email: 'basant@test.com', company: null, source: 'lead' });
  });

  it('[2] main contact present -> contact name/phone/email, source contact', () => {
    const r = resolveDisplayContact(LEAD, [MAIN_CONTACT]);
    expect(r).toEqual({ name: 'Rakhesh Sharma', phone: '1234567890', email: 'rakhesh@test.com', company: null, source: 'contact' });
  });

  it('[C1] company follows the primary contact, falling back to the lead', () => {
    // primary contact's company wins
    expect(resolveDisplayContact({ ...LEAD, company: 'Lead Co' },
      [{ ...MAIN_CONTACT, company: 'Contact Co' }]).company).toBe('Contact Co');
    // blank/absent contact company -> lead company
    expect(resolveDisplayContact({ ...LEAD, company: 'Lead Co' },
      [{ ...MAIN_CONTACT, company: '  ' }]).company).toBe('Lead Co');
    expect(resolveDisplayContact({ ...LEAD, company: 'Lead Co' }, []).company).toBe('Lead Co');
    // nothing anywhere -> null
    expect(resolveDisplayContact(LEAD, []).company).toBeNull();
  });

  it('[3] main contact with empty email -> email falls back to lead.email', () => {
    const r = resolveDisplayContact(LEAD, [{ ...MAIN_CONTACT, email: null }]);
    expect(r.email).toBe('basant@test.com');
    expect(r.name).toBe('Rakhesh Sharma');
  });

  it('[4] main contact with empty name -> name falls back to lead name', () => {
    const r = resolveDisplayContact(LEAD, [{ ...MAIN_CONTACT, firstName: '', lastName: '' }]);
    expect(r.name).toBe('Basant Gupta');
    expect(r.source).toBe('lead');
    expect(r.phone).toBe('1234567890');
  });

  it('[5] contacts exist but none isMain -> falls back to first contact', () => {
    const nonMain = { ...MAIN_CONTACT, isMain: false };
    const r = resolveDisplayContact(LEAD, [nonMain]);
    expect(r.name).toBe('Rakhesh Sharma');
    expect(r.phone).toBe('1234567890');
    expect(r.source).toBe('contact');
  });

  it('[5b] contacts exist, none isMain, contact name empty -> lead fields', () => {
    const nonMain = { firstName: '', lastName: '', phone: '555', email: null, isMain: false };
    const r = resolveDisplayContact(LEAD, [nonMain]);
    expect(r.name).toBe('Basant Gupta');
    expect(r.phone).toBe('555');
    expect(r.source).toBe('lead');
  });

  it('[6] whitespace/trim: no "undefined", no double spaces', () => {
    const r1 = resolveDisplayContact(
      { firstName: '  Basant  ', lastName: '  ', phone: null, email: null },
      [],
    );
    expect(r1.name).toBe('Basant');
    expect(r1.name).not.toMatch(/undefined/);
    expect(r1.name).not.toMatch(/  /);

    const r2 = resolveDisplayContact(
      { firstName: '', lastName: '', phone: null, email: null },
      [{ firstName: '  ', lastName: '  ', phone: null, email: null, isMain: true }],
    );
    expect(r2.name).toBe('Unknown');
    expect(r2.source).toBe('lead');
  });

  it('[A1] empty names + company -> company, source lead', () => {
    const r = resolveDisplayContact(
      { firstName: '', lastName: '', phone: null, email: null, company: 'Acme Corp' },
      [],
    );
    expect(r.name).toBe('Acme Corp');
    expect(r.source).toBe('lead');
  });

  it('[A2] main contact present + company -> contact name wins', () => {
    const r = resolveDisplayContact(
      { ...LEAD, company: 'Acme Corp' },
      [MAIN_CONTACT],
    );
    expect(r.name).toBe('Rakhesh Sharma');
    expect(r.source).toBe('contact');
  });

  it('[E1] no isMain, unsorted createdAt -> earliest wins', () => {
    const late  = { firstName: 'Late',  lastName: 'One', phone: '111', email: null, isMain: false, createdAt: '2026-06-02T00:00:00Z' };
    const early = { firstName: 'Early', lastName: 'One', phone: '222', email: null, isMain: false, createdAt: '2026-06-01T00:00:00Z' };
    const r = resolveDisplayContact(LEAD, [late, early]);
    expect(r.name).toBe('Early One');
    expect(r.phone).toBe('222');
  });

  it('[E2] no isMain, no createdAt -> contacts[0]', () => {
    const a = { firstName: 'Alpha', lastName: 'A', phone: '111', email: null, isMain: false };
    const b = { firstName: 'Beta',  lastName: 'B', phone: '222', email: null, isMain: false };
    const r = resolveDisplayContact(LEAD, [a, b]);
    expect(r.name).toBe('Alpha A');
  });

  it('[E3] isMain present -> wins regardless of createdAt', () => {
    const early = { firstName: 'Early', lastName: 'One', phone: '111', email: null, isMain: false, createdAt: '2026-01-01T00:00:00Z' };
    const main  = { firstName: 'Main',  lastName: 'One', phone: '333', email: null, isMain: true,  createdAt: '2026-12-01T00:00:00Z' };
    const r = resolveDisplayContact(LEAD, [early, main]);
    expect(r.name).toBe('Main One');
    expect(r.phone).toBe('333');
  });
});

// ── initialsOf ───────────────────────────────────────────────────────────────

describe('initialsOf', () => {
  it('[D1] 2-word name -> first+last initials', () => {
    expect(initialsOf('Rakhesh Sharma')).toBe('RS');
  });

  it('[D2] 1-word name -> first two chars', () => {
    expect(initialsOf('Basant')).toBe('BA');
  });

  it('[D3] Unknown -> U', () => {
    expect(initialsOf('Unknown')).toBe('UN');
  });

  it('[D4] 4-word name -> first+last word initials', () => {
    expect(initialsOf('Sri Ravi Shankar Prasad')).toBe('SP');
  });

  it('empty string -> ?', () => {
    expect(initialsOf('')).toBe('?');
    expect(initialsOf('   ')).toBe('?');
  });
});

describe('formatDateDMY', () => {
  it.each([
    ['2026-12-20', '20/12/2026'],
    ['2026-03-05', '05/03/2026'],
    ['2026-12-31', '31/12/2026'],
    ['2026-02-01', '01/02/2026'],
    ['', ''],
    [null, ''],
    [undefined, ''],
    ['garbage', ''],
  ])('%s -> %s', (input, out) => {
    expect(formatDateDMY(input)).toBe(out);
  });

  it('formats a leap day Date', () => {
    expect(formatDateDMY(new Date(2028, 1, 29))).toBe('29/02/2028');
  });

  it('utc flag is timezone-independent for UTC-midnight timestamps', () => {
    expect(formatDateDMY('2026-12-20T00:00:00.000Z', { utc: true })).toBe('20/12/2026');
  });
});

describe('formatDate / formatDateTime', () => {
  it('formatDate renders DD/MM/YYYY and honours utc', () => {
    expect(formatDate('2026-12-20')).toBe('20/12/2026');
    expect(formatDate('2026-03-05T00:00:00.000Z', { utc: true })).toBe('05/03/2026');
    expect(formatDate('garbage')).toBe('');
  });
  it('formatDateTime renders DD/MM/YYYY, HH:MM deterministically', () => {
    expect(formatDateTime(new Date(2026, 11, 20, 15, 30).toISOString())).toMatch(/^20\/12\/2026, 0?3:30\s?pm$/i);
    expect(formatDateTime('garbage')).toBe('');
  });
  it('formatRelativeTime falls back to DD/MM/YYYY for old dates', () => {
    expect(formatRelativeTime(new Date(2020, 0, 5, 12).toISOString())).toBe('05/01/2020');
  });
});

describe('utc flag discriminates (fails if the flag is dropped, even in IST)', () => {
  it('late-UTC instant keeps its UTC day', () => {
    expect(formatDateDMY('2026-12-20T23:30:00.000Z', { utc: true })).toBe('20/12/2026');
    expect(formatDate('2026-12-20T23:30:00.000Z', { utc: true })).toBe('20/12/2026');
  });
});

describe('under a negative-offset timezone', () => {
  const orig = process.env.TZ;
  beforeAll(() => { process.env.TZ = 'America/New_York'; });
  afterAll(() => { if (orig === undefined) delete process.env.TZ; else process.env.TZ = orig; });
  it('runtime TZ switch took effect', () => {
    expect(new Date('2026-12-20T00:00:00.000Z').getDate()).toBe(19);
  });
  it('UTC-midnight date-only values keep their day with utc: true', () => {
    expect(formatDateDMY('2026-12-20T00:00:00.000Z', { utc: true })).toBe('20/12/2026');
    expect(formatDateDMY('2026-12-20T00:00:00.000Z')).toBe('19/12/2026');
  });
});
