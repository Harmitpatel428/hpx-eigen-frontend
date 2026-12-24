import React from 'react';

/** `wholePage`: nothing else on the page has data, so do not promise that the rest works. */
export const LoadError: React.FC<{ what: string; wholePage?: boolean; onRetry: () => void }> = ({ what, wholePage, onRetry }) => (
  <div role="alert" className="rounded-2xl p-6" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-4)', backgroundColor: 'var(--color-danger-tint)' }}>
    <p className="type-ui" style={{ color: 'var(--color-danger)' }}>We could not load {what}.{!wholePage && ' The rest of the page still works.'}</p>
    <button type="button" className="btn btn-secondary" onClick={onRetry}>Retry</button>
  </div>
);
