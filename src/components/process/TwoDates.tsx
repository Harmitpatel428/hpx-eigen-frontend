import { useState, type ReactNode } from 'react';
import { Modal } from '../Modal';
import { formatDateDMY } from '../../utils/crm';
import { focusFirst } from './focusFirst';

export interface Two { actualDate: string; proposedDate: string }

/** A component's two dates on its row; nothing while it has none. */
export function DatesLine({ dates }: { dates?: { actualDate: string; proposedDate: string | null } | null }) {
  if (!dates) return null;
  return (
    <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 4, width: '100%', gridColumn: '1 / -1' }}>
      Actual Date <b style={{ color: 'var(--text-primary)' }}>{formatDateDMY(dates.actualDate)}</b>
      {dates.proposedDate && <> · Proposed Date <b style={{ color: 'var(--text-primary)' }}>{formatDateDMY(dates.proposedDate)}</b></>}
    </div>
  );
}

/** Asks the two dates, then shows what comes next (the people). Nothing else is asked. */
export function AskTwoDates({ title, about, was, onClose, children }: {
  title: string; /** Whose dates these are. */ about?: string;
  /** What is saved already, filled in. */
  was?: { actualDate: string; proposedDate: string | null } | null;
  onClose: () => void;
  children: (dates: Two) => ReactNode;
}) {
  const [dates, setDates] = useState<Two>({ actualDate: was?.actualDate ?? '', proposedDate: was?.proposedDate ?? '' });
  const [done, setDone] = useState(false);
  if (done) return <>{children(dates)}</>;
  const { actualDate, proposedDate } = dates;
  const late = !!actualDate && !!proposedDate && proposedDate >= actualDate;
  const field = (key: keyof Two, label: string) => (
    <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
      {label}
      <input type="date" className="input" required min="2000-01-01" max="2100-12-31" value={dates[key]} ref={key === 'actualDate' ? focusFirst : undefined}
        onChange={e => setDates(d => ({ ...d, [key]: e.target.value }))} />
    </label>
  );
  return (
    <Modal isOpen onClose={onClose} title={title} size="sm">
      {about && <p style={{ fontSize: 13, lineHeight: '19px', color: 'var(--text-secondary)', marginBottom: 14 }}>{about}<br />Step 1 of 2: its two dates. Then the person.</p>}
      <form onSubmit={e => { e.preventDefault(); if (actualDate && proposedDate && !late) setDone(true); }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
          {field('actualDate', 'Actual Date')}
          {field('proposedDate', 'Proposed Date')}
        </div>
        {late && <p role="alert" style={{ fontSize: 12, color: 'var(--color-danger)', marginBottom: 12 }}>The Proposed Date must be before the Actual Date.</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={!actualDate || !proposedDate || late}>Next</button>
        </div>
      </form>
    </Modal>
  );
}
