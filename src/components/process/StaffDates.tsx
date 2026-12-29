import type { ReactNode } from 'react';
import { countOffice, days, dmy, untilWords } from '../../domain/deadline';
import type { ClosingView, DeadlineView, HoldView, OfficeCalendar } from '../../types';

/** The one thing the person who does the work must know. Nothing when they hold it and all is normal. */
export function myNote(h: HoldView | null | undefined, c?: ClosingView | null): ReactNode {
  if (!h) return null;
  if (c?.filed?.mine && h.holding) return 'You filed it. Somebody else has to check it.';
  if (c?.filed) return `${c.filed.mine ? 'You' : c.filed.byName ?? 'Somebody who has left'} filed it. ${h.holderName ?? 'Somebody else'} checks it.`;
  if (c?.sentBack) return <><b className="dl-warn">Sent back:</b> {c.sentBack}</>;
  const held = h.holding ? null : `${h.holderName ?? 'Somebody else'} holds this now. `;
  if (!h.accepted) return held ? `${held}Press “I have it” to say that you do the work.` : <><b className="dl-warn">New for you.</b> Press “I have it”{h.answerBy ? ` ${untilWords(h.answerBy)}` : ''}.</>;
  if (c?.stopAsked) return `${c.stopAsked.byName ?? 'Somebody who has left'} asks to stop it. ${c.stopAsked.answererName ?? 'Nobody'} has not answered yet.`;
  if (h.ask) return `You asked for ${dmy(h.ask.day)}. ${h.ask.answererName ?? 'Your manager'} has not answered yet.`;
  if (h.refused) return <><b className="dl-warn">No more days.</b> {h.refused}</>;
  return held && `${held}You still do the work.`;
}

/** Both dates, large, in the panel of the person who does the work. */
export function StaffDates({ deadline: d, cal, done = false }: { deadline?: DeadlineView | null; cal: OfficeCalendar; done?: boolean }) {
  const { today } = cal;
  const left = (day: string) => { const n = countOffice(today, day, cal); return n ? `${days(n)} left` : 'Today'; };
  const ours = !d ? 'Your manager sets it' : !d.proposedDate ? 'Too near for one' : done ? '' : today > d.proposedDate ? 'Passed. File it as soon as you can.' : `${left(d.proposedDate)}. File by this day.`;
  const theirs = !d ? 'Your manager sets it' : done ? '' : today > d.actualDate ? 'Passed' : `${left(d.actualDate)}. The last day the government accepts it.`;
  return (
    <div className="dl-big">
      <div><p>Our Proposed Date</p><strong>{d?.proposedDate ? dmy(d.proposedDate) : d ? 'No room' : 'Not set'}</strong><p>{ours}</p></div>
      <div className="dl-big-gov"><p>Government: Actual Date</p><strong>{d ? dmy(d.actualDate) : 'Not set'}</strong><p>{theirs}</p></div>
    </div>
  );
}
