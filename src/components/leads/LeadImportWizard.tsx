import { useState, useRef, useCallback } from 'react';
import { Estimated } from '../../loading/Progress';
import { guess, record } from '../../loading/timing';
import { X, Upload, FileText, AlertTriangle, Check, ChevronRight, RotateCcw, EyeOff } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { parseCSV, parseTSV, IMPORTABLE_FIELDS, type ParseResult } from '../../utils/csv';
import { buildAutoMap, validateImportRows, rowToPayload, unimportedColumns, type RowError } from '../../utils/lead-import';
import { leadService } from '../../services/lead.service';
import type { CreateLeadPayload } from '../../services/lead.service';
import { customFieldService } from '../../services/custom-field.service';
import type { CustomFieldDef } from '../../types';

// ── styles ────────────────────────────────────────────────────────────────────

const inp: React.CSSProperties = {
  background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '0.375rem',
  padding: '6px 10px', fontSize: 13, color: '#0f172a', outline: 'none',
};

/** Seconds for each row, until an import has been timed on this device. */
const IMPORT_EACH = 0.05;
const STEPS = ['Upload', 'Map Columns', 'Preview & Validate', 'Importing', 'Done'] as const;
type Step = 0 | 1 | 2 | 3 | 4;

/** One row's fate after import, numbered like the preview (Row 1 = first row under the headings). */
type Outcome = { row: number; kind: 'error' | 'duplicate'; message: string };
interface ImportSummary {
  total: number; imported: number; skipped: number;
  /** Rows not imported because of an error — preview rejections plus server rejections. */
  errorRows: number;
  outcomes: Outcome[];
  /** Columns with data that were not imported. */
  leftOut: { column: string; rows: number[] }[];
  /** Whole request failed (permission, rate limit, network) — nothing was imported. */
  fatal?: string;
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The headings our own export writes — every one is recognised on import. */
const RECOGNISED_HEADINGS = 'First Name, Last Name, Email, Phone, Company, Source, Stage, Priority, Score, Expected Value, Expected Close Date, Follow-Up Date, Country, State, City, Area, Postal Code, Full Address, Owner ID, Tags, Notes';

const rowList = (rows: number[]) =>
  `${rows.length === 1 ? 'row' : 'rows'} ${rows.slice(0, 10).join(', ')}${rows.length > 10 ? ` and ${rows.length - 10} more` : ''}`;

/** Columns whose values are being left out. Never silent: each one is named with its rows. */
function LeftOut({ columns, done }: { columns: { column: string; rows: number[] }[]; done?: boolean }) {
  if (!columns.length) return null;
  return (
    <div role="alert" style={{ textAlign: 'left', marginBottom: '1rem', maxHeight: 140, overflowY: 'auto', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: '0.5rem', padding: '0.625rem 0.75rem', fontSize: 12, color: '#92400e' }}>
      {columns.map((c, i) => (
        <div key={i}>Column <strong>{c.column || '(no heading)'}</strong> {done ? 'was' : 'will'} not {done ? '' : 'be '}imported — it has values in {rowList(c.rows)}.</div>
      ))}
    </div>
  );
}

// ── main component ────────────────────────────────────────────────────────────

interface Props { onClose: () => void }
const NO_FIELDS: CustomFieldDef[] = [];

export function LeadImportWizard({ onClose }: Props) {
  const queryClient  = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Columns are matched when a file is read, so the firm's fields are loaded afresh and waited for.
  const fields = useQuery<CustomFieldDef[]>({ queryKey: ['custom-fields'], queryFn: () => customFieldService.list(), staleTime: 0 });
  const fieldsReady = fields.isFetchedAfterMount && !fields.isError;
  const fieldDefs = fields.data ?? NO_FIELDS;

  const allFields = [
    ...IMPORTABLE_FIELDS,
    ...fieldDefs.map(f => ({ key: `cf:${f.id}`, label: f.name })),
  ];

  // Captures the auto-detected mapping so we can restore it when the user un-skips a column
  const autoMapRef = useRef<Record<string, string>>({});

  const [step, setStep]           = useState<Step>(0);
  const [parsed, setParsed]       = useState<ParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [validationErrors, setValidationErrors] = useState<RowError[]>([]);
  const [summary, setSummary]     = useState<ImportSummary | null>(null);
  const [sending, setSending]     = useState(0); // rows on their way
  const [isDragging, setIsDragging] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const handleText = useCallback((text: string, fromClipboard = false) => {
    setParseError(null);
    // Clipboard tables from Excel / Google Sheets arrive tab-separated; files
    // are comma-separated. Both go through the same quote-aware parser.
    const result = fromClipboard && text.includes('\t') ? parseTSV(text) : parseCSV(text);
    if (result.error) { setParseError(result.error); return; }
    if (result.headers.length === 0) { setParseError('No valid data found.'); return; }

    const autoMap = buildAutoMap(result.headers, fieldDefs);
    autoMapRef.current = autoMap;
    setParsed(result);
    setColumnMap(autoMap);
    setStep(1);
  }, [fieldDefs]);

  const handleFile = (file: File) => {
    if (!fieldsReady) return;
    if (!file.name.endsWith('.csv') && file.type !== 'text/csv') {
      setParseError('Please upload a CSV file. To bring in data from Excel or Google Sheets, use "Paste" below.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setParseError('File is too large. Maximum size is 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = e => handleText(e.target?.result as string);
    reader.readAsText(file, 'UTF-8');
  };

  const goToPreview = () => {
    if (!parsed) return;
    const errors = validateImportRows(parsed, columnMap);
    setValidationErrors(errors);
    setStep(2);
  };

  const runImport = async () => {
    if (!parsed) return;
    setStep(3);
    const invalidRowNums = new Set(validationErrors.map(e => e.row));
    // Only valid rows are sent, so the server numbers them 1..payloads.length.
    // sentRows maps that position back to the row number the user sees in the preview.
    const payloads: CreateLeadPayload[] = [];
    const sentRows: number[] = [];
    parsed.rows.forEach((r, i) => {
      if (invalidRowNums.has(i + 1)) return;
      const p = rowToPayload(r, columnMap);
      if (p) { payloads.push(p); sentRows.push(i + 1); }
    });
    setSending(payloads.length);
    const since = Date.now();
    const toFileRow = (serverRow: number) => sentRows[serverRow - 1] ?? serverRow;
    const previewOutcomes: Outcome[] = [...invalidRowNums].map(row => ({
      row, kind: 'error',
      message: validationErrors.filter(e => e.row === row).map(e => e.message).join(' '),
    }));
    const serverErrors = (errs: { row: number; message: string }[]): Outcome[] =>
      errs.map(e => ({ row: toFileRow(e.row), kind: 'error', message: e.message }));
    const base = { total: parsed.rows.length, leftOut: [] as ImportSummary['leftOut'] };
    try {
      const result = await leadService.importBatch(payloads);
      if (payloads.length) record('import', (Date.now() - since) / 1000 / payloads.length);
      const errs = serverErrors(result.errors);
      const dupes: Outcome[] = result.duplicates.map(d => ({
        row: toFileRow(d.row), kind: 'duplicate',
        message: d.inFile
          ? 'Skipped — repeats the email or phone of an earlier row in this file.'
          : 'Skipped — a lead with this email or phone already exists.',
      }));
      setSummary({
        ...base, leftOut: unimportedColumns(parsed, columnMap), imported: result.imported, skipped: result.skipped,
        errorRows: invalidRowNums.size + new Set(errs.map(e => e.row)).size,
        outcomes: [...previewOutcomes, ...errs, ...dupes].sort((a, b) => a.row - b.row),
      });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
    } catch (err: any) {
      const body = err?.response?.data?.error;
      if (Array.isArray(body?.errors)) {
        // Every sent row failed server validation — still a per-row report, nothing written.
        const errs = serverErrors(body.errors);
        setSummary({ ...base, imported: 0, skipped: 0, errorRows: invalidRowNums.size + new Set(errs.map(e => e.row)).size, outcomes: [...previewOutcomes, ...errs].sort((a, b) => a.row - b.row) });
      } else {
        setSummary({ ...base, imported: 0, skipped: 0, errorRows: 0, outcomes: [], fatal: body?.message ?? 'Import failed. Please try again.' });
      }
    }
    setStep(4);
  };

  const reset = () => {
    setParsed(null); setParseError(null); setColumnMap({});
    setValidationErrors([]); setSummary(null);
    setSending(0); setPasteText(''); setPasteMode(false);
    setStep(0);
  };

  /** Pick a field for a column; a field can feed from one column only. */
  const mapColumn = (header: string, key: string) => setColumnMap(prev => {
    const next = { ...prev };
    if (key !== '__skip__') for (const h of Object.keys(next)) if (next[h] === key) next[h] = '__skip__';
    next[header] = key;
    return next;
  });
  const fieldLabel = (key: string) =>
    key === '__structure__' ? 'Whole row' : allFields.find(f => f.key === key)?.label ?? key;

  const validRows   = parsed ? parsed.rows.length - new Set(validationErrors.map(e => e.row)).size : 0;
  const invalidRows = new Set(validationErrors.map(e => e.row)).size;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(4px)' }} />

      <div style={{ position: 'relative', zIndex: 1, background: '#fff', borderRadius: '0.875rem', boxShadow: '0 32px 64px -12px rgba(0,0,0,0.4)', width: '100%', maxWidth: 680, maxHeight: '92vh', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem 1.5rem', borderBottom: '1px solid #f1f5f9', position: 'sticky', top: 0, background: '#fff', zIndex: 10 }}>
          <div>
            <h2 style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>Import Leads</h2>
            <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>Import a CSV file, or paste data from Excel / Google Sheets</p>
          </div>
          <button onClick={onClose} style={{ width: 30, height: 30, borderRadius: '50%', border: '1px solid #e2e8f0', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#64748b' }}>
            <X size={14} />
          </button>
        </div>

        {/* Stepper */}
        <div style={{ display: 'flex', alignItems: 'center', padding: '0.75rem 1.5rem', borderBottom: '1px solid #f8fafc', gap: 0 }}>
          {STEPS.map((s, i) => (
            <div key={s} style={{ display: 'flex', alignItems: 'center', flex: i < STEPS.length - 1 ? 1 : 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <div style={{ width: 20, height: 20, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, background: i < step ? '#059669' : i === step ? '#0f172a' : '#e2e8f0', color: i <= step ? '#fff' : '#94a3b8' }}>
                  {i < step ? <Check size={10} strokeWidth={3} /> : i + 1}
                </div>
                <span style={{ fontSize: 11, fontWeight: i === step ? 600 : 400, color: i === step ? '#0f172a' : i < step ? '#059669' : '#94a3b8', whiteSpace: 'nowrap' }}>{s}</span>
              </div>
              {i < STEPS.length - 1 && <div style={{ flex: 1, height: 1, background: i < step ? '#bbf7d0' : '#e2e8f0', margin: '0 8px' }} />}
            </div>
          ))}
        </div>

        {/* Body */}
        <div style={{ padding: '1.25rem 1.5rem', flex: 1 }}>

          {/* ── STEP 0: Upload ── */}
          {step === 0 && !fieldsReady && (
            <div role="status" style={{ padding: '2rem 0', textAlign: 'center', fontSize: 13, color: '#64748b' }}>
              {fields.isError ? (
                <>Your custom fields could not be loaded, so a file cannot be read yet. <button type="button" onClick={() => fields.refetch()} style={{ color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}>Try again</button></>
              ) : 'Loading your custom fields…'}
            </div>
          )}
          {step === 0 && fieldsReady && (
            <div>
              {!pasteMode ? (
                <>
                  <div
                    onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={e => { e.preventDefault(); setIsDragging(false); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
                    onClick={() => fileInputRef.current?.click()}
                    style={{ border: `2px dashed ${isDragging ? '#2563eb' : '#e2e8f0'}`, borderRadius: '0.75rem', padding: '2.5rem', textAlign: 'center', cursor: 'pointer', background: isDragging ? 'rgba(37, 99, 235,0.04)' : '#fafafa', transition: 'all 0.15s', marginBottom: '1rem' }}
                    role="button"
                    aria-label="Click or drag to upload CSV file"
                  >
                    <Upload size={28} style={{ margin: '0 auto 0.75rem', color: '#94a3b8', display: 'block' }} />
                    <p style={{ fontSize: 14, fontWeight: 600, color: '#0f172a', marginBottom: 4 }}>Drop a CSV file here or click to browse</p>
                    <p style={{ fontSize: 12, color: '#94a3b8' }}>CSV format · max 5 MB · max 5,000 rows</p>
                    <input ref={fileInputRef} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
                  </div>

                  <button
                    type="button"
                    onClick={() => setPasteMode(true)}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontWeight: 500 }}
                  >
                    <FileText size={13} /> Paste from Excel / Google Sheets instead
                  </button>
                </>
              ) : (
                <>
                  <div style={{ marginBottom: '0.75rem' }}>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
                      Paste CSV or tab-separated data
                    </label>
                    <textarea
                      value={pasteText}
                      onChange={e => setPasteText(e.target.value)}
                      rows={10}
                      placeholder={'firstName,lastName,email,phone,company\nRajesh,Kumar,rajesh@acme.com,9876543210,Acme Ltd\n...'}
                      style={{ ...inp, width: '100%', resize: 'vertical', fontFamily: 'monospace', fontSize: 12, boxSizing: 'border-box' }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" onClick={() => setPasteMode(false)} style={{ padding: '7px 14px', borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: 12, cursor: 'pointer' }}>
                      ← Back to file upload
                    </button>
                    <button
                      type="button"
                      onClick={() => handleText(pasteText, true)}
                      disabled={!pasteText.trim()}
                      style={{ flex: 1, padding: '7px', borderRadius: '0.5rem', background: pasteText.trim() ? '#0f172a' : '#94a3b8', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: pasteText.trim() ? 'pointer' : 'not-allowed' }}
                    >
                      Parse Data <ChevronRight size={13} />
                    </button>
                  </div>
                </>
              )}

              {parseError && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: '1rem', background: 'rgba(220,38,38,0.06)', border: '1px solid rgba(220,38,38,0.2)', borderRadius: '0.5rem', padding: '0.625rem 0.75rem' }}>
                  <AlertTriangle size={14} color="#dc2626" style={{ flexShrink: 0 }} />
                  <span style={{ fontSize: 12, color: '#dc2626' }}>{parseError}</span>
                </div>
              )}

              {/* Template hint */}
              <div style={{ marginTop: '1.5rem', padding: '0.75rem', background: '#f8fafc', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }}>
                <p style={{ fontSize: 11, fontWeight: 600, color: '#64748b', marginBottom: 4 }}>Recognised column headings (in any order, any capitalization):</p>
                <p style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace', lineHeight: 1.6 }}>
                  {RECOGNISED_HEADINGS}
                </p>
                <p style={{ fontSize: 11, color: '#64748b', lineHeight: 1.6, marginTop: 4 }}>
                  Tip: click <strong>Export</strong> on the Leads page and reuse that file — its headings already match. Only First Name and Last Name are required.
                </p>
                {fieldDefs.length > 0 && (
                  <p style={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace', lineHeight: 1.6, marginTop: 4 }}>
                    Custom fields: {fieldDefs.map(f => f.name).join(', ')}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ── STEP 1: Map Columns ── */}
          {step === 1 && parsed && (
            <div>
              <p style={{ fontSize: 13, color: '#475569', marginBottom: '1rem' }}>
                Found <strong style={{ color: '#0f172a' }}>{plural(parsed.rows.length, 'row')}</strong> and <strong style={{ color: '#0f172a' }}>{plural(parsed.headers.length, 'column')}</strong>. Columns are mapped automatically — check each one, pick a different field from the list if needed, or tick <em>Skip</em> to leave a column out.
              </p>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.625rem', overflow: 'hidden', marginBottom: '1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 0, background: '#f8fafc', padding: '7px 12px', borderBottom: '1px solid #e2e8f0', fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  <span>CSV Column</span><span>Import As</span><span>Skip</span>
                </div>
                {parsed.headers.map(h => {
                  const mapped = columnMap[h] ?? '__skip__';
                  const isSkipped = mapped === '__skip__';
                  return (
                    <div key={h} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, padding: '8px 12px', borderBottom: '1px solid #f8fafc', alignItems: 'center' }}>
                      <span style={{ fontSize: 13, fontWeight: 500, color: '#0f172a', fontFamily: 'monospace', background: '#f1f5f9', padding: '2px 6px', borderRadius: 3, display: 'inline-block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h}</span>
                      <span style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 5, color: isSkipped ? '#94a3b8' : '#059669' }}>
                        {isSkipped
                          ? <EyeOff size={13} style={{ flexShrink: 0 }} />
                          : <Check size={13} strokeWidth={2.5} style={{ flexShrink: 0 }} />}
                        <select
                          aria-label={`Import column ${h} as`}
                          value={mapped}
                          onChange={e => mapColumn(h, e.target.value)}
                          style={{ ...inp, padding: '3px 6px', fontSize: 12, width: '100%', color: isSkipped ? '#94a3b8' : '#059669', fontWeight: isSkipped ? 400 : 500 }}
                        >
                          <option value="__skip__">Skip column</option>
                          {allFields.filter(f => f.key !== '__skip__').map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </select>
                      </span>
                      <label title={isSkipped ? 'Include this column' : 'Skip this column'} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          aria-label={`Skip column ${h}`}
                          checked={isSkipped}
                          onChange={e => mapColumn(h, e.target.checked ? '__skip__' : (autoMapRef.current[h] ?? '__skip__'))}
                          style={{ accentColor: '#0f172a', cursor: 'pointer' }}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" onClick={reset} style={{ padding: '7px 14px', borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: 12, cursor: 'pointer' }}>
                  Start Over
                </button>
                <button type="button" onClick={goToPreview} style={{ padding: '7px 20px', borderRadius: '0.5rem', background: '#0f172a', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
                  Preview & Validate <ChevronRight size={13} />
                </button>
              </div>
            </div>
          )}

          {/* ── STEP 2: Preview & Validate ── */}
          {step === 2 && parsed && (
            <div>
              {/* Stats */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: '1rem' }}>
                {[
                  { label: 'Total Rows', value: parsed.rows.length, color: '#0f172a' },
                  { label: 'Valid', value: validRows, color: '#059669' },
                  { label: 'With Errors', value: invalidRows, color: invalidRows > 0 ? '#dc2626' : '#059669' },
                ].map(s => (
                  <div key={s.label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.5rem', padding: '0.75rem', textAlign: 'center' }}>
                    <div style={{ fontSize: 22, fontWeight: 700, color: s.color }}>{s.value}</div>
                    <div style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 2 }}>{s.label}</div>
                  </div>
                ))}
              </div>

              {/* Preview table — first 5 rows */}
              <p style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
                Preview (first {Math.min(5, parsed.rows.length)} rows)
              </p>
              <div style={{ overflowX: 'auto', marginBottom: '1rem', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                      <th style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 600, color: '#64748b', whiteSpace: 'nowrap' }}>#</th>
                      {parsed.headers.filter(h => columnMap[h] !== '__skip__').map(h => (
                        <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 600, color: '#64748b', whiteSpace: 'nowrap' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 5).map((row, i) => {
                      const rowErrors = validationErrors.filter(e => e.row === i + 1);
                      const errorCols = new Set(rowErrors.map(e => {
                        return Object.entries(columnMap).find(([, v]) => v === e.column)?.[0];
                      }));
                      return (
                        <tr key={i} style={{ borderBottom: '1px solid #f8fafc', background: rowErrors.length > 0 ? 'rgba(220,38,38,0.02)' : 'transparent' }}>
                          <td style={{ padding: '5px 10px', color: '#94a3b8' }}>{i + 1}</td>
                          {parsed.headers.filter(h => columnMap[h] !== '__skip__').map(h => (
                            <td key={h} style={{ padding: '5px 10px', background: errorCols.has(h) ? 'rgba(220,38,38,0.08)' : 'transparent', color: errorCols.has(h) ? '#dc2626' : '#0f172a', whiteSpace: 'nowrap' }}>
                              {row[h] || <span style={{ color: '#cbd5e1', fontStyle: 'italic' }}>empty</span>}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <LeftOut columns={unimportedColumns(parsed, columnMap)} />

              {/* Errors */}
              {validationErrors.length > 0 && (
                <div style={{ marginBottom: '1rem' }}>
                  <p style={{ fontSize: 11, fontWeight: 700, color: '#dc2626', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
                    Validation Errors ({validationErrors.length})
                  </p>
                  <p style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>Row 1 is the first row under the headings in your file.</p>
                  <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid rgba(220,38,38,0.15)', borderRadius: '0.5rem' }}>
                    {validationErrors.map((e, i) => (
                      <div key={i} style={{ display: 'grid', gridTemplateColumns: '60px 120px 1fr auto', gap: 8, padding: '6px 10px', borderBottom: '1px solid rgba(220,38,38,0.08)', fontSize: 12, alignItems: 'start' }}>
                        <span style={{ color: '#94a3b8' }}>Row {e.row}</span>
                        <span style={{ color: '#64748b', fontWeight: 500 }}>{fieldLabel(e.column)}</span>
                        <span style={{ color: '#dc2626' }}>{e.message}</span>
                        {e.suggestedFix && <span style={{ color: '#64748b', fontSize: 11 }}>{e.suggestedFix}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setStep(1)} style={{ padding: '7px 14px', borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: 12, cursor: 'pointer' }}>
                  ← Back
                </button>
                {validRows > 0 && (
                  <button type="button" onClick={runImport} style={{ padding: '7px 20px', borderRadius: '0.5rem', background: '#0f172a', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
                    Import {validRows} Lead{validRows !== 1 ? 's' : ''} {invalidRows > 0 && `(skip ${invalidRows} invalid)`}
                    <ChevronRight size={13} />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ── STEP 3: Importing ── */}
          {step === 3 && (
            <div className="on-white" style={{ padding: '2rem 0' }}>
              <Estimated name={`Importing ${sending} lead${sending !== 1 ? 's' : ''}`} expected={guess('import', sending, IMPORT_EACH)} />
            </div>
          )}

          {/* ── STEP 4: Done ── */}
          {step === 4 && summary && (() => {
            const allIn = !summary.fatal && summary.imported === summary.total && summary.leftOut.length === 0;
            const tone = summary.fatal ? '#dc2626' : allIn ? '#059669' : '#d97706';
            const toneBg = summary.fatal ? 'rgba(220,38,38,0.08)' : allIn ? 'rgba(5,150,105,0.1)' : 'rgba(245,158,11,0.1)';
            const message = summary.fatal
              ? summary.fatal
              : allIn ? 'All leads imported successfully.'
              : summary.imported === summary.total ? `${plural(summary.imported, 'lead')} imported, but some columns were left out.`
              : summary.errorRows > 0 ? `${plural(summary.imported, 'lead')} imported. The rows listed below were not imported.`
              : summary.imported === 0 ? 'No new leads were imported — every row matches a lead that already exists.'
              : `${plural(summary.imported, 'lead')} imported. Rows that match an existing lead were skipped.`;
            return (
            <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
              <div style={{ width: 52, height: 52, borderRadius: '50%', background: toneBg, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
                {summary.fatal ? <AlertTriangle size={24} color={tone} strokeWidth={2.5} /> : <Check size={24} color={tone} strokeWidth={2.5} />}
              </div>
              <h3 style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', marginBottom: 4 }}>{summary.fatal ? 'Import Failed' : 'Import Complete'}</h3>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: '1.5rem' }}>{message}</p>

              {!summary.fatal && (
              <div style={{ display: 'inline-grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: '1.5rem' }}>
                {[
                  { label: 'Imported', value: summary.imported, color: '#059669', bg: 'rgba(5,150,105,0.08)' },
                  { label: 'Skipped', value: summary.skipped, color: '#d97706', bg: 'rgba(245,158,11,0.08)' },
                  { label: 'Errors', value: summary.errorRows, color: summary.errorRows > 0 ? '#dc2626' : '#059669', bg: summary.errorRows > 0 ? 'rgba(220,38,38,0.06)' : 'rgba(5,150,105,0.06)' },
                ].map(s => (
                  <div key={s.label} style={{ background: s.bg, borderRadius: '0.5rem', padding: '1rem 1.25rem', minWidth: 100 }}>
                    <div style={{ fontSize: 24, fontWeight: 700, color: s.color }}>{s.value}</div>
                    <div style={{ fontSize: 11, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{s.label}</div>
                  </div>
                ))}
              </div>
              )}

              <LeftOut columns={summary.leftOut} done />

              {summary.outcomes.length > 0 && (
                <>
                  <p style={{ textAlign: 'left', fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>
                    Rows not imported — Row 1 is the first row under the headings in your file.
                  </p>
                  <div style={{ textAlign: 'left', marginBottom: '1.25rem', maxHeight: 180, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.5rem' }}>
                    {summary.outcomes.map((e, i) => (
                      <div key={i} style={{ padding: '5px 10px', borderBottom: '1px solid #f1f5f9', fontSize: 12 }}>
                        <span style={{ color: '#94a3b8', marginRight: 8 }}>Row {e.row}</span>
                        <span style={{ color: e.kind === 'error' ? '#dc2626' : '#b45309' }}>{e.message}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                <button type="button" onClick={reset} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 16px', borderRadius: '0.5rem', border: '1px solid #e2e8f0', background: '#fff', color: '#475569', fontSize: 12, cursor: 'pointer' }}>
                  <RotateCcw size={13} /> Import Another File
                </button>
                <button type="button" onClick={onClose} style={{ padding: '8px 20px', borderRadius: '0.5rem', background: '#0f172a', color: '#fff', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
                  Close
                </button>
              </div>
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
