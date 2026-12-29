import { describe, it, expect } from 'vitest';
import { parseCSV } from './csv';
import type { CustomFieldDef } from '../types';
import { buildAutoMap, unimportedColumns, validateImportRows, rowToPayload, parseDateValue, normalizeStageValue } from './lead-import';

const EXPORT_HEADERS = 'First Name,Last Name,Email,Phone,Company,Source,Status,Stage,Priority,Score,Expected Value,Expected Close Date,Follow-Up Date,Country,State,City,Area,Postal Code,Full Address,Owner ID,Owner Name,Owner Role,Assigned By (Manager ID),Tags,Notes,Notes Count,Created Date,Updated Date,Additional Numbers';

function check(csv: string) {
  const parsed = parseCSV(csv);
  const map = buildAutoMap(parsed.headers, []);
  return { parsed, map, errors: validateImportRows(parsed, map) };
}

describe('lead import — headings', () => {
  it('maps every importable column of our own export, skips the export-only ones', () => {
    const { map } = check(`${EXPORT_HEADERS}\nA,B${',' .repeat(27)}`);
    const skipped = Object.entries(map).filter(([, v]) => v === '__skip__').map(([k]) => k);
    expect(skipped).toEqual(['Status', 'Owner Name', 'Owner Role', 'Assigned By (Manager ID)', 'Notes Count', 'Created Date', 'Updated Date', 'Additional Numbers']);
  });

  it('recognises the camelCase field names (old hint box) and common Indian headings', () => {
    const { map } = check('firstName,lastName,expectedValue,postalCode,expectedCloseDate,Mobile No,E-mail ID,Company Name\nA,B,1,411057,31/01/2027,98765,a@b.co,X');
    expect(map).toMatchObject({
      expectedValue: 'expectedValue', postalCode: 'postalCode', expectedCloseDate: 'expectedCloseDate',
      'Mobile No': 'phone', 'E-mail ID': 'email', 'Company Name': 'company',
    });
  });
});

describe('lead import — stages', () => {
  it.each([
    ['Call Back Requested', 'CALL_BACK_REQUESTED'], ['call back', 'CALL_BACK_REQUESTED'], ['Callback', 'CALL_BACK_REQUESTED'],
    ['Follow-Up', 'FOLLOW_UP'], ['follow up', 'FOLLOW_UP'], ['Call Not Received', 'CALL_NOT_RECEIVED'], ['Not Received', 'CALL_NOT_RECEIVED'],
    ['New', 'NEW'],
  ])('%s → %s', (raw, want) => expect(normalizeStageValue(raw)).toBe(want));

  it('requires a Follow-Up Date for all four follow-up stages, not just Interested', () => {
    const { errors } = check('First Name,Last Name,Stage\nA,B,Interested\nC,D,Follow-Up\nE,F,Call Back Requested\nG,H,Call Not Received\nI,J,Qualified');
    expect(errors.filter(e => e.column === 'followUpDate').map(e => e.row)).toEqual([1, 2, 3, 4]);
    expect(errors.find(e => e.row === 3)?.message).toBe('Follow-up Date is required for Call Back Requested leads.');
  });
});

describe('lead import — dates', () => {
  it.each([
    ['31/01/2027', '2027-01-31'], ['5/1/2027', '2027-01-05'], ['31-01-2027', '2027-01-31'], ['31.01.2027', '2027-01-31'],
    ['2027-01-31', '2027-01-31'], ['29 Dec 2026', '2026-12-29'],
  ])('%s → %s', (raw, want) => expect(parseDateValue(raw)).toBe(want));

  it.each(['31/02/2027', '12/29/2026', '2027-29-12', '20270131', 'soon', '00/01/2027'])('rejects %s', raw => {
    expect(parseDateValue(raw)).toBeUndefined();
  });

  it('reports an unreadable date in the preview instead of dropping it', () => {
    const { errors } = check('First Name,Last Name,Expected Close Date,Stage,Follow-Up Date\nA,B,31/02/2027,,\nC,D,,Follow-Up,12/29/2026');
    expect(errors.map(e => [e.row, e.column])).toEqual([[1, 'expectedCloseDate'], [2, 'followUpDate']]);
  });
});

describe('lead import — notes', () => {
  it('rejects notes over 500 characters (they would not appear in Notes history)', () => {
    const { errors } = check(`First Name,Last Name,Notes\nA,B,${'x'.repeat(500)}\nC,D,${'y'.repeat(501)}`);
    expect(errors.map(e => [e.row, e.column])).toEqual([[2, 'notes']]);
  });
});

describe('lead import — payload', () => {
  it('builds the payload from an export-shaped row', () => {
    const { parsed, map, errors } = check(`${EXPORT_HEADERS}\nPriya,Shah,priya@example.com,+91 98230 12345,Shah Textiles,LinkedIn,NEW,Call Back Requested,high,40,120000,31/03/2027,08/01/2027,India,Gujarat,Surat,Ring Road,395002,,,,,,"Surat, VIP",Asked for a quote.,1,17/12/2026,17/12/2026,`);
    expect(errors).toEqual([]);
    expect(rowToPayload(parsed.rows[0], map)).toMatchObject({
      firstName: 'Priya', source: 'SOCIAL_MEDIA', stage: 'CALL_BACK_REQUESTED', priority: 'HIGH',
      followUpDate: '2027-01-08', expectedCloseDate: '2027-03-31', area: 'Ring Road', tagNames: ['Surat', 'VIP'], notes: 'Asked for a quote.',
    });
  });
});

// Custom field columns were silently skipped: only an exact lowercase match of the field's
// name was recognised, built-in aliases beat it, and nothing reported a column left out.
describe('lead import — custom field columns', () => {
  const def = (id: string, name: string, key: string) => ({ id, name, key }) as CustomFieldDef;
  const defs = [def('1', 'GST No', 'gst_no'), def('2', 'Remarks', 'remarks'), def('3', 'Café', 'caf')];
  const map = (...headers: string[]) => buildAutoMap(headers, defs);

  it.each(['  GST   No ', 'GST\u00a0No', '\uFEFFgst no\u200B', 'gst_no'])('matches %j to the field', (h) => {
    expect(map(h)[h]).toBe('cf:1');
  });
  it('matches an accented name typed either way', () => {
    expect(map('Cafe\u0301')['Cafe\u0301']).toBe('cf:3');
  });
  it('the firm\'s own field beats a built-in alias, but never First Name / Last Name', () => {
    expect(map('Remarks', 'First Name')).toEqual({ Remarks: 'cf:2', 'First Name': 'firstName' });
  });
  it('lets one column feed a field and leaves the next to be reported', () => {
    expect(map('GST No', 'gst no ', 'Phone', 'Mobile')).toEqual({ 'GST No': 'cf:1', 'gst no ': '__skip__', Phone: 'phone', Mobile: '__skip__' });
  });
  it('treats __proto__ / constructor headings as ordinary unknown columns', () => {
    const m = map('__proto__', 'constructor');
    expect(Object.entries(m)).toEqual([['__proto__', '__skip__'], ['constructor', '__skip__']]);
  });
  it('reports every left-out column that has data, with its rows', () => {
    const parsed = parseCSV('First Name,Last Name,Mystery,Empty\nA,B,x,\nC,D,,\nE,F,y,');
    expect(unimportedColumns(parsed, buildAutoMap(parsed.headers, []))).toEqual([{ column: 'Mystery', rows: [1, 3] }]);
  });
});
