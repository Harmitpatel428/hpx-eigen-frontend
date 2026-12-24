import React from 'react';
import { Link } from 'react-router-dom';

/** `wholePage`: nothing else on the page has data, so do not promise that the rest works. */
export const LoadError: React.FC<{ what: string; wholePage?: boolean; onRetry: () => void }> = ({ what, wholePage, onRetry }) => (
  <div role="alert" className="rounded-2xl p-6" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)', backgroundColor: 'var(--color-danger-tint)' }}>
    <p className="type-ui" style={{ color: 'var(--color-danger)' }}>We could not load {what}.{!wholePage && ' The rest of the page still works.'}</p>
    <button type="button" className="btn btn-secondary" onClick={onRetry}>Retry</button>
  </div>
);

export interface Figure {
  title: string;
  /** null = unknown: shows `empty` instead of a figure. */
  value: number | string | null;
  empty?: string;
  /** What the figure covers, when its title does not say it. */
  detail?: string;
  /** The list this figure counts. */
  to: string;
  tone?: 'money' | 'late';
}

interface Props {
  title: string;
  query: { isPending: boolean; isError: boolean; refetch: () => unknown };
  figures: Figure[];
  /** One line that qualifies the figures. */
  note?: { text: string; to: string; late?: boolean } | false;
}

/** One department's figures on one line. Loads and fails on its own, so it can never blank the page. */
export const OverviewSection: React.FC<Props> = ({ title, query, figures, note }) => (
  <section aria-label={title} aria-busy={query.isPending} className="strip">
    <div className="strip-head">
      <h2>{title}</h2>
      {note && <Link to={note.to} className={note.late ? 'is-late' : undefined}>{note.text}</Link>}
    </div>
    {query.isError ? <LoadError what={`the ${title} figures`} onRetry={() => { void query.refetch(); }} /> : (
      <div className="strip-figures">
        {figures.map(f => (
          <Link key={f.title} to={f.to} className="figure">
            <span className={f.value === null ? 'figure-value is-unknown' : f.value === 0 ? 'figure-value is-zero' : f.tone ? `figure-value is-${f.tone}` : 'figure-value'}>
              {f.value === null ? f.empty : typeof f.value === 'number' ? f.value.toLocaleString('en-IN') : f.value}
            </span>
            <span className="figure-title">{f.title}</span>
            {f.detail && <span className="figure-detail">{f.detail}</span>}
          </Link>
        ))}
      </div>
    )}
  </section>
);

/** Counts by stage as links; stages with nothing in them are left out. */
export const StageStrip: React.FC<{ title: string; total?: string; rows: { label: string; value: number; to: string }[]; empty: string; format?: (n: number) => string; children?: React.ReactNode }> = ({ title, total, rows, empty, format = n => n.toLocaleString('en-IN'), children }) => {
  const some = rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value);
  return (
    <section aria-label={title} className="strip">
      <div className="strip-head"><h2>{title}</h2>{total && <span>{total}</span>}</div>
      {children ?? (some.length === 0 ? <p className="strip-empty">{empty}</p> : (
        <ul className="strip-stages">{some.map(r => <li key={r.label}><Link to={r.to}>{r.label} <strong>{format(r.value)}</strong></Link></li>)}</ul>
      ))}
    </section>
  );
};
