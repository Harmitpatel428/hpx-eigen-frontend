import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/context/AuthContext';
import { leadActivityService } from '../../services/lead-activity.service';
import { documentationService } from '../../services/documentation.service';
import { processService } from '../../services/process.service';
import { formatDateDMY } from '../../utils/crm';
import { LoadError } from './OverviewSection';

const LIMIT = 5;

interface Item { key: string; dept: string; name: string; subject: string; due: string; dateOnly: boolean; to?: string; onOpen?: () => void }
interface Feed { items: Item[]; total: number }

type Named = { company?: string | null; firstName?: string | null; lastName?: string | null } | null | undefined;
const nameOf = (l: Named, fallback?: string | null) =>
  l?.company?.trim() || [l?.firstName, l?.lastName].filter(Boolean).join(' ') || fallback || 'Unnamed record';

/** The Sales Activities page opens on its remembered tab; land on the one this row came from. */
const rememberOverdueTab = () => { try { localStorage.setItem('hpx-activities-tab', 'OVERDUE'); } catch { /* storage unavailable */ } };

/**
 * The oldest overdue follow-ups across the departments the user works in. Each feed is the department's own
 * Overdue list (server-scoped, oldest first), so the oldest five of the merged first pages are the true oldest.
 */
export const NeedsAttention: React.FC = () => {
  const { permissions } = useAuth();
  const canSales = permissions.can('lead:view');
  const canDocs = permissions.can('doc:view');
  const canProcess = permissions.can('process:view');
  const processViewAll = permissions.can('process:case:view-all');

  const sales = useQuery({
    queryKey: ['lead-activities', 'overview-overdue'], enabled: canSales,
    queryFn: async (): Promise<Feed> => {
      const r = await leadActivityService.findAll('OVERDUE', 1, LIMIT);
      return { total: r.total, items: r.data.map(a => ({
        key: `s${a.id}`, dept: 'Sales', name: nameOf(a.lead), subject: a.subject, due: a.scheduledAt!, dateOnly: true,
        to: '/activities', onOpen: rememberOverdueTab,
      })) };
    },
  });
  const docs = useQuery({
    queryKey: ['doc-activities', 'overview-overdue'], enabled: canDocs,
    queryFn: async (): Promise<Feed> => {
      const r = await documentationService.listActivities('OVERDUE', 1, LIMIT);
      return { total: r.total, items: r.data.map(a => ({
        key: `d${a.id}`, dept: 'Documentation', name: nameOf(a.case?.lead, a.case?.caseNumber), subject: a.subject,
        due: a.scheduledAt!, dateOnly: true, to: `/documentation?caseId=${a.caseId}`,
      })) };
    },
  });
  const process = useQuery({
    queryKey: ['process-activities-global', 'overview-overdue'], enabled: canProcess,
    queryFn: async (): Promise<Feed> => {
      const r = await processService.listGlobalActivities('OVERDUE', LIMIT);
      return { total: r.total, items: r.data.map(a => ({
        key: `p${a.id}`, dept: 'Process', name: nameOf(a.case?.lead, a.case?.caseNumber), subject: a.subject,
        due: a.scheduledAt!, dateOnly: false,
        // Only full-queue users can open a case on the Process page.
        to: processViewAll && a.case ? `/process?caseId=${a.case.id}` : undefined,
      })) };
    },
  });

  const feeds = [
    { name: 'Sales', on: canSales, q: sales }, { name: 'Documentation', on: canDocs, q: docs }, { name: 'Process', on: canProcess, q: process },
  ].filter(f => f.on);
  if (feeds.length === 0) return null;

  const failed = feeds.filter(f => f.q.isError);
  const pending = feeds.some(f => f.q.isPending);
  const total = feeds.reduce((n, f) => n + (f.q.data?.total ?? 0), 0);
  const items = feeds.flatMap(f => f.q.data?.items ?? [])
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due)).slice(0, LIMIT);

  return (
    <section aria-label="Needs attention" aria-busy={pending}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 'var(--space-4)' }}>
        <h2 className="type-subtitle">Needs attention</h2>
        {!pending && total > 0 && (
          <span className="type-ui" style={{ color: 'var(--text-tertiary)' }}>
            {total > items.length ? `Oldest ${items.length} of ${total} overdue follow-ups` : `${total} overdue ${total === 1 ? 'follow-up' : 'follow-ups'}`}
          </span>
        )}
      </div>
      {pending ? (
        <div className="h-48 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
      ) : (
        <>
          {items.length > 0 && (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: '1px solid var(--border-light)' }}>
              {items.map(item => <li key={item.key} style={{ borderBottom: '1px solid var(--border-light)' }}><Row item={item} /></li>)}
            </ul>
          )}
          {items.length === 0 && failed.length === 0 && <p className="type-ui">No overdue follow-ups.</p>}
          {failed.length > 0 && (
            <div style={{ marginTop: items.length ? 'var(--space-4)' : 0 }}>
              <LoadError what={`overdue follow-ups for ${failed.map(f => f.name).join(' and ')}`} onRetry={() => failed.forEach(f => { void f.q.refetch(); })} />
            </div>
          )}
        </>
      )}
    </section>
  );
};

const rowStyle: React.CSSProperties = {
  display: 'flex', flexWrap: 'wrap', gap: '4px 16px', justifyContent: 'space-between', alignItems: 'baseline',
  padding: '12px 4px', textDecoration: 'none', color: 'inherit',
};

const Row: React.FC<{ item: Item }> = ({ item }) => {
  const body = (
    <>
      <span style={{ minWidth: 0, flex: '1 1 200px', overflowWrap: 'anywhere' }}>
        <span className="type-ui" style={{ color: 'var(--text-primary)' }}>{item.name}</span>
        <span style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary)' }}>{item.dept}: {item.subject}</span>
      </span>
      <span style={{ fontSize: 13, color: 'var(--color-danger)', fontVariantNumeric: 'tabular-nums' }}>Due {formatDateDMY(item.due, { utc: item.dateOnly })}</span>
    </>
  );
  return item.to
    ? <Link to={item.to} onClick={item.onOpen} className="attention-row" style={rowStyle}>{body}</Link>
    : <div style={rowStyle}>{body}</div>;
};
