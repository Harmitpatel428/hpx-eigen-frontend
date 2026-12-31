/** Small parts that the Process page and its lists share. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EmptyState } from '../EmptyState';
import { invalidateComponentData, processService, type ProcessSummary } from '../../services/process.service';
import { CASE_STATUS_META, onSaveError } from './caseStatus';

export function CaseBadge({ status }: { status: string }) {
  const m = CASE_STATUS_META[status] ?? CASE_STATUS_META.ACTIVE;
  return (
    <span style={{
      display: 'inline-block', padding: '2px 6px', borderRadius: 3,
      fontSize: 10, fontWeight: 600, background: m.bg, color: m.color,
      textTransform: 'uppercase', letterSpacing: '0.02em', whiteSpace: 'nowrap',
    }}>
      {m.label}
    </span>
  );
}

// One state for malformed, foreign, reassigned and failed links, so none of them reveals which it was.
export function Unavailable({ actionLabel, onAction }: { actionLabel: string; onAction: () => void }) {
  return (
    <div role="status" style={{ padding: 'var(--space-8) var(--space-6)' }}>
      <EmptyState title="This item is unavailable"
        action={<button type="button" className="btn btn-secondary" onClick={onAction}>{actionLabel}</button>}>
        It may have been reassigned, or you may not have access.
      </EmptyState>
    </div>
  );
}

/** "I have it": the work was given to this person, and now it is theirs. */
export function AcceptButton({ selectionId, label, small }: { selectionId: string; label?: string; small?: boolean }) {
  const qc = useQueryClient();
  const refresh = () => invalidateComponentData(qc);
  const mut = useMutation({ mutationFn: () => processService.acceptComponent(selectionId), onSuccess: refresh, onError: onSaveError(refresh) });
  return (
    <button type="button" className="btn btn-primary" style={small ? { height: 24, paddingInline: 10, fontSize: 12 } : undefined} aria-label={label} disabled={mut.isPending}
      onClick={e => { e.stopPropagation(); mut.mutate(); }}>I have it</button>
  );
}

export function LastDays({ of: r }: { of?: ProcessSummary }) {
  const t = r?.timeInProcess;
  return r && t ? <p className="sh-fig">Last 30 days: <b>{t.sampleCount ? `${t.medianDays} day${t.medianDays !== 1 ? 's' : ''}` : '—'}</b> typical time · <b>{r.completedInWindow}</b> completed · <b>{r.blockedCases}</b> blocked cases · <b>{r.blockedRequirements}</b> blocked requirements</p> : null;
}
