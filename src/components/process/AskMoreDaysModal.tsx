import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { days, dmy, latestToAsk, proposedError, safetyDays } from '../../domain/deadline';
import type { DeadlineView, OfficeCalendar } from '../../types';

/** The person who does the work asks for a later Proposed Date. Only a day a manager could save. */
export function AskMoreDaysModal({ selectionId, name, deadline: d, cal, onClose, onStale, onDone }: {
  selectionId: string; name: string; deadline: DeadlineView & { proposedDate: string }; cal: OfficeCalendar;
  onClose: () => void; onStale: () => void; onDone: () => void;
}) {
  const id = useId();
  const [day, setDay] = useState('');
  const [reason, setReason] = useState('');
  const latest = latestToAsk(d, cal);
  const bad = !day ? null : day <= d.proposedDate ? `Choose a day after ${dmy(d.proposedDate)}, the present Proposed Date.` : proposedError(day, d.actualDate, cal);
  const send = useMutation({
    mutationFn: () => processService.askMoreDays(selectionId, day, reason.trim()),
    onSuccess: () => { toast.success(`You asked for ${dmy(day)}`); onDone(); },
    onError: err => { toast.error(extractApiError(err).message); onStale(); },
  });
  return (
    <Modal isOpen onClose={onClose} title="Ask for more days" size="sm">
      <p className="dl-hint" style={{ margin: '0 0 12px' }}>{name}</p>
      <div className="dl-field">
        <label htmlFor={`${id}d`}>Which day do you need?</label>
        <input id={`${id}d`} className="input" type="date" max={latest ?? undefined} aria-describedby={`${id}say`} value={day} onChange={e => setDay(e.target.value)} />
        <small className="dl-hint">{latest ? `Now ${dmy(d.proposedDate)}. The latest you can ask for is ${dmy(latest)}.` : ''}</small>
      </div>
      <div className="dl-field">
        <label htmlFor={`${id}w`}>Why?</label>
        <textarea id={`${id}w`} className="input" rows={3} maxLength={300} style={{ height: 'auto', padding: '8px 12px' }} value={reason} onChange={e => setReason(e.target.value)} />
      </div>
      <p id={`${id}say`} className="dl-say" data-tone={bad ? 'bad' : undefined} role="status">
        {bad ?? (day ? `${days(safetyDays(day, d.actualDate, cal), 'safety day')} would be left. Your manager answers.` : 'Choose the day, and say why.')}
      </p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!day || !!bad || !reason.trim() || send.isPending} onClick={() => send.mutate()}><Busy on={send.isPending} say="Sending">Send</Busy></button>
      </div>
    </Modal>
  );
}
