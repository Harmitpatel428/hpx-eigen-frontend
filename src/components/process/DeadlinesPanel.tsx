import './deadlines.css';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Busy } from '../../loading/Busy';
import { LoadingRows, NotLoaded } from '../EmptyState';
import { toast } from '../notifications/notify';
import { AssignComponentModal } from './AssignComponentModal';
import { ChangeDatesModal } from './ChangeDatesModal';
import { ClosingWindow, type ClosingStep } from './ClosingWindow';
import { ComponentHistoryModal } from './ComponentHistoryModal';
import { DeadlineDates, stateWords } from './DeadlineDates';
import { EnterDatesModal } from './EnterDatesModal';
import { NextStepForm } from './NextStepForm';
import { COMPONENT_STATUS } from './componentStatus';
import { invalidateComponentData, processKeys, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { displayName } from '../../utils/crm';
import { deadlineState, dmy, isOver } from '../../domain/deadline';
import type { DeadlineLine, DeadlineList, DeadlineListName, DeadlineView } from '../../types';

const LISTS: [DeadlineListName, string][] = [['decide', 'Decide today'], ['soon', 'Coming up'], ['undated', 'Undated'], ['closed', 'Closed']];
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const stop = (text: string) => `${text.trim().replace(/\.$/, '')}.`;
const client = (l: DeadlineLine) => l.companyName || l.clientName || 'Company not set';

/** Who does the work and how far it is. The dates line below says the rest. */
function why(l: DeadlineLine, today: string): string {
  const h = l.holder, c = l.closing, does = l.assignee?.name ?? null;
  const held = h?.holderName ? `Held by ${h.holding ? 'you' : h.holderName}.` : 'Nobody needs to act.';
  if (!h) return held;
  if (c?.filed?.mine && h.holding) return 'You filed it. Somebody else has to check it.';
  if (c?.filed) return `${held} ${c.filed.byName ?? 'Somebody who has left'} filed it.${c.due ? ` The check is due ${c.due <= today ? 'today' : `by ${dmy(c.due)}`}.` : ''}`;
  if (c?.stopAsked) return `${held} ${c.stopAsked.byName ?? 'Somebody who has left'} asks to stop it. ${c.stopAsked.reason ?? ''}`;
  if (h.ask) return `${held} ${h.ask.byName ?? 'Somebody who has left'} asks for ${dmy(h.ask.day)}${l.deadline?.proposedDate ? ` instead of ${dmy(l.deadline.proposedDate)}` : ''}. ${h.ask.reason}`;
  if (c?.sentBack) return [held, does && !h.byAssignee && `${does} does the work.`, `The filing was sent back: ${c.sentBack}`].filter(Boolean).join(' ');
  return [
    held,
    !l.inProcess ? 'Process has not accepted the case yet.' : !does ? 'Nobody does the work yet.' : !h.byAssignee && `${does} does the work.`,
    l.state === 'PAST_ACTUAL' && 'No filing is recorded.',
    l.processStatus === 'NOT_STARTED' && 'Not started.',
    l.total > 0 && (l.received === l.total ? 'All papers are here.' : `${l.received} of ${l.total} paper${l.total === 1 ? '' : 's'}.`),
    does && (l.assignee!.silentSince ? `${does} has not answered since ${dmy(l.assignee!.silentSince)}.` : !h.accepted && `${does} has not pressed “I have it” yet.`),
    l.deadline && !l.deadline.proposedDate && l.noRoomReason && `No room: ${stop(l.noRoomReason)}`,
    l.closedDay && 'The office is closed on the Proposed Date: move it.',
    l.deadline && !l.yearConfirmed && `The holidays of ${l.deadline.actualDate.slice(0, 4)} are not confirmed yet.`,
  ].filter(Boolean).join(' ');
}

function decided({ decision: d, holder }: DeadlineLine): string {
  if (d?.kind === 'NEXT_STEP') return `${d.text}, on ${dmy(d.day!)}`;
  if (d?.kind === 'GIVEN') return `given to ${d.toName ?? 'somebody who has left'}`;
  if (d?.kind === 'DATED') return `Actual Date ${dmy(d.actualDate!)}`;
  if (d?.kind === 'PROPOSED_CHANGED' && d.proposedDate) return `Proposed Date moved to ${dmy(d.proposedDate)}`;
  if (d?.kind === 'ACTUAL_CHANGED') return `Actual Date is now ${dmy(d.actualDate!)}`;
  if (d?.kind === 'DAYS_REFUSED') return `no more days. ${d.text}`;
  if (d?.kind === 'FILED') return `filed, number ${d.number}. ${holder?.holderName ?? 'Somebody else'} checks it`;
  if (d?.kind === 'SENT_BACK') return `sent back. ${d.text}`;
  if (d?.kind === 'STOP_REFUSED') return `kept open. ${d.text}`;
  if (d?.kind === 'NEW_ROUND') return `new round, Actual Date ${dmy(d.actualDate!)}`;
  if (d?.kind === 'ACCEPTED') return `${d.who ?? 'the person who does the work'} has it`;
  return 'somebody worked on it today';
}

/** Lines keep the place they first had, so nothing moves under the hand. `keep`: one decided here stays, with what was saved, also when the list drops it. */
function keepPlaces(before: DeadlineLine[], now: DeadlineLine[], keep: (l: DeadlineLine) => DeadlineLine[]): DeadlineLine[] {
  const fresh = new Map(now.map(l => [l.selectionId, l]));
  const kept = before.flatMap(l => fresh.get(l.selectionId) ?? keep(l));
  const known = new Set(kept.map(l => l.selectionId));
  return [...kept, ...now.filter(l => !known.has(l.selectionId))];
}

type Open = { what: 'assign' | 'dates' | 'change' | 'history' | ClosingStep; line: DeadlineLine };

/** The list of the day: what needs a decision, what comes, what has no date, what is finished. */
export function DeadlinesPanel({ canAssign, documentation, onOpenCase }: { canAssign: boolean; /** Sees every Documentation case too. */ documentation: boolean; onOpenCase: (caseId: string) => void }) {
  const qc = useQueryClient();
  const [list, setList] = useState<DeadlineListName>('decide');
  const [page, setPage] = useState(1);
  const [stepOf, setStepOf] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [here, setHere] = useState<Record<string, { words: string; saved?: Partial<DeadlineLine>; seen?: DeadlineList }>>({}); // decided during this visit, and the list it was decided on
  const [shown, setShown] = useState<{ data: DeadlineList; key: string; lines: DeadlineLine[] } | null>(null);
  const { data, isError, error, refetch } = useQuery({
    queryKey: processKeys.deadlines(list, page), queryFn: () => processService.deadlineList(list, page), staleTime: 15_000, placeholderData: before => before,
    refetchInterval: 300_000, // at 13:00 and 16:00 the next person may close it
  });
  const key = `${list}${page}`;
  if (data && (shown?.data !== data || shown.key !== key)) setShown({ data, key, lines: list === 'decide' && shown?.key === key ? keepPlaces(shown.lines, data.lines, l => { const h = here[l.selectionId]; return h?.seen?.day === data.day ? [{ ...l, ...h.saved }] : []; }) : data.lines });

  const refresh = () => { void invalidateComponentData(qc); };
  const done = (l: DeadlineLine, words: string, saved?: Partial<DeadlineLine>) => { setHere(h => ({ ...h, [l.selectionId]: { words, saved, seen: data } })); setStepOf(null); setOpen(null); refresh(); };
  const close = useMutation({
    mutationFn: (d: DeadlineList) => processService.closeDeadlineList(d.day, d.counts.decide),
    onSuccess: () => { toast.success('Today’s list is closed'); refresh(); },
    onError: err => { toast.error(extractApiError(err).message); refresh(); },
  });
  const go = (l: DeadlineListName, p = 1) => { setList(l); setPage(p); setStepOf(null); };

  if (isError && !data) return <NotLoaded what="deadlines" error={error} again={() => void refetch()} />;
  if (!data || !shown) return <LoadingRows rows={6} height={60} />;
  const cal = data.calendar;
  const dated = (deadline: DeadlineView) => ({ deadline, state: deadlineState(deadline, cal), closedDay: false });

  /** What was decided here, until the list says otherwise: a new request opens the line again, and so does a new day. */
  const said = (id: string) => {
    const h = here[id], fresh = data.lines.find(l => l.selectionId === id);
    return h && h.seen?.day === data.day && (h.seen === data || !fresh || fresh.decided) ? h.words : null;
  };

  const row = (l: DeadlineLine) => {
    const isDone = isOver(l.state), id = l.selectionId, called = `${l.componentName}, ${client(l)}`;
    const words = said(id) ?? (list === 'decide' && l.decided ? decided(l) : null);
    const [label, tone] = stateWords(l.state, l.closing);
    const reach = l.inProcess || documentation;
    const button = (text: string, kind: string, press: () => void, more: object = {}) => <button key={text} type="button" className={`btn btn-${kind} dl-small`} aria-label={`${text}: ${called}`} onClick={press} {...more}>{text}</button>;
    const show = (what: Open['what']) => () => setOpen({ what, line: l });
    const step = (text: string, kind: string) => button(text, kind, () => setStepOf(stepOf === id ? null : id), { 'aria-expanded': stepOf === id });
    // A check or an answer waits for one person, whatever else they may do.
    const turn = l.closing?.filed ? (l.holder?.holding && !l.closing.filed.mine ? 'check' : 'other') : l.closing?.stopAsked ? (l.closing.stopAsked.myTurn ? 'agree' : 'other') : null;
    const must = turn === 'agree' || !!l.holder?.ask, late = l.state === 'PAST_ACTUAL';
    const main = turn === 'check' ? button('Check filing', 'primary', show('check')) : turn === 'agree' ? button('Answer request', 'primary', show('agree'))
      : turn || !canAssign ? null
      : l.holder?.ask ? button('Answer request', 'primary', show('change'))
      : !l.deadline ? button('Enter date', 'primary', show(l.inProcess ? 'assign' : 'dates'))
      : l.closedDay || (!l.inProcess && !late) ? button('Change dates', 'primary', show('change'))
      : late || (l.total > 0 && l.received === l.total) ? button('Enter filing', 'primary', show('file'))
      : button('Give to…', 'primary', show('assign'));
    // Not in Process yet, but it may have been filed all the same.
    const early = canAssign && !turn && !l.holder?.ask && !l.inProcess && !!l.deadline && !late && button('Enter filing', 'ghost', show('file'));
    const acts = isDone ? canAssign && (reach || l.reopens) && !!l.closing?.round && button('New date', 'ghost', show('round'))
      : !reach ? null
      : words ? turn && turn !== 'other' && !said(id) ? main : (l.decision?.kind === 'NEXT_STEP' || said(id)) && !must && step('Change', 'ghost')
      : list === 'soon' && !turn ? canAssign && <>{button('Change dates', 'ghost', show('change'))}{l.inProcess && button(l.assignee ? 'Reassign' : 'Assign', 'ghost', show('assign'))}{early}</>
      : <>{main}{!must && step('Next step', main ? 'secondary' : 'primary')}{early}{canAssign && !turn && (late || !l.deadline) && !l.holder?.ask && button('Stop', 'ghost', show('stop'))}</>;
    return (
      <li key={id}>
        <div className="dl-line">
          <div className={`dl-state dl-${tone}`}>{label}</div>
          <div>
            <div className="dl-what">
              <button type="button" aria-label={`History of ${l.componentName}`} onClick={show('history')}>{l.componentName}</button>
              <span> · <button type="button" onClick={() => onOpenCase(l.caseId)}>{client(l)}</button></span>
            </div>
            <p className="dl-why">{why(l, cal.today)}</p>
          </div>
          <div className="dl-acts">{acts}</div>
        </div>
        {words && <p className="dl-done">Decided: {words}</p>}
        {stepOf === id && <NextStepForm selectionId={id} deadline={l.deadline} cal={cal} onStale={refresh} onDone={(text, day) => { toast.success(`Next step saved for ${dmy(day)}`); done(l, `${text}, on ${dmy(day)}`); }} />}
        <DeadlineDates deadline={l.deadline} cal={cal} done={l.state === 'COMPLETED'} closing={l.closing} bare />
      </li>
    );
  };

  const { counts, closed } = data, left = counts.decide - data.decided;
  const watched = `${counts.open} open component${counts.open === 1 ? ' is' : 's are'} being watched.`;
  const finished = !!closed && left === 0 && data.complete;
  const until = data.then ? ` by ${data.then.at}. After that it goes to ${data.then.name}.` : '.';
  const say = left === 0 ? (counts.decide ? 'Every line has a decision for today.' : watched)
    : closed ? `${closed.mine ? 'You' : closed.by ?? 'Somebody who has left'} closed the list at ${clock.format(new Date(closed.at))}, but something new came in.`
    : data.mayClose ? `Decide every line, then close the list${until}`
    : `${data.closers.join(' or ')} closes the list${until}`;
  const pages = Math.ceil(data.total / data.pageSize);

  return (
    <>
      <div className="sh-pills">
        {LISTS.map(([l, label]) => (
          <button key={l} type="button" className={`stage-pill${list === l ? ' stage-pill--active' : ''}`} aria-pressed={list === l} onClick={() => go(l)}>
            {label}<span className="stage-pill-count">{counts[l]}</span>
          </button>
        ))}
      </div>
      {!data.complete && <p role="alert" className="dl-say" data-tone="bad" style={{ margin: '4px 12px 8px' }}>This list may be incomplete, so it cannot be closed. Load the page again. If this stays, tell an administrator.</p>}
      {list === 'decide' && (
        <div className="dl-close">
          {finished ? <span><b>Closed by {closed.by ?? 'somebody who has left'} at {clock.format(new Date(closed.at))}.</b> {watched}</span>
            : <span><b>{counts.decide ? `${data.decided} of ${counts.decide} decided.` : 'Nothing needs a decision today.'}</b> {say}</span>}
          {data.mayClose && !finished && (
            <button type="button" className="btn btn-primary dl-small" disabled={left > 0 || !data.complete || close.isPending} onClick={() => close.mutate(data)}>
              <Busy on={close.isPending} say="Closing">Close today’s list</Busy>
            </button>
          )}
        </div>
      )}
      {shown.lines.length > 0 ? <ul className="dl-list">{shown.lines.map(row)}</ul> : list !== 'decide' && <p className="sh-fig">Nothing here.</p>}
      {pages > 1 && (
        <div className="dl-close" style={{ borderBottom: 0 }}>
          <span>{(data.page - 1) * data.pageSize + 1} to {Math.min(data.total, data.page * data.pageSize)} of {data.total}</span>
          <button type="button" className="btn btn-secondary dl-small" disabled={page <= 1} onClick={() => go(list, page - 1)}>Previous</button>
          <button type="button" className="btn btn-secondary dl-small" style={{ marginLeft: 0 }} disabled={page >= pages} onClick={() => go(list, page + 1)}>Next</button>
        </div>
      )}

      {open?.what === 'history' && (
        <ComponentHistoryModal selectionId={open.line.selectionId} name={`${open.line.componentName} · ${client(open.line)}`} onClose={() => setOpen(null)}
          now={{ deadline: open.line.deadline, cal, holder: open.line.holder, assigneeName: open.line.assignee?.name ?? null, done: open.line.state === 'COMPLETED', closing: open.line.closing }} />
      )}
      {open?.what === 'change' && open.line.deadline && (
        <ChangeDatesModal selectionId={open.line.selectionId} name={`${open.line.componentName} · ${client(open.line)}`} deadline={open.line.deadline} cal={cal} ask={open.line.holder?.ask}
          onStop={open.line.closing?.stopAsked ? undefined : () => setOpen({ what: 'stop', line: open.line })}
          onClose={() => setOpen(null)} onStale={() => { setOpen(null); refresh(); }} onDone={(words, now) => done(open.line, words, now && dated(now))} />
      )}
      {open && (open.what === 'file' || open.what === 'check' || open.what === 'stop' || open.what === 'agree' || open.what === 'round') && (
        <ClosingWindow what={open.what} cal={cal} onClose={() => setOpen(null)} onStale={refresh} onDone={words => done(open.line, words)}
          part={{ selectionId: open.line.selectionId, name: `${open.line.componentName} · ${client(open.line)}`, deadline: open.line.deadline, closing: open.line.closing, received: open.line.received, total: open.line.total, does: open.line.doesName, reopens: open.line.reopens }} />
      )}
      {open?.what === 'dates' && (
        <EnterDatesModal selectionId={open.line.selectionId} name={[open.line.componentName, client(open.line), open.line.caseNumber].filter(Boolean).join(' · ')} cal={cal}
          onClose={() => setOpen(null)} onStale={refresh} onDone={(words, now) => done(open.line, words, dated(now))} />
      )}
      {open?.what === 'assign' && (
        <AssignComponentModal deadline={open.line.deadline} cal={cal} onClose={() => setOpen(null)} onStale={refresh}
          part={{ selectionId: open.line.selectionId, name: open.line.componentName, policyName: `${open.line.policyName} · ${client(open.line)}`, statusLabel: COMPONENT_STATUS[open.line.processStatus].label, done: false,
            assignee: open.line.assignee && { id: open.line.assignee.id, name: open.line.assignee.name ?? '' } }}
          onDone={(user, now) => done(open.line, `given to ${displayName(user)}`, { assignee: { id: user.id, name: displayName(user), silentSince: null }, ...(now && dated(now)) })} />
      )}
    </>
  );
}
