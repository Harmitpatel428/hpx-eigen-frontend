import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { deadlineState, dmy, lastStepDay, nextOfficeDay } from '../../domain/deadline';
import type { DeadlineView, OfficeCalendar } from '../../types';

/** What happens next, and on which day. The server refuses any other day. */
export function NextStepForm({ selectionId, deadline, cal, own = false, onDone, onStale }: {
  selectionId: string; deadline?: DeadlineView | null; cal: OfficeCalendar; /** In the panel of the person who does the work. */ own?: boolean; onDone: (text: string, day: string) => void; onStale: () => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [day, setDay] = useState(() => nextOfficeDay(cal));
  const last = lastStepDay(deadline, cal);
  const save = useMutation({
    mutationFn: () => processService.nextStep(selectionId, text.trim(), day),
    onSuccess: () => onDone(text.trim(), day),
    onError: err => { toast.error(extractApiError(err).message); onStale(); },
  });
  return (
    <form className="dl-ans" onSubmit={e => { e.preventDefault(); if (text.trim() && day && !save.isPending) save.mutate(); }}>
      <div className="dl-field"><label htmlFor={`${id}t`}>What happens next?</label>
        <input id={`${id}t`} className="input" autoFocus={!own} required maxLength={200} placeholder="For example: phone the client for the light bill" value={text} onChange={e => setText(e.target.value)} /></div>
      <div className="dl-field dl-ans-day"><label htmlFor={`${id}d`}>On which day</label>
        <input id={`${id}d`} className="input" type="date" required min={cal.today} max={last} value={day} onChange={e => setDay(e.target.value)} /></div>
      <button type="submit" className={`btn btn-${own ? 'secondary' : 'primary'}`} style={{ height: 40 }} disabled={save.isPending}><Busy on={save.isPending} say="Saving">Save</Busy></button>
      <p className="dl-hint">{deadlineState(deadline ?? undefined, cal) === 'NOT_DUE' ? `Any day up to ${dmy(last)}, when it becomes Due soon` : 'Today or the next office day'}.{!own && ' The line comes back then, until it is finished.'}</p>
    </form>
  );
}
