import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { ConfirmDates } from './ConfirmDates';
import { DateFields } from './DateFields';
import { processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { NO_DATES, checkDates, dmy, toNewDates } from '../../domain/deadline';
import type { DeadlineView, OfficeCalendar } from '../../types';

/** The first dates of a component whose case Process has not accepted: nobody can be chosen for the work yet. */
export function EnterDatesModal({ selectionId, name, cal, onClose, onStale, onDone }: {
  selectionId: string; name: string; cal: OfficeCalendar; onClose: () => void;
  /** The save was refused: what is on screen may be old. The window stays open. */
  onStale: () => void;
  onDone: (words: string, now: DeadlineView) => void;
}) {
  const [draft, setDraft] = useState(NO_DATES);
  const [asking, setAsking] = useState(false);
  const save = useMutation({
    mutationFn: () => processService.firstDates(selectionId, toNewDates(draft, cal)),
    onSuccess: ({ deadline }) => { const words = `Actual Date ${dmy(draft.actualDate)}`; toast.success(words); onDone(words, deadline); },
    onError: err => { toast.error(extractApiError(err).message); onStale(); },
  });
  return (
    <Modal isOpen onClose={onClose} title="Enter dates" footer={
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!checkDates(draft, cal).ready || save.isPending} onClick={() => setAsking(true)}><Busy on={save.isPending} say="Saving">Save</Busy></button>
      </div>
    }>
      <p className="dl-hint" style={{ margin: '0 0 12px' }}>{name}</p>
      <DateFields value={draft} onChange={setDraft} cal={cal} />
      <p className="dl-hint" style={{ margin: 0 }}>Process has not accepted this case yet. The person who does the work is chosen after that.</p>
      {asking && <ConfirmDates items={[{ name, date: draft.actualDate, source: draft.source.trim(), proposed: draft.proposedDate || null }]} cal={cal} onBack={() => setAsking(false)} onYes={() => { setAsking(false); save.mutate(); }} />}
    </Modal>
  );
}
