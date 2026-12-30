import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { LoadingRows } from '../EmptyState';
import { processKeys, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { DeadlineDates } from './DeadlineDates';
import { dmy } from '../../domain/deadline';
import type { ClosingView, DeadlineHistoryLine, DeadlineView, HoldView, OfficeCalendar } from '../../types';

const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const stop = (text: string) => `${text.trim().replace(/\.$/, '')}.`;
const datesOf = (l: DeadlineHistoryLine) => l.actualDate && l.source
  ? ` Actual Date ${dmy(l.actualDate)}, ${l.proposedDate ? `Proposed Date ${dmy(l.proposedDate)}` : `no room for a Proposed Date${l.noRoomReason ? `: ${stop(l.noRoomReason).slice(0, -1)}` : ''}`}. Source: ${stop(l.source)}`
  : '';

/** Nobody pressed these: the subject of the sentence is the Holder. */
function holderWords(l: DeadlineHistoryLine): string {
  const [from, to] = [l.fromName, l.toName];
  if (!to) return `${from ?? ''} does not have to act on it any more.`.trimStart();
  const why = { NO_ANSWER: ` ${from} did not answer in time.`, DAY: ' The day came for it.', THIRD_ANSWER: ' Three answers in a row brought no new paper.', ACT: l.who ? ` ${l.who} acted on it.` : '' }[l.why ?? ''] ?? '';
  return `${from ? `changed from ${from} to ${to}.` : `is ${to}.`}${why}`;
}

export function words(l: DeadlineHistoryLine): ReactNode {
  const { before } = l;
  const reason = l.reason ? ` Reason: ${stop(l.reason)}` : '';
  if (l.kind === 'PROPOSED_CHANGED' && before)
    return `${before.proposedDate ? `changed the Proposed Date from ${dmy(before.proposedDate)} to` : 'set the Proposed Date to'} ${l.proposedDate ? dmy(l.proposedDate) : 'none'}.${reason}`;
  if (l.kind === 'ACTUAL_CHANGED' && before) {
    const ours = l.proposedDate === before.proposedDate ? '' : ` Proposed Date before ${before.proposedDate ? dmy(before.proposedDate) : 'none'}, now ${l.proposedDate ? dmy(l.proposedDate) : 'no room'}.`;
    return `changed the Actual Date from ${dmy(before.actualDate)} to ${dmy(l.actualDate!)}.${ours}${reason}`;
  }
  if (l.kind === 'HOLDER_CHANGED') return holderWords(l);
  if (l.kind === 'ACCEPTED') return 'pressed “I have it”.';
  if (l.kind === 'NEXT_STEP') return `next step: ${l.text}, on ${dmy(l.day!)}.`;
  if (l.kind === 'DAYS_ASKED') return `asked for ${dmy(l.day!)} as Proposed Date.${reason}`;
  if (l.kind === 'DAYS_REFUSED') return `said no to ${dmy(l.day!)}.${reason}`;
  if (l.kind === 'FILED') {
    const proof = l.filingId ? <button type="button" className="dl-link" style={{ color: 'var(--text-primary)' }} onClick={() => window.open(`/documents/process-file/${encodeURIComponent(l.filingId!)}/preview`, '_blank', 'noopener')}>{l.file}</button> : l.file;
    return <>{`filed it: number ${l.number}, dated ${dmy(l.filedOn!)}, proof `}{proof}.</>;
  }
  if (l.kind === 'CHECKED') return `checked number ${l.number} on the government site: right. ${l.late ? 'Completed late' : 'Completed'}.`;
  if (l.kind === 'SENT_BACK') return `sent the filing back. Number ${l.number}. Wrong: ${stop(l.reason ?? '')}`;
  if (l.kind === 'STOP_ASKED') return `asked to stop it.${reason}`;
  if (l.kind === 'STOP_AGREED') return `agreed to stop it.${reason}`;
  if (l.kind === 'STOP_REFUSED') return `did not agree to stop it.${reason}`;
  if (l.kind === 'NEW_ROUND') return `started round ${l.round}.${datesOf(l)}`;
  if (l.kind === 'GIVEN') return `gave it to ${l.toName ?? 'somebody who has left'}.${l.fromName ? ` Before: ${l.fromName}.` : ''}${datesOf(l)}`;
  return `set the dates.${datesOf(l)}`;
}

/** Everything that happened to the dates of one component. The database refuses to change or remove a line. */
export function ComponentHistoryModal({ selectionId, name, now, onClose }: {
  selectionId: string; name: string; onClose: () => void;
  /** How it stands today, above the lines. */
  now?: { deadline?: DeadlineView | null; cal: OfficeCalendar; holder?: HoldView | null; assigneeName: string | null; done: boolean; closing?: ClosingView | null };
}) {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: processKeys.componentHistory(selectionId), queryFn: () => processService.componentHistory(selectionId) });
  return (
    <Modal isOpen onClose={onClose} title="History" size="wide">
      <p className="dl-hint" style={{ margin: '0 0 8px' }}>{name}</p>
      {now && (
        <div className="dl-now" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border-medium)' }}>
          <DeadlineDates deadline={now.deadline} cal={now.cal} done={now.done} closing={now.closing} />
          <p className="dl-hint" style={{ fontSize: 13 }}>{[now.holder?.holderName ? `Held by ${now.holder.holderName}` : 'Nobody needs to act', now.assigneeName && `${now.assigneeName} ${now.done || now.closing?.stopped ? 'did' : 'does'} the work`].filter(Boolean).join('. ')}.</p>
        </div>
      )}
      {isLoading ? <LoadingRows rows={4} />
        : error ? (
          <div role="alert" className="dl-say" data-tone="bad">
            Could not load the history: {extractApiError(error).message}
            <div style={{ marginTop: 8 }}><button type="button" className="btn btn-secondary" onClick={() => void refetch()}>Try again</button></div>
          </div>
        ) : !data?.length ? <p className="dl-say">Nothing yet. The first line comes with the first date.</p>
        : <ul className="dl-hist">{data.map(l => <li key={l.id}><span>{when.format(new Date(l.at))}</span><span><b>{l.kind === 'HOLDER_CHANGED' ? 'Holder' : l.who ?? 'Somebody who has left'}</b> {words(l)}</span></li>)}</ul>}
      <p className="dl-hint" style={{ marginTop: 12 }}>Newest first. Nothing here can be changed or removed. A mistake is put right with a new line.</p>
    </Modal>
  );
}
