import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/context/AuthContext';
import { formatCurrency } from '../../utils/crm';
import { daysLateText, dueText, itemKey, recordPath, subjectText, type ClientLineData, type LineDept, type OverdueItem } from '../../hooks/useClientLine';

const LIMIT = 5;
/** What each department's own "complete" endpoint asks for. */
const EDIT: Record<LineDept, string> = { Sales: 'lead:edit', Documentation: 'doc:edit', Process: 'process:activity:write' };

/** Follow-up days are Indian calendar days, as on the server. */
const dayFromNow = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(Date.now() + n * 86_400_000);

/** Overdue follow-ups, longest wait first. */
export const NeedsAttention: React.FC<{ data: ClientLineData; onDone: (item: OverdueItem, date?: string) => void }> = ({ data: { overdue, clients }, onDone }) => {
  const { permissions } = useAuth();
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = all ? overdue.items : overdue.items.slice(0, LIMIT);
  const beyond = overdue.total - overdue.items.length;

  const finish = (item: OverdueItem, date?: string) => {
    setAsking(null);
    setSaid(`The follow-up with ${item.name} is done.`);
    heading.current?.focus({ preventScroll: true }); // the row, and the button that had focus, are gone
    onDone(item, date);
  };

  return (
    <section aria-labelledby="needs-attention" className="attention">
      <div className="attention-head">
        <h2 id="needs-attention" ref={heading} tabIndex={-1} className="overview-title">Needs attention</h2>
        {overdue.total > 0 && <span>{overdue.total > rows.length ? `Oldest ${rows.length} of ${overdue.total.toLocaleString('en-IN')}` : `${overdue.total} overdue`}</span>}
      </div>
      <p role="status" className="sr-only">{said}</p>
      {rows.length === 0 ? <p className="attention-none">No overdue follow-ups</p> : (
        <ul>
          {rows.map(item => {
            const key = itemKey(item);
            const worth = clients.find(c => c.id === item.clientId)?.value;
            return (
              <li key={key} className="attention-item">
                <Link to={recordPath(item.dept, item.clientId, item.caseId)} className="attention-link">
                  <span className="attention-name">{item.name}</span>
                  <span className="attention-what">{item.dept}: {subjectText(item.subject)}{worth ? <span className="is-money">{formatCurrency(worth)}</span> : null}</span>
                </Link>
                {asking === key
                  ? <NextDate onPick={date => finish(item, date)} onCancel={() => setAsking(null)} />
                  : (
                    <>
                      <span className="attention-late"><span className="is-late">{daysLateText(item.daysLate)}</span><span>Due {dueText(item)}</span></span>
                      {permissions.can(EDIT[item.dept]) && (
                        <button type="button" className="btn btn-secondary" aria-label={`Mark Done: ${item.name}, ${subjectText(item.subject)}`} aria-expanded={item.needsDate ? false : undefined}
                          onClick={() => (item.needsDate ? setAsking(key) : finish(item))}>Mark Done</button>
                      )}
                    </>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      {overdue.items.length > LIMIT && (
        <button type="button" className="btn btn-secondary attention-more" aria-expanded={all} onClick={() => setAll(v => !v)}>
          {all ? `Show the oldest ${LIMIT}` : `Show ${beyond > 0 ? `the oldest ${overdue.items.length}` : `all ${overdue.items.length}`}`}
        </button>
      )}
    </section>
  );
};

/** A client in a follow-up stage always has a next date, so finishing one follow-up means planning the next. */
const NextDate: React.FC<{ onPick: (date: string) => void; onCancel: () => void }> = ({ onPick, onCancel }) => {
  const [date, setDate] = useState('');
  const first = useRef<HTMLButtonElement>(null);
  const tomorrow = dayFromNow(1);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  return (
    <form className="next-date" aria-label="Next follow-up" onKeyDown={e => { if (e.key === 'Escape') onCancel(); }}
      onSubmit={e => { e.preventDefault(); if (date >= tomorrow) onPick(date); }}>
      <span>Next follow-up</span>
      <button ref={first} type="button" className="btn btn-secondary" onClick={() => onPick(tomorrow)}>Tomorrow</button>
      <button type="button" className="btn btn-secondary" onClick={() => onPick(dayFromNow(7))}>In a week</button>
      <input type="date" aria-label="Another date" min={tomorrow} value={date} onChange={e => setDate(e.target.value)} />
      {date && <button type="submit" className="btn btn-primary" disabled={date < tomorrow}>Save</button>}
      <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
    </form>
  );
};
