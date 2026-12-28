import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { extractApiError } from '../utils/extractApiError';

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center" style={{ padding: 'var(--space-8) var(--space-6)', gap: 'var(--space-2)' }}>
      <span style={{ color: 'var(--text-tertiary)' }}>{icon ?? <Inbox size={28} aria-hidden="true" />}</span>
      <h3 className="type-ui" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{title}</h3>
      {children && <p className="type-body" style={{ color: 'var(--text-secondary)', maxWidth: 480 }}>{children}</p>}
      {action && <div style={{ marginTop: 'var(--space-2)' }}>{action}</div>}
    </div>
  );
}

/** Grey rows in the shape of the real ones. They come after 0.2 seconds: a quick answer shows nothing in between. */
export function LoadingRows({ rows = 3, height }: { rows?: number; /** Of the real rows, so that nothing jumps. */ height?: number }) {
  return (
    <div role="status" aria-label="Loading" className="sk-rows">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={height ? { minHeight: height } : undefined}>
          <span className="sk sk-dot" />
          <span className="sk-lines"><span className="sk" style={{ width: SHAPES[i % 4] }} /><span className="sk" style={{ width: SHAPES[i % 4] - 50 }} /></span>
          <span className="sk" style={{ width: 70 }} />
        </div>
      ))}
    </div>
  );
}
const SHAPES = [150, 190, 130, 170];

/** Instead of a list that could not be read, which must not look like an empty one. */
export function NotLoaded({ what, again, error }: { /** As in "These cases didn’t load". */ what: string; again: () => void; /** When the server refused, its reason stands instead of the connection. */ error?: unknown }) {
  const { status, message } = extractApiError(error);
  return (
    <div className="not-loaded" role="alert">
      <h3>These {what} didn’t load</h3>
      <p>{status ? message : 'Please refresh, or check your connection.'}</p>
      <button type="button" className="btn btn-secondary" onClick={again}>Try again</button>
    </div>
  );
}
