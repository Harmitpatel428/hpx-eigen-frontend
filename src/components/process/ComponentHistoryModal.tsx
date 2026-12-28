import { useQuery } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { LoadingRows } from '../EmptyState';
import { processKeys, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { dmy } from '../../domain/deadline';
import type { DeadlineHistoryLine } from '../../types';

const when = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const stop = (text: string) => `${text.trim().replace(/\.$/, '')}.`;
const datesOf = (l: DeadlineHistoryLine) => l.actualDate && l.source
  ? ` Actual Date ${dmy(l.actualDate)}, ${l.proposedDate ? `Proposed Date ${dmy(l.proposedDate)}` : `no room for a Proposed Date${l.noRoomReason ? `: ${stop(l.noRoomReason).slice(0, -1)}` : ''}`}. Source: ${stop(l.source)}`
  : '';

function words(l: DeadlineHistoryLine): string {
  const { before } = l;
  const reason = l.reason ? ` Reason: ${stop(l.reason)}` : '';
  if (l.kind === 'PROPOSED_CHANGED' && before)
    return `${before.proposedDate ? `changed the Proposed Date from ${dmy(before.proposedDate)} to` : 'set the Proposed Date to'} ${l.proposedDate ? dmy(l.proposedDate) : 'none'}.${reason}`;
  if (l.kind === 'ACTUAL_CHANGED' && before) {
    const ours = l.proposedDate === before.proposedDate ? '' : ` Proposed Date before ${before.proposedDate ? dmy(before.proposedDate) : 'none'}, now ${l.proposedDate ? dmy(l.proposedDate) : 'no room'}.`;
    return `changed the Actual Date from ${dmy(before.actualDate)} to ${dmy(l.actualDate!)}.${ours}${reason}`;
  }
  if (l.kind === 'GIVEN') return `gave it to ${l.toName ?? 'somebody who has left'}.${l.fromName ? ` Before: ${l.fromName}.` : ''}${datesOf(l)}`;
  return `set the dates.${datesOf(l)}`;
}

/** Everything that happened to the dates of one component. The database refuses to change or remove a line. */
export function ComponentHistoryModal({ selectionId, name, onClose }: { selectionId: string; name: string; onClose: () => void }) {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: processKeys.componentHistory(selectionId), queryFn: () => processService.componentHistory(selectionId) });
  return (
    <Modal isOpen onClose={onClose} title="History" size="md">
      <p className="dl-hint" style={{ margin: '0 0 8px' }}>{name}</p>
      {isLoading ? <LoadingRows rows={4} />
        : error ? (
          <div role="alert" className="dl-say" data-tone="bad">
            Could not load the history: {extractApiError(error).message}
            <div style={{ marginTop: 8 }}><button type="button" className="btn btn-secondary" onClick={() => void refetch()}>Try again</button></div>
          </div>
        ) : !data?.length ? <p className="dl-say">Nothing yet. The first line comes with the first date.</p>
        : <ul className="dl-hist">{data.map(l => <li key={l.id}><span>{when.format(new Date(l.at))}</span><span><b>{l.who ?? 'Somebody who has left'}</b> {words(l)}</span></li>)}</ul>}
      <p className="dl-hint" style={{ marginTop: 12 }}>Newest first. Nothing here can be changed or removed. A mistake is put right with a new line.</p>
    </Modal>
  );
}
