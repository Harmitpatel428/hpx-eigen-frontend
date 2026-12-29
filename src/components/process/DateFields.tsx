import { useId } from 'react';
import { actualError, checkDates, dmy, isOffice, lastOfficeDay, longDay, withActual, type DraftDates } from '../../domain/deadline';
import type { OfficeCalendar } from '../../types';

type Props = { value: DraftDates; onChange: (v: DraftDates) => void; cal: OfficeCalendar };

export function DateFields({ value: v, onChange, cal }: Props) {
  const id = useId();
  const { say, tone, room } = checkDates(v, cal);
  const typed = !!v.actualDate && !actualError(v.actualDate, cal);
  return (
    <>
      <div className="dl-two">
        <div className="dl-field dl-theirs">
          <label htmlFor={`${id}a`}>Government: Actual Date</label>
          <input id={`${id}a`} className="input" type="date" aria-describedby={`${id}an`} value={v.actualDate} onChange={e => onChange(withActual(v, e.target.value, cal))} />
          <small id={`${id}an`} className="dl-hint">{!typed ? 'Type it from the government paper' : `${longDay(v.actualDate)}${isOffice(v.actualDate, cal) ? '' : `. The office is closed. Last office day: ${dmy(lastOfficeDay(v.actualDate, cal))}`}`}</small>
        </div>
        <div className="dl-field dl-own">
          <label htmlFor={`${id}p`}>Our Proposed Date</label>
          <input id={`${id}p`} className="input" type="date" disabled={room !== 'fits'} aria-describedby={`${id}say`} value={v.proposedDate} onChange={e => onChange({ ...v, proposedDate: e.target.value })} />
          <small className="dl-hint">{v.proposedDate ? longDay(v.proposedDate) : ''}</small>
        </div>
      </div>
      {room === 'none' && (
        <div className="dl-field">
          <label htmlFor={`${id}n`}>Why is there no room?</label>
          <input id={`${id}n`} className="input" maxLength={300} placeholder="For example: the client came to us today" value={v.noRoomReason} onChange={e => onChange({ ...v, noRoomReason: e.target.value })} />
        </div>
      )}
      <div className="dl-field">
        <label htmlFor={`${id}s`}>Where did you read the Actual Date?</label>
        <input id={`${id}s`} className="input" maxLength={300} placeholder="Letter number and page, or the web page" value={v.source} onChange={e => onChange({ ...v, source: e.target.value })} />
      </div>
      <p id={`${id}say`} className="dl-say" data-tone={tone} role="status">{say}</p>
    </>
  );
}

const ALONE = 'No room for a Proposed Date. Assign this one by itself.';
/** One component of several, with its own two dates. */
export function DateRow({ name, value: v, onChange, cal }: Props & { name: string }) {
  const { say, tone, room } = checkDates(v, cal);
  const alone = room === 'none' || room === 'passed';
  return (
    <div className="dl-row">
      <div>
        <b style={{ fontWeight: 600 }}>{name}</b>
        <small className={`dl-hint${alone || tone === 'bad' ? ' dl-late' : ''}`} role="status">{!v.actualDate ? 'Type the Actual Date.' : alone ? ALONE : say}</small>
      </div>
      <label>Actual Date<input className="input" type="date" aria-label={`Actual Date of ${name}`} value={v.actualDate} onChange={e => onChange(withActual(v, e.target.value, cal))} /></label>
      <label>Proposed Date<input className="input" type="date" aria-label={`Proposed Date of ${name}`} disabled={room !== 'fits'} value={v.proposedDate} onChange={e => onChange({ ...v, proposedDate: e.target.value })} /></label>
      <label className="dl-src">Where did you read the Actual Date?<input className="input" aria-label={`Source for ${name}`} maxLength={300} value={v.source} onChange={e => onChange({ ...v, source: e.target.value })} /></label>
    </div>
  );
}
