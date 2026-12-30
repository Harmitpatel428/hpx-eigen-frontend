import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { LoadingRows, NotLoaded } from '../EmptyState';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { invalidateComponentData, processKeys, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { dmy } from '../../domain/deadline';
import { howItWent, plural } from '../../domain/due';
import { statusName } from './DueLine';
import './status-windows.css';
import { words } from './ComponentHistoryModal';
import type { DeadlineHistoryLine, StatusChoices, StatusStage } from '../../types';

export type StatusWindowName = 'change' | 'complete' | 'reverse' | 'dates';
/** `about` names the component and its client under the title. */
export interface StatusPart { selectionId: string; about: string; assigneeId?: string | null; deadline?: { actualDate: string; proposedDate: string | null } | null }
interface Props { what: StatusWindowName; part: StatusPart; onClose: () => void }

const STAGES: [StatusStage, string][] = [['APPLICATION', 'Application'], ['CLAIM', 'Claim']];
const stageWord = (s: StatusStage) => (s === 'CLAIM' ? 'Claim' : 'Application');
const inIndia = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function StatusWindow(props: Props) {
  return props.what === 'dates' ? <Dates {...props} /> : <FromServer {...props} />;
}

/** Saves, and says what happened in the window itself: the choice stays, so it can be sent again. */
function useSave(onSaved: () => void, onRefused?: (status: number | undefined, message: string) => boolean) {
  const qc = useQueryClient(), [error, setError] = useState<ReactNode>(null);
  const mut = useMutation({
    mutationFn: async ({ run }: { run: () => Promise<unknown>; say: string }) => run(),
    onSuccess: (_, { say }) => { toast.success(say); onSaved(); void invalidateComponentData(qc); },
    onError: e => {
      const { status, message } = extractApiError(e);
      if (status && status < 500) void invalidateComponentData(qc); // what is on the page behind may be old
      if (onRefused?.(status, message)) return;
      setError(status && status < 500 ? message : 'This could not be saved. Check your connection, then try again.');
    },
  });
  return { error, setError, busy: mut.isPending, save: (run: () => Promise<unknown>, say: string) => { if (!mut.isPending) { setError(null); mut.mutate({ run, say }); } } };
}

export function Frame({ title, about, error, onClose, foot, children }: { title: string; about?: string; error?: ReactNode; onClose: () => void; foot?: ReactNode; children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) top.current?.scrollIntoView?.({ block: 'nearest' }); }, [error]);
  return (
    <Modal isOpen onClose={onClose} title={title} size="md" footer={foot && <div className="cs-win">{foot}</div>}>
      <div className="cs-win">
        <div ref={top} role="alert">{error && <div className="cs-alert">{error}</div>}</div>
        {about && <p className="cs-small" style={{ marginBottom: 10 }}>{about}</p>}
        {children}
      </div>
    </Modal>
  );
}

export function Foot({ label, busy, off, cancelFirst, onCancel, onGo }: { label: string; busy: boolean; off?: boolean; cancelFirst?: boolean; onCancel: () => void; onGo: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (cancelFirst) cancel.current?.focus(); }, [cancelFirst]);
  return (
    <div className="cs-foot">
      <button ref={cancel} type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={off || busy} onClick={onGo}><Busy on={busy} say="Saving">{label}</Busy></button>
    </div>
  );
}

/** The windows that need the present state read it when they open, not from the list behind them. */
function FromServer(props: Props) {
  const { part, what, onClose } = props;
  const q = useQuery({ queryKey: processKeys.statuses(part.selectionId), queryFn: () => processService.statusChoices(part.selectionId), staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  // What the window opened with stays under the reader's hand; a newer answer comes in only when they ask for it.
  const [shown, setShown] = useState<StatusChoices | null>(null), [turn, setTurn] = useState(0);
  if (!shown && q.data && !q.isFetching) setShown(q.data);
  // A server from before the statuses has no answer to give. Completing needs none.
  if (!shown && what === 'complete' && q.isError && extractApiError(q.error).status === 404) return <Complete part={part} onClose={onClose} />;
  if (!shown) {
    return (
      <Frame title={{ change: 'Change status', complete: 'Mark complete?', reverse: 'Reverse the start of a claim cycle', dates: '' }[what]} about={part.about} onClose={onClose}>
        {q.isError ? <NotLoaded what="statuses" error={q.error} again={() => void q.refetch()} /> : <LoadingRows rows={4} />}
      </Frame>
    );
  }
  const fresh = q.data ?? shown;
  const loaded = { ...props, c: shown, fresh, loading: q.isFetching, show: () => { setShown(fresh); setTurn(turn + 1); } }; // a new turn begins the window again, also when only the firm's list changed
  const View = what === 'change' ? Change : what === 'complete' ? Complete : Reverse;
  return <View key={turn} {...loaded} />;
}
type Loaded = Props & { c: StatusChoices; fresh: StatusChoices; loading: boolean; show: () => void };
const CHANGED = 'This changed meanwhile.';

/** Somebody was faster: who, and to what, as soon as the newer state is here. */
function Changed({ c, fresh, loading, show }: Pick<Loaded, 'c' | 'fresh' | 'loading' | 'show'>) {
  const l = fresh.last, moved = l && fresh.version !== c.version && l.at !== c.last?.at;
  return <>
    {CHANGED} {moved ? <>{l.who ?? 'Somebody'} set it to <b>{statusName(fresh)}</b> on {inIndia.format(new Date(l.at))}. </> : null}Your change was not saved.
    <button type="button" className="btn btn-secondary" disabled={loading} onClick={show}>Show the current status</button>
  </>;
}
const missing = (n: number) => n > 0 && <p className="cs-will">{plural(n, 'requirement')} not received yet. You can still go on.</p>;

function Change({ part, c, fresh, loading, show, onClose }: Loaded) {
  const [pick, setPick] = useState<string | null>(null), [step, setStep] = useState<'choose' | 'cycle'>('choose'), [end, setEnd] = useState<'NEXT' | 'FINAL' | null>(null);
  const [beaten, setBeaten] = useState(false);
  const { error, busy, save } = useSave(onClose, status => status === 409 && (setBeaten(true), true));
  const about = part.about, x = c.options.find(o => o.id === pick), cycle = c.claimCycle ?? 1;
  const at = x ? x.path.findIndex(p => p.startsNextCycle) : -1, last = x?.path.at(-1), ender = x?.path[at];
  const go = (how?: 'NEXT' | 'FINAL') => {
    if (!x || !last) return;
    const to = how === 'FINAL' ? ender! : last;
    setBeaten(false);
    save(() => processService.changeStatus(part.selectionId, { statusId: x.id, leadsTo: to.id, version: c.version, ...(to.finishes && { completes: true }), ...(how && { end: how }) }),
      how === 'FINAL' ? 'Final claim saved. The component is completed' : how ? `Claim cycle ${cycle + 1} started. It waits for new dates` : last.finishes ? 'Component completed' : `Status is now ${last.name}`);
  };
  const said = beaten ? <Changed c={c} fresh={fresh} loading={loading} show={show} /> : error;

  if (step === 'cycle' && ender && last) {
    const how = howItWent(c.today.daysLate);
    const box = (value: 'NEXT' | 'FINAL', title: string, text: string) => (
      <label className="cs-opt" data-box><input type="radio" name="end" checked={end === value} onChange={() => setEnd(value)} /><span><b>{title}</b><small>{text}</small></span></label>
    );
    return (
      <Frame title={`End claim cycle ${cycle}?`} about={about} error={said} onClose={onClose} foot={(
        <Foot cancelFirst busy={busy} off={!end} label={end === 'FINAL' ? `End cycle ${cycle} and complete` : `End cycle ${cycle} and start cycle ${cycle + 1}`} onCancel={onClose} onGo={() => end && go(end)} />
      )}>
        <fieldset>
          <legend>What comes next?</legend>
          {box('NEXT', 'More claims will follow', `This ends claim cycle ${cycle} (${how}) and starts cycle ${cycle + 1} with “${last.name}”. The current dates are closed; a manager must enter new ones.`)}
          {box('FINAL', 'This was the final claim', `This ends claim cycle ${cycle} (${how}) and completes the component on “${ender.name}”. No new cycle, no new dates.`)}
        </fieldset>
        {missing(c.missing)}
      </Frame>
    );
  }

  const next = c.options.find(o => o.id === c.usualNextId);
  const hint = (o: StatusChoices['options'][number]) => {
    const [own] = o.path, end = o.path.at(-1)!;
    return [own.startsNextCycle ? 'Ends this claim cycle' : o.path.length > 1 && `Then moves to ${end.name} by itself`, own.finishes && 'Completes the component'].filter(Boolean).join('. ');
  };
  const option = (o: StatusChoices['options'][number]) => {
    const now = o.id === c.statusId, text = hint(o);
    return (
      <label key={o.id} className="cs-opt">
        <input type="radio" name="status" disabled={now} checked={pick === o.id} onChange={() => setPick(o.id)} />
        <span>{o.name}{now && <> <span className="cs-tag">Now</span></>}{text && <small>{text}</small>}</span>
      </label>
    );
  };
  return (
    <Frame title="Change status" about={about} error={said} onClose={onClose} foot={<>
      <div aria-live="polite">
        {x && last && (at >= 0
          ? <p className="cs-will"><b>{x.name}</b> ends claim cycle {cycle}. You confirm that on the next screen.</p>
          : <>
            <p className="cs-will">{last.finishes ? <>Completes the component on <b>{last.name}</b>.</> : x.path.length > 1 ? <>Saves <b>{x.name}</b>, then moves by itself to <b>{last.name}</b> ({stageWord(last.stage)}).</> : <>Moves to <b>{x.name}</b> ({stageWord(x.stage)}).</>}</p>
            {missing(c.missing)}
          </>)}
      </div>
      <Foot busy={busy} off={!x} label={at >= 0 ? 'Continue' : last?.finishes ? 'Save and complete' : 'Save'} onCancel={onClose} onGo={() => (at >= 0 ? setStep('cycle') : go())} />
    </>}>
      <p className="cs-will">Now: <b>{c.status?.name ?? 'Not set'}</b>{c.status?.oldList && ', from the list used before'}</p>
      {next && <fieldset><legend>Usual next, {stageWord(next.stage)}</legend>{option(next)}</fieldset>}
      {STAGES.map(([stage, label]) => {
        const rest = c.options.filter(o => o.stage === stage && o !== next);
        return rest.length > 0 && <fieldset key={stage}><legend>{label}</legend>{rest.map(option)}</fieldset>;
      })}
    </Frame>
  );
}

function Complete({ part, c, fresh, loading = false, show, onClose }: Pick<Props, 'part' | 'onClose'> & Partial<Loaded>) {
  const [beaten, setBeaten] = useState(false);
  const { error, busy, save } = useSave(onClose, status => status === 409 && !!c && (setBeaten(true), true));
  return (
    <Frame title="Mark complete?" about={part.about} error={beaten && c && fresh && show ? <Changed c={c} fresh={fresh} loading={loading} show={show} /> : error} onClose={onClose}
      foot={<Foot busy={busy} label="Mark complete" onCancel={onClose} onGo={() => { setBeaten(false); save(() => processService.componentAction(part.selectionId, 'complete', c?.version), 'Component completed'); }} />}>
      {!c ? <p className="cs-will">You can reopen it afterwards.</p> : <><p className="cs-will">{c.options.length > 0 && <>The status stays <b>{c.status?.name ?? 'Not set'}</b>. </>}The result is recorded: <b>{howItWent(c.today.daysLate)}</b>.</p>
      {missing(c.missing)}</>}
    </Frame>
  );
}

const MOST = 300;
function Reverse({ part, c, fresh, loading, show, onClose }: Loaded) {
  const [why, setWhy] = useState(''), [beaten, setBeaten] = useState(false), back = c.reverse, cycle = c.claimCycle ?? 1;
  const { error, busy, save } = useSave(onClose, status => status === 409 && (setBeaten(true), true));
  if (!back) return <Frame title="Reverse the start of a claim cycle" about={part.about} onClose={onClose}><p className="cs-will">There is no start of a claim cycle to reverse.</p></Frame>;
  const day = (d: string | null) => (d ? dmy(d) : 'None'), { proposedDate, actualDate } = c.today;
  const aside = [...back.since.map(s => `Status ${s}`), ...(actualDate ? [`Dates entered for cycle ${cycle}: Proposed Date ${proposedDate ? dmy(proposedDate) : 'none'}, Actual Date ${dmy(actualDate)}`] : [])];
  const row = (label: string, now: ReactNode, then: ReactNode) => <><i>{label}</i><span>{now}</span><b>{then}</b></>;
  return (
    <Frame title={`Reverse the start of claim cycle ${cycle}`} about={part.about} error={beaten ? <Changed c={c} fresh={fresh} loading={loading} show={show} /> : error} onClose={onClose} foot={(
      <Foot busy={busy} off={!why.trim()} label="Reverse cycle start" onCancel={onClose}
        onGo={() => { setBeaten(false); save(() => processService.reverseCycle(part.selectionId, { version: c.version, reason: why.trim() }), `Claim cycle ${back.claimCycle} is running again`); }} />
    )}>
      <p className="cs-will">For a claim cycle that was started by mistake. The component goes back to where it was.</p>
      <div className="cs-cmp">
        <span /><i>Now</i><i>After reversing</i>
        {row('Claim cycle', cycle, back.claimCycle)}{row('Status', c.status?.name ?? 'Not set', back.status ?? 'Not set')}
        {row('Proposed Date', day(proposedDate), day(back.proposedDate))}{row('Actual Date', day(actualDate), day(back.actualDate))}
      </div>
      <p className="cs-will"><b>Set aside, but kept in the history:</b> {aside.length ? aside.join('; ') : 'nothing was entered since'}.</p>
      <label className="cs-field">Reason
        <textarea className="input" maxLength={MOST} value={why} onChange={e => setWhy(e.target.value)} />
        <small>{why ? `${why.length} of ${MOST} characters` : `Required, up to ${MOST} characters.`}</small>
      </label>
    </Frame>
  );
}

function Dates({ part, onClose }: Props) {
  const [v, setV] = useState({ actualDate: part.deadline?.actualDate ?? '', proposedDate: part.deadline?.proposedDate ?? '' });
  const { error, setError, busy, save } = useSave(onClose, status => status === 409 && (setError(`${CHANGED} Your dates were not saved. Close this window to see the present state.`), true));
  const shown = { actualDate: part.deadline?.actualDate ?? null, proposedDate: part.deadline?.proposedDate ?? null };
  const go = () => {
    if (!v.actualDate || !v.proposedDate) return setError('Enter both dates.');
    if (v.proposedDate >= v.actualDate) return setError('The Proposed Date must be before the Actual Date.');
    save(() => processService.assignComponent(part.selectionId, part.assigneeId!, v, shown), 'Dates saved');
  };
  const field = (key: keyof typeof v, label: string, text: string) => (
    <label className="cs-field">{label}<input type="date" className="input" min="2000-01-01" max="2100-12-31" value={v[key]} onChange={e => setV(d => ({ ...d, [key]: e.target.value }))} /><small>{text}</small></label>
  );
  return (
    <Frame title={part.deadline ? 'Change dates' : 'Set dates'} about={part.about} error={error} onClose={onClose} foot={<Foot busy={busy} label="Save dates" onCancel={onClose} onGo={go} />}>
      {field('actualDate', 'Actual Date', 'The government’s last day.')}
      {field('proposedDate', 'Proposed Date', 'Your own target. It must be before the Actual Date.')}
    </Frame>
  );
}

/* ─── History: managers only, the server refuses everybody else ─── */
const both = (l: { proposedDate?: string | null; actualDate?: string }) => (l.actualDate ? `Proposed Date ${l.proposedDate ? dmy(l.proposedDate) : 'none'}, Actual Date ${dmy(l.actualDate)}` : '');
function lineOf(l: DeadlineHistoryLine): ReactNode {
  const from = l.fromStatus ?? 'Not set', to = l.toStatus ?? 'Not set', dates = both(l);
  switch (l.kind) {
    case 'STATUS_SELECTED': case 'STATUS_AUTOMATIC': return `${from} → ${to}`;
    case 'STATUS_CYCLE_ENDED': return `Claim cycle ${l.claimCycle} ended, ${howItWent(l.daysLate ?? null)}.${dates && ` ${dates}`}`;
    case 'STATUS_COMPLETED': return `Component completed, ${howItWent(l.daysLate ?? null)}.${dates && ` ${dates}`}`;
    case 'STATUS_REOPENED': return `Reopened on ${to}`;
    case 'STATUS_CYCLE_REVERSED': return `Start of claim cycle ${l.claimCycle! + 1} reversed. Back to cycle ${l.claimCycle}, ${to}`;
    case 'STATUS_RESET': return `Taken off the case and chosen again. It starts from nothing; before: ${from}, claim cycle ${l.claimCycle}`;
    case 'GIVEN': if (!l.source) return `Given to ${l.toName ?? 'somebody who has left'}${l.fromName ? `, before: ${l.fromName}` : ''}`; break;
    case 'DATED': if (!l.source) return `Dates set. ${dates}`; break;
    case 'PROPOSED_CHANGED': case 'ACTUAL_CHANGED': if (!l.reason && l.before) return `Dates changed. ${dates}. Before: ${both(l.before)}`;
  }
  return <>{l.who ?? 'Somebody who has left'} {words(l)}</>;
}

export function ComponentHistory({ selectionId }: { selectionId: string }) {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: processKeys.componentHistory(selectionId), queryFn: () => processService.componentHistory(selectionId) });
  if (isLoading) return <LoadingRows rows={3} />;
  if (error) return <NotLoaded what="lines" error={error} again={() => void refetch()} />;
  if (!data?.length) return <p className="cs-small">Nothing recorded yet.</p>;
  return (
    <ul className="cs-hist">
      {data.map(l => (
        <li key={l.id} data-reversed={l.reversed}>
          <div>{lineOf(l)}</div>
          <div className="cs-small">{inIndia.format(new Date(l.at))} · {l.kind === 'STATUS_AUTOMATIC' && 'Moved on by itself after a change by '}{l.who ?? 'Somebody who has left'}{l.reversed && <> · <b>Reversed</b></>}{l.recordedLater && ' · Recorded later'}</div>
          {l.kind.startsWith('STATUS_') && l.reason && <div className="cs-small">{l.kind === 'STATUS_COMPLETED' ? l.reason : `Reason: ${l.reason}`}</div>}
        </li>
      ))}
    </ul>
  );
}
