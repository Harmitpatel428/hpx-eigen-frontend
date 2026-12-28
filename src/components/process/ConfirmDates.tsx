import { Modal } from '../Modal';
import { countOffice, days, dmy, isOffice, longDay } from '../../domain/deadline';
import type { OfficeCalendar } from '../../types';

export interface DateToConfirm { name: string; date: string; source: string; proposed: string | null; was?: string }

/** The last look before an Actual Date counts. Nobody checks it afterwards, so it is said in words, with its distance and source. */
export function ConfirmDates({ items, cal, onBack, onYes }: { items: DateToConfirm[]; cal: OfficeCalendar; onBack: () => void; onYes: () => void }) {
  const many = items.length > 1;
  const far = (d: string) => d < cal.today ? 'This day has already passed' : d === cal.today ? 'This is today' : `${days(countOffice(cal.today, d, cal))} from today`;
  return (
    <Modal isOpen onClose={onBack} title={many ? 'Are these the government’s dates?' : 'Is this the government’s date?'} size="sm">
      {items.map((x, i) => (
        <div key={i} className="dl-sure">
          <p>{x.name}</p>
          <strong>{longDay(x.date)}</strong>
          <p className={x.date < cal.today ? 'dl-late' : undefined}>{far(x.date)}{isOffice(x.date, cal) ? '' : '. The office is closed that day'}</p>
          {x.was && <p>Before: {longDay(x.was)}</p>}
          <p>{`${x.was ? 'Reason' : 'Read in'}: ${x.source}`}</p>
          <p>{`Our Proposed Date: ${x.proposed ? dmy(x.proposed) : 'No room'}`}</p>
        </div>
      ))}
      <p className="dl-hint">{many ? 'These dates count' : 'It counts'} as soon as you save. Your name and the time are kept in the history.</p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn btn-ghost" onClick={onBack}>Go back</button>
        <button type="button" className="btn btn-primary" onClick={onYes}>Yes, this is right</button>
      </div>
    </Modal>
  );
}
