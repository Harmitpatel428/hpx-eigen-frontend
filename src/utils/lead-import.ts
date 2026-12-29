// Pure lead-import logic (mapping, structural + business validation, payload
// building) — extracted from LeadImportWizard so it can be unit-tested
// without a DOM. The wizard owns UI state; this owns correctness.
import type { ParseResult } from './csv';
import { detectFieldKey, headingKey } from './csv';
import type { CreateLeadPayload } from '../services/lead.service';
import type { LeadSource, LeadStage, LeadPriority, CustomFieldDef } from '../types';

export interface RowError { row: number; column: string; message: string; suggestedFix?: string }

const VALID_STAGES   = new Set(['NEW','QUALIFIED','INTERESTED','FOLLOW_UP','CALL_BACK_REQUESTED','CALL_NOT_RECEIVED','OTHER','DISQUALIFIED']);
const LEGACY_STAGES  = new Set(['CONTACTED','CONVERTED']);
const VALID_SOURCES  = new Set(['WEBSITE','REFERRAL','COLD_CALL','EMAIL_CAMPAIGN','SOCIAL_MEDIA','TRADE_SHOW','OTHER']);
const VALID_PRIOS    = new Set(['CRITICAL','HIGH','MEDIUM','LOW']);
// Mirrors the backend's FOLLOW_UP_REQUIRED_STAGES: these rows must carry a Follow-Up Date.
const FOLLOW_UP_STAGES = new Set(['INTERESTED','FOLLOW_UP','CALL_BACK_REQUESTED','CALL_NOT_RECEIVED']);
const STAGE_LABEL: Record<string, string> = {
  INTERESTED: 'Interested', FOLLOW_UP: 'Follow-Up', CALL_BACK_REQUESTED: 'Call Back Requested', CALL_NOT_RECEIVED: 'Call Not Received',
};
/** Notes longer than this are not shown in the lead's Notes history (backend routeImportNote). */
export const MAX_IMPORT_NOTE_CHARS = 500;

// Keys are post-normalization (spaces/hyphens → '_'), so the on-screen labels
// ("Follow-Up", "Call Back Requested", "Call Not Received") all resolve. Same table as the backend.
const STAGE_ALIASES: Record<string, string> = {
  CALLBACK: 'CALL_BACK_REQUESTED', CALL_BACK: 'CALL_BACK_REQUESTED',
  NOT_RECEIVED: 'CALL_NOT_RECEIVED',
};
const SOURCE_ALIASES: Record<string, string> = {
  LINKEDIN: 'SOCIAL_MEDIA', FACEBOOK: 'SOCIAL_MEDIA', TWITTER: 'SOCIAL_MEDIA',
  INSTAGRAM: 'SOCIAL_MEDIA', YOUTUBE: 'SOCIAL_MEDIA', SOCIAL: 'SOCIAL_MEDIA',
  WEB: 'WEBSITE', TRADESHOW: 'TRADE_SHOW', TRADE_SHOWS: 'TRADE_SHOW',
  EMAIL_CAMPAIGNS: 'EMAIL_CAMPAIGN', EMAILCAMPAIGN: 'EMAIL_CAMPAIGN',
};

export function normalizeStageValue(raw: string): string {
  const up = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return STAGE_ALIASES[up] ?? up;
}
export function normalizeSourceValue(raw: string): string {
  const up = raw.trim().toUpperCase().replace(/ /g, '_');
  return SOURCE_ALIASES[up] ?? up;
}

/** Auto-map CSV headers to field keys. A custom field (tenant-scoped — defs come from the caller's tenant)
 *  is matched by its name, which beats a built-in alias of the same word except First Name / Last Name, then
 *  by its internal key. One column feeds one field; the rest are left out and reported (unimportedColumns). */
export function buildAutoMap(headers: string[], fieldDefs: CustomFieldDef[]): Record<string, string> {
  const byName = new Map(fieldDefs.map(f => [headingKey(f.name), `cf:${f.id}`]));
  const byKey = new Map(fieldDefs.map(f => [f.key, `cf:${f.id}`]));
  const claimed = new Set<string>();
  const claim = (target: string | null | undefined) => {
    if (!target || claimed.has(target)) return null;
    if (target !== '__skip__') claimed.add(target);
    return target;
  };
  const named = headers.map(h => {
    const standard = detectFieldKey(h);
    const custom = standard === 'firstName' || standard === 'lastName' ? undefined : byName.get(headingKey(h));
    return claim(custom ?? standard);
  });
  // fromEntries, not assignment: a column headed "__proto__" must stay an ordinary column.
  return Object.fromEntries(headers.map((h, i) => [h, named[i] ?? claim(byKey.get(headingKey(h))) ?? '__skip__']));
}

/** Columns that hold data but will not be imported, with the rows that have it. */
export function unimportedColumns(parsed: ParseResult, map: Record<string, string>): { column: string; rows: number[] }[] {
  return parsed.headers
    .filter(h => map[h] === '__skip__')
    .map(column => ({ column, rows: parsed.rows.flatMap((row, i) => (row[column]?.trim() ? [i + 1] : [])) }))
    .filter(c => c.rows.length > 0);
}

/** Structural validation comes BEFORE field mapping and business validation:
 *  a row whose column count differs from the header count has already shifted
 *  somewhere, and no per-field check can be trusted on it. */
function structuralErrors(parsed: ParseResult): RowError[] {
  const errors: RowError[] = [];
  parsed.columnCounts.forEach((count, idx) => {
    if (count !== parsed.headers.length) {
      errors.push({
        row: idx + 1,
        column: '__structure__',
        message: `Row ${idx + 1} — Column count mismatch. Expected ${parsed.headers.length} columns. Received ${count}. This row cannot be safely imported.`,
        suggestedFix: 'Fix the source row so it has the same number of columns as the header row.',
      });
    }
  });
  return errors;
}

function validateRow(row: Record<string, string>, map: Record<string, string>, n: number): RowError[] {
  const errors: RowError[] = [];
  const get = (key: string) => {
    const col = Object.entries(map).find(([, v]) => v === key)?.[0];
    return col ? row[col]?.trim() : '';
  };

  const first = get('firstName');
  const last  = get('lastName');
  if (!first) errors.push({ row: n, column: 'firstName', message: 'First Name is required.', suggestedFix: 'Add a first name.' });
  if (!last)  errors.push({ row: n, column: 'lastName',  message: 'Last Name is required.',  suggestedFix: 'Add a last name.' });

  const email = get('email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push({ row: n, column: 'email', message: `Invalid email: "${email}".`, suggestedFix: 'Fix the email format.' });
  }

  const stage = get('stage');
  if (stage) {
    const normalized = normalizeStageValue(stage);
    if (LEGACY_STAGES.has(normalized)) {
      errors.push({ row: n, column: 'stage', message: `Stage "${stage}" is a legacy stage and is no longer importable.`, suggestedFix: 'Remove this value or use a current stage. The record remains readable in the system.' });
    } else if (!VALID_STAGES.has(normalized)) {
      errors.push({ row: n, column: 'stage', message: `Unknown stage: "${stage}".`, suggestedFix: `Use one of: ${[...VALID_STAGES].join(', ')}.` });
    } else if (FOLLOW_UP_STAGES.has(normalized) && !get('followUpDate')) {
      errors.push({ row: n, column: 'followUpDate', message: `Follow-up Date is required for ${STAGE_LABEL[normalized]} leads.`, suggestedFix: 'Add a Follow-Up Date for this row (DD/MM/YYYY).' });
    }
  }

  for (const [key, label] of [['followUpDate', 'Follow-Up Date'], ['expectedCloseDate', 'Expected Close Date']] as const) {
    const raw = get(key);
    if (raw && !parseDateValue(raw)) {
      errors.push({ row: n, column: key, message: `${label} "${raw}" is not a valid date.`, suggestedFix: 'Use day/month/year, e.g. 31/01/2027.' });
    }
  }

  const notes = get('notes');
  if (notes.length > MAX_IMPORT_NOTE_CHARS) {
    errors.push({ row: n, column: 'notes', message: `Notes are too long (${notes.length} characters; maximum ${MAX_IMPORT_NOTE_CHARS}).`, suggestedFix: 'Shorten the note, or add the rest as a separate note after importing.' });
  }

  const source = get('source');
  if (source && !VALID_SOURCES.has(normalizeSourceValue(source))) {
    errors.push({ row: n, column: 'source', message: `Unknown source: "${source}".`, suggestedFix: `Use one of: ${[...VALID_SOURCES].join(', ')}. Common values like LINKEDIN are mapped to SOCIAL_MEDIA automatically.` });
  }

  const prio = get('priority');
  if (prio && !VALID_PRIOS.has(prio.toUpperCase())) {
    errors.push({ row: n, column: 'priority', message: `Unknown priority: "${prio}".`, suggestedFix: `Use one of: ${[...VALID_PRIOS].join(', ')}.` });
  }

  const scoreRaw = get('score');
  if (scoreRaw && (isNaN(Number(scoreRaw)) || !Number.isInteger(Number(scoreRaw)))) {
    errors.push({ row: n, column: 'score', message: `Score must be an integer: "${scoreRaw}".`, suggestedFix: 'Use a whole number (e.g. 0, 50, 100).' });
  }

  const evRaw = get('expectedValue');
  if (evRaw && isNaN(Number(evRaw))) {
    errors.push({ row: n, column: 'expectedValue', message: `Expected Value must be a number: "${evRaw}".`, suggestedFix: 'Use a numeric value (e.g. 50000).' });
  }

  return errors;
}

/** Full validation pass: structural first; business rules run only against
 *  structurally intact rows. */
export function validateImportRows(parsed: ParseResult, map: Record<string, string>): RowError[] {
  const errors = structuralErrors(parsed);
  const broken = new Set(errors.map(e => e.row));
  parsed.rows.forEach((row, idx) => {
    const n = idx + 1;
    if (!broken.has(n)) errors.push(...validateRow(row, map, n));
  });
  return errors.sort((a, b) => a.row - b.row); // stable: per-row field order is kept
}

/** A real calendar date as YYYY-MM-DD, or undefined (31/02 is rejected, never rolled into March). */
function ymd(y: number, m: number, d: number): string | undefined {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseDateValue(raw: string): string | undefined {
  const s = raw?.trim();
  if (!s) return undefined;
  // DD/MM/YYYY (the format our own exporter writes), also DD-MM-YYYY and DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) return ymd(+dmy[3], +dmy[2], +dmy[1]);
  // ISO YYYY-MM-DD (optionally with a time part)
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(T.*)?$/);
  if (iso) return ymd(+iso[1], +iso[2], +iso[3]);
  // Other text such as "29 Dec 2026". Read the LOCAL calendar day — toISOString() would
  // shift it a day back in IST.
  if (/^\d+$/.test(s)) return undefined; // bare numbers are not dates
  const d = new Date(s);
  return isNaN(d.getTime()) ? undefined : ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function rowToPayload(row: Record<string, string>, map: Record<string, string>): CreateLeadPayload | null {
  const get = (key: string): string => {
    const col = Object.entries(map).find(([, v]) => v === key)?.[0];
    return col ? row[col]?.trim() ?? '' : '';
  };

  const firstName = get('firstName');
  const lastName  = get('lastName');
  if (!firstName || !lastName) return null;

  const stageRaw  = normalizeStageValue(get('stage'));
  const sourceRaw = normalizeSourceValue(get('source'));
  const prioRaw   = get('priority').toUpperCase();

  // collect custom field values from cf: prefixed map entries
  const customFieldValues: Array<{ fieldId: string; value: string }> = [];
  Object.entries(map).forEach(([col, key]) => {
    if (!key.startsWith('cf:')) return;
    const fieldId = key.slice(3);
    const value = row[col]?.trim();
    if (value) customFieldValues.push({ fieldId, value });
  });

  const scoreStr = get('score');
  const evStr    = get('expectedValue');
  const tagsStr  = get('tagNames');

  return {
    firstName,
    lastName,
    email: get('email') || undefined,
    phone: get('phone') || undefined,
    company: get('company') || undefined,
    stage:    VALID_STAGES.has(stageRaw)  ? stageRaw  as LeadStage  : undefined,
    source:   VALID_SOURCES.has(sourceRaw) ? sourceRaw as LeadSource : undefined,
    priority: VALID_PRIOS.has(prioRaw)    ? prioRaw   as LeadPriority : undefined,
    country: get('country') || undefined,
    state:   get('state')   || undefined,
    city:    get('city')    || undefined,
    area:    get('area')    || undefined,
    postalCode: get('postalCode') || undefined,
    freeformAddress: get('freeformAddress') || undefined,
    notes:   get('notes')   || undefined,
    followUpDate: parseDateValue(get('followUpDate')) || undefined,
    expectedCloseDate: parseDateValue(get('expectedCloseDate')),
    ownerId: get('ownerId') || undefined,
    score: scoreStr ? Number(scoreStr) : undefined,
    expectedValue: evStr || undefined,
    tagNames: tagsStr ? tagsStr.split(',').map(t => t.trim()).filter(Boolean) : undefined,
    ...(customFieldValues.length > 0 ? { customFieldValues } : {}),
  };
}
