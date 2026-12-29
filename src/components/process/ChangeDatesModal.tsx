import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { ConfirmDates } from './ConfirmDates';
import { processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { actualError, days, dmy, longDay, proposedError, safetyDays, suggestProposed } from '../../domain/deadline';
import type { DeadlineView, HoldView, OfficeCalendar } from '../../types';

interface Props {
  selectionId: string;
  name: string;
  deadline: DeadlineView;
  cal: OfficeCalendar;
  /** Somebody asks for a later Proposed Date: saving a date is the yes. */
  ask?: HoldView['ask'];
  /** "Will not be filed". Absent while somebody already asks to stop it. */
  onStop?: () => void;
  onClose: () => void;
  /** The save was refused: what is on screen may be old. */
  onStale: () => void;
  /** In words, for a list that shows what was decided. */
  onDone: (words: string, now?: DeadlineView) => void;
}
type Said = { say: string; tone?: 'bad' | 'wait' | 'ok'; ok?: boolean };

export function ChangeDatesModal({ selectionId, name, deadline: d, cal, ask, onStop, onClose, onStale, onDone }: Props) {
  const id = useId();
  const noFit = !suggestProposed(d.actualDate, cal);
  const [which, setWhich] = useState<'proposed' | 'actual'>(noFit ? 'actual' : 'proposed');
  const [day, setDay] = useState('');
  const [after, setAfter] = useState(''); // our Proposed Date after the government moved its date
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const isActual = which === 'actual';
  const room = isActual && !!day && !actualError(day, cal) && day >= cal.today && !!suggestProposed(day, cal);

  const pick = (w: typeof which) => { setWhich(w); setDay(''); setAfter(''); };
  const typeDay = (v: string) => {
    setDay(v);
    if (!isActual) return;
    const fits = v && !actualError(v, cal) && v >= cal.today ? suggestProposed(v, cal) : null;
    // Our date stays while it still fits, so a later Actual Date never moves the work by itself.
    setAfter(!fits ? '' : d.proposedDate && !proposedError(d.proposedDate, v, cal) ? d.proposedDate : fits);
  };

  const { say, tone, ok }: Said = (() => {
    if (!isActual) {
      if (noFit) return { say: `No Proposed Date fits any more before ${dmy(d.actualDate)}. If the government moved its date, change the Actual Date.`, tone: 'wait' };
      if (!day) return { say: 'Choose the new date.' };
      if (day === d.proposedDate) return { say: 'This is the same date.' };
      const bad = proposedError(day, d.actualDate, cal);
      if (bad) return { say: bad, tone: 'bad' };
      const now = safetyDays(day, d.actualDate, cal);
      if (!d.proposedDate) return { say: `${days(now, 'safety day')} between the two dates.`, tone: 'ok', ok: true };
      const was = safetyDays(d.proposedDate, d.actualDate, cal);
      return now < was
        ? { say: `Moving to ${dmy(day)} spends ${was - now} of ${days(was, 'safety day')}. ${now} left.`, tone: 'wait', ok: true }
        : { say: `Moving to ${dmy(day)} adds ${days(now - was, 'safety day')}.`, tone: 'ok', ok: true };
    }
    if (!day) return { say: 'Type the new date from the government paper.' };
    const wrong = actualError(day, cal);
    if (wrong) return { say: wrong, tone: 'bad' };
    if (day === d.actualDate) return { say: 'This is the same date.' };
    if (day < cal.today) return { say: 'This day has passed. It is saved as Past Actual.', tone: 'bad', ok: true };
    if (!room) return { say: 'No room for a Proposed Date.', tone: 'wait', ok: true };
    const bad = proposedError(after, day, cal);
    return bad ? { say: bad, tone: 'bad' }
      : { say: `${day > d.actualDate ? 'Later' : 'Earlier'} than now. ${days(safetyDays(after, day, cal), 'safety day')} between the two dates.`, tone: 'ok', ok: true };
  })();

  const save = useMutation({
    mutationFn: () => processService.changeDates(selectionId, {
      version: d.version, reason: reason.trim(),
      ...(isActual ? { actualDate: day, proposedDate: after || null } : { proposedDate: day }),
    }),
    onSuccess: now => { const words = `${isActual ? 'Actual Date' : 'Proposed Date'} is now ${dmy(day)}`; toast.success(words); onDone(words, now); },
    onError: err => { toast.error(extractApiError(err).message); onStale(); },
  });

  const refuse = useMutation({
    mutationFn: () => processService.refuseMoreDays(selectionId, reason.trim()),
    onSuccess: () => { toast.success(`No more days for ${name}. The reason is shown to who asked.`); onDone(`no more days. ${reason.trim()}`); },
    onError: err => { toast.error(extractApiError(err).message); onStale(); },
  });
  const busy = save.isPending || refuse.isPending;

  return (
    <Modal isOpen onClose={onClose} title="Change a date" size="sm">
      <p className="dl-hint" style={{ margin: '0 0 12px' }}>{name}</p>
      {ask && (
        <div className="dl-say" data-tone="wait">
          <b style={{ fontWeight: 600 }}>{`${ask.byName ?? 'Somebody who has left'} asks for ${dmy(ask.day)}`}</b>{d.proposedDate ? ` instead of ${dmy(d.proposedDate)}` : ''}.<br />“{ask.reason}”<br />
          <button type="button" className="btn btn-secondary dl-small" style={{ marginTop: 8 }} onClick={() => { pick('proposed'); setDay(ask.day); }}>{`Use ${dmy(ask.day)}`}</button>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }} role="group" aria-label="Which date">
        {([['proposed', 'Proposed Date'], ['actual', 'Actual Date']] as const).map(([w, label]) => (
          <button key={w} type="button" className={`stage-pill${which === w ? ' stage-pill--active' : ''}`} aria-pressed={which === w} onClick={() => pick(w)}>{label}</button>
        ))}
      </div>
      <p style={{ fontSize: 13, marginBottom: 14, color: 'var(--text-secondary)' }}>
        Now <b style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{isActual ? dmy(d.actualDate) : d.proposedDate ? dmy(d.proposedDate) : 'No Proposed Date'}</b>
      </p>
      <div className="dl-field">
        <label htmlFor={`${id}n`}>{isActual ? 'Government: new Actual Date' : 'Our new Proposed Date'}</label>
        <input id={`${id}n`} className="input" type="date" disabled={!isActual && noFit} aria-describedby={`${id}say`} value={day} onChange={e => typeDay(e.target.value)} />
        <small className="dl-hint">{day && !(isActual && actualError(day, cal)) ? longDay(day) : ''}</small>
      </div>
      {isActual && (
        <div className="dl-field">
          <label htmlFor={`${id}p`}>Our Proposed Date after this change</label>
          <input id={`${id}p`} className="input" type="date" disabled={!room} aria-describedby={`${id}say`} value={after} onChange={e => setAfter(e.target.value)} />
          <small className="dl-hint">
            {!day ? 'Type the new Actual Date first' : !room ? 'No room for a Proposed Date'
              : after && `${longDay(after)}. ${after === d.proposedDate ? 'Not changed' : d.proposedDate ? `It was ${dmy(d.proposedDate)}` : 'New'}`}
          </small>
        </div>
      )}
      <div className="dl-field">
        <label htmlFor={`${id}w`}>{isActual ? 'What changed, and where did you read it?' : 'Reason'}</label>
        <textarea id={`${id}w`} className="input" rows={2} maxLength={300} style={{ height: 'auto', padding: '8px 12px' }} value={reason} onChange={e => setReason(e.target.value)} />
      </div>
      <p id={`${id}say`} className="dl-say" data-tone={tone} role="status">{say}</p>
      <div className="dl-foot">
        {onStop && <button type="button" className="btn btn-ghost" style={{ marginRight: 'auto' }} onClick={onStop}>Will not be filed</button>}
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        {ask && (
          <button type="button" className="btn btn-secondary" disabled={!reason.trim() || busy} onClick={() => refuse.mutate()}>
            <Busy on={refuse.isPending} say="Saving">Say no</Busy>
          </button>
        )}
        <button type="button" className="btn btn-primary" disabled={!ok || !reason.trim() || busy} onClick={() => isActual ? setAsking(true) : save.mutate()}>
          <Busy on={save.isPending} say="Saving">Save</Busy>
        </button>
      </div>
      {asking && <ConfirmDates items={[{ name, date: day, was: d.actualDate, source: reason.trim(), proposed: after || null }]} cal={cal} onBack={() => setAsking(false)} onYes={() => { setAsking(false); save.mutate(); }} />}
    </Modal>
  );
}
