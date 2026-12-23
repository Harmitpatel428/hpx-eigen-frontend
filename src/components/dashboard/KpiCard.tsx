import React from 'react';
import { Link } from 'react-router-dom';

export interface KpiCardProps {
  title: string;
  /** null = unknown: shows `empty` instead of a figure. */
  value: string | number | null;
  empty?: string;
  /** One line: the figure's period or meaning. */
  subtitle?: string;
  /** The list this figure counts. */
  to?: string;
}

const cardStyle: React.CSSProperties = {
  display: 'block', height: '100%', borderRadius: 16, backgroundColor: 'var(--surface-overlay)', padding: 24,
  border: '1px solid var(--border-light)', textDecoration: 'none', color: 'inherit',
};

export const KpiCard: React.FC<KpiCardProps> = ({ title, value, empty = 'Not available', subtitle, to }) => {
  const body = (
    // Sized by the card, not the viewport, so a long rupee figure never leaves it.
    <div className="space-y-1.5" style={{ containerType: 'inline-size' }}>
      <p className="text-[11px] font-medium" style={{ color: 'var(--text-tertiary)' }}>{title}</p>
      {value === null ? (
        <p className="type-h2" style={{ minHeight: 32, display: 'flex', alignItems: 'center' }}>{empty}</p>
      ) : (
        <p className="font-light tracking-tight" style={{ fontSize: 'clamp(18px, 13cqi, 32px)', lineHeight: '32px', color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          {value}
        </p>
      )}
      {subtitle && <p className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{subtitle}</p>}
    </div>
  );
  return to
    ? <Link to={to} className="kpi-card-link" style={cardStyle}>{body}</Link>
    : <div style={cardStyle}>{body}</div>;
};
