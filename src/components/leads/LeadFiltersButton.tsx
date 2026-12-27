import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ListFilter } from 'lucide-react';
import type { LeadSource, LeadPriority } from '../../types';
import { PRIORITY_FILTER_OPTIONS, SOURCE_FILTER_OPTIONS, type LeadFilters } from '../../domain/leadFilters';

const labelStyle: CSSProperties = { display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 };
// The option list is drawn by the browser: without its own background it is white on white in dark mode.
const selectStyle: CSSProperties = { width: '100%', height: 30, fontSize: 13, marginBottom: 12, background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 6, color: 'var(--text-primary)' };

export function FilterSelect({ label, all, value, onChange, children }: {
  label: string; all: string; value: string; onChange: (value: string) => void; children: ReactNode;
}) {
  return (
    <label style={labelStyle}>{label}
      <select value={value} onChange={e => onChange(e.target.value)} aria-label={`Filter by ${label.toLowerCase()}`} style={{ ...selectStyle, display: 'block', marginTop: 4 }}>
        <option value="">{all}</option>
        {children}
      </select>
    </label>
  );
}

/** The Filters button and its panel (source, priority, plus `children`), for Leads and Pipeline. Changes apply at once. */
export function LeadFiltersButton({ source, priority, count, onChange, className, style, panelClassName = 'right-0', children }: {
  source: LeadFilters['source'];
  priority: LeadFilters['priority'];
  /** Active filters in this panel, `children` included. */
  count: number;
  onChange: (change: Partial<LeadFilters>) => void;
  className: string;
  style?: CSSProperties;
  panelClassName?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'relative' }} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" className={className} style={style} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(v => !v)}>
        <ListFilter size={14} style={{ marginRight: 4 }} /> <span className="sh-label">Filters{count > 0 ? ` · ${count}` : ''}</span>
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
          <div role="dialog" aria-label="Lead filters" className={panelClassName} style={{ position: 'absolute', top: 'calc(100% + 6px)', zIndex: 50, width: 240, background: 'var(--bg-app)', border: '1px solid var(--border-medium)', borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-tertiary)', marginBottom: 8 }}>Filters</div>
            <FilterSelect label="Source" all="All sources" value={source} onChange={v => onChange({ source: v as LeadSource | '' })}>
              {SOURCE_FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </FilterSelect>
            <FilterSelect label="Priority" all="All priorities" value={priority} onChange={v => onChange({ priority: v as LeadPriority | '' })}>
              {PRIORITY_FILTER_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </FilterSelect>
            {children}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button type="button" disabled={count === 0} onClick={() => onChange({ source: '', priority: '', ...(children ? { assignee: '' } : {}) })}
                style={{ fontSize: 12, color: count ? 'var(--text-secondary)' : 'var(--text-tertiary)', background: 'none', border: 'none', cursor: count ? 'pointer' : 'default', padding: 0 }}>Clear</button>
              <button type="button" onClick={() => setOpen(false)} style={{ fontSize: 12, fontWeight: 600, color: '#fff', background: '#0f172a', border: 'none', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>Done</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
