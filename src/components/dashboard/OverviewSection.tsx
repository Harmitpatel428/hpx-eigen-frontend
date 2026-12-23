import React from 'react';
import { Link } from 'react-router-dom';
import { KpiCard, type KpiCardProps } from './KpiCard';

/** Set on the first section a user sees: it carries the greeting and the attention list. */
export interface OverviewSectionSlots {
  greeting?: string;
  attention?: React.ReactNode;
}

/** `wholePage`: nothing else on the page has data, so do not promise that the rest works. */
export const LoadError: React.FC<{ what: string; wholePage?: boolean; onRetry: () => void }> = ({ what, wholePage, onRetry }) => (
  <div role="alert" className="rounded-2xl p-6" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)', backgroundColor: 'var(--color-danger-tint)' }}>
    <p className="type-ui" style={{ color: 'var(--color-danger)' }}>We could not load {what}.{!wholePage && ' The rest of the page still works.'}</p>
    <button type="button" className="btn btn-secondary" onClick={onRetry}>Retry</button>
  </div>
);

interface Props extends OverviewSectionSlots {
  title: string;
  /** Follows the greeting once the figures are in. */
  headline?: React.ReactNode;
  query: { isPending: boolean; isError: boolean; refetch: () => unknown };
  cards: KpiCardProps[];
  /** One line that qualifies the cards, straight under them. */
  note?: { text: string; to: string; color: string } | false;
  children?: React.ReactNode;
}

/** One department's figures. Loads and fails on its own, so it can never blank the page. */
export const OverviewSection: React.FC<Props> = ({ title, greeting, headline, query, cards, note, attention, children }) => (
  <section aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-8)' }}>
    {greeting
      ? <h1 className="overview-headline">{greeting}. {headline}</h1>
      : <h2 className="type-subtitle">{title}</h2>}
    {query.isError ? (
      <LoadError what={`the ${title} figures`} onRetry={() => { void query.refetch(); }} />
    ) : (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy={query.isPending}>
        {query.isPending
          ? [0, 1, 2, 3].map(i => <div key={i} className="h-32 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />)
          : cards.map(card => <KpiCard key={card.title} {...card} />)}
      </div>
    )}
    {note && <p className="type-ui"><Link to={note.to} style={{ color: note.color }}>{note.text}</Link></p>}
    {attention}
    {children}
  </section>
);
