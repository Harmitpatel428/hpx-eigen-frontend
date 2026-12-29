import '../../components/process/deadlines.css';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Busy } from '../../loading/Busy';
import { Modal } from '../../components/Modal';
import { toast } from '../../components/notifications/notify';
import { deadlineSettingsService, type DeadlinePlace, type DeadlineSettings as Settings } from '../../services/deadline-settings.service';
import { invalidateComponentData, processKeys } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { days, dmy, longDay } from '../../domain/deadline';
import { formatDateDMY } from '../../utils/crm';
import { Page, Waiting } from './parts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
const PLACES: [DeadlinePlace, string, string][] = [
  ['keeperId', 'Keeper', 'Closes the daily list, and holds a component once 2 office days are left.'],
  ['deputyId', 'Deputy', 'Takes over at 13:00 if the list is still open, or when the Keeper is away.'],
  ['administratorId', 'Administrator', 'Takes over at 16:00, and holds anything past its Actual Date.'],
];
const PLACE = Object.fromEntries(PLACES.map(([k, n]) => [k, n])) as Record<DeadlinePlace, string>;
const KEY = ['deadline-settings'];

/** "Monday to Friday" when the days follow each other, else each by name. */
function weekText(week: number[]): string {
  const at = MONDAY_FIRST.flatMap((d, i) => (week.includes(d) ? [i] : [])), name = (i: number) => DAYS[MONDAY_FIRST[i]!]!;
  return at.length > 2 && at.at(-1)! - at[0]! === at.length - 1 ? `${name(at[0]!)} to ${name(at.at(-1)!)}` : at.map(name).join(', ');
}

type Save = { said: string; run: () => Promise<Settings & { moved: number }> };
type Win = { kind: 'person'; place: DeadlinePlace } | { kind: 'week' | 'safety' | 'holiday' | 'leave' | 'on' } | { kind: 'year'; year: number };

/** One window: what is wrong, or what the server answered, stands above the buttons; it closes only after the save. */
function Window({ title, ok, go = 'Cancel', say, bad, save, close, children }: {
  title: string; ok: string; go?: string; say?: string | null; /** Cannot be saved yet. */ bad: boolean; save: () => Promise<unknown>; close: () => void; children: ReactNode;
}) {
  const { mutate, isPending, error, reset } = useMutation({ mutationFn: save, onSuccess: close });
  return (
    <Modal isOpen onClose={close} title={title} size="sm">
      <form onSubmit={e => { e.preventDefault(); if (!bad && !isPending) mutate(); }} onChange={() => reset()} onClick={e => { if ((e.target as Element).closest('[aria-pressed]')) reset(); }}>
        {children}
        <p className="dl-say" role="status" data-tone={error ? 'bad' : undefined} style={error || say ? undefined : { padding: 0, margin: 0 }}>{error ? extractApiError(error).message : say}</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-ghost" onClick={close}>{go}</button>
          <button type="submit" className="btn btn-primary" disabled={bad || isPending}><Busy on={isPending} say="Saving">{ok}</Busy></button>
        </div>
      </form>
    </Modal>
  );
}
const Field = ({ label, note, children }: { label: string; note?: string; children: ReactNode }) => <div className="dl-field"><label>{label}{children}</label>{note && <small className="dl-hint">{note}</small>}</div>;

type Props<K> = { s: Settings; win: Extract<Win, { kind: K }>; send: (save: Save) => Promise<void>; close: () => void };

/** "a", "a or b", "a, b or c". */
const either = (words: string[]) => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;

function PersonWindow({ s, win: { place }, send, close }: Props<'person'>) {
  const [id, setId] = useState<string | null>(null);
  const now = s.people[place], name = s.candidates.find(c => c.id === id)?.name;
  const other = PLACES.find(([k]) => k !== place && s.people[k]?.id === id)?.[0];
  const ids = { keeperId: s.people.keeperId?.id, deputyId: s.people.deputyId?.id, administratorId: s.people.administratorId?.id, [place]: id, ...(other && { [other]: now?.id ?? null }) } as Record<DeadlinePlace, string>;
  const has = (c: string) => PLACES.find(([k]) => s.people[k]?.id === c)?.[0];
  const awayUntil = (c: string) => s.leave.find(l => l.userId === c && l.from <= s.today && l.to >= s.today)?.to;
  return (
    <Window title={`Change the ${PLACE[place]}`} ok="Save" bad={!id} close={close} say={!id ? 'Choose a person.' : !other ? null : now ? `${now.name} becomes the ${PLACE[other]}.` : `The ${PLACE[other]} place becomes empty.`}
      save={() => send({ said: `${name} is now the ${PLACE[place]}.`, run: () => deadlineSettingsService.people(ids) })}>
      <p className="dl-hint" style={{ margin: '0 0 12px', fontSize: 13 }}>{now ? `Now ${now.name}. ` : ''}Only people who see every case in Documentation and Process, and may complete a case, can be chosen.</p>
      <div className="dl-people">
        {s.candidates.map(c => {
          const p = has(c.id), until = awayUntil(c.id);
          return (
            <button key={c.id} type="button" aria-pressed={id === c.id} disabled={p === place} onClick={() => setId(c.id)}>
              <span>{c.name}</span>{(p || until) && <small>{p === place ? 'Now' : until ? `On leave to ${dmy(until)}` : `${PLACE[p!]} now`}</small>}
            </button>
          );
        })}
      </div>
      {!!s.others?.length && (
        <div style={{ margin: '14px 0 0' }}>
          <p style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 600 }}>Cannot be chosen yet</p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 8, maxHeight: 180, overflowY: 'auto' }}>
            {s.others.map(o => <li key={o.id} style={{ fontSize: 13 }}><span>{o.name}</span><small className="dl-hint" style={{ display: 'block' }}>Cannot {either(o.lacks)}.</small></li>)}
          </ul>
          <p className="dl-hint" style={{ margin: '8px 0 12px' }}>Give them a role with these rights in Organization Management.</p>
        </div>
      )}
    </Window>
  );
}

function WeekWindow({ s, send, close }: Props<'week'>) {
  const [week, setWeek] = useState(s.workingWeekdays);
  const next = [...week].sort((a, b) => a - b);
  return (
    <Window title="Office days" ok="Save" bad={!week.length || next.join() === [...s.workingWeekdays].sort((a, b) => a - b).join()} close={close} say={week.length ? null : 'Choose at least one day.'}
      save={() => send({ said: 'Office days saved.', run: () => deadlineSettingsService.officeDays(next) })}>
      <div style={{ display: 'grid', gap: 6, marginBottom: 14 }}>
        {MONDAY_FIRST.map(d => <label key={d} className="dl-day"><input type="checkbox" checked={week.includes(d)} onChange={() => setWeek(w => (w.includes(d) ? w.filter(x => x !== d) : [...w, d]))} />{DAYS[d]}</label>)}
      </div>
    </Window>
  );
}

function SafetyWindow({ s, send, close }: Props<'safety'>) {
  const [suggested, setSuggested] = useState(String(s.safety.suggested)), [minimum, setMinimum] = useState(String(s.safety.minimum));
  const [a, b] = [Number(suggested), Number(minimum)];
  const wrong = [a, b].some(n => !Number.isInteger(n) || n < 3 || n > 30) ? 'Choose a whole number from 3 to 30.' : a < b ? `Suggest at least the ${b} days that must stay.` : null;
  return (
    <Window title="Safety days" ok="Save" bad={!!wrong || (a === s.safety.suggested && b === s.safety.minimum)} close={close} say={wrong}
      save={() => send({ said: 'Safety days saved.', run: () => deadlineSettingsService.safetyDays(a, b) })}>
      <div className="dl-two">
        <Field label="We suggest"><input className="input" type="number" min={3} max={30} value={suggested} onChange={e => setSuggested(e.target.value)} /></Field>
        <Field label="Never fewer than" note="3 is the lowest"><input className="input" type="number" min={3} max={30} value={minimum} onChange={e => setMinimum(e.target.value)} /></Field>
      </div>
    </Window>
  );
}

function HolidayWindow({ s, send, close }: Props<'holiday'>) {
  const [date, setDate] = useState(''), [name, setName] = useState('');
  const past = !!date && date <= s.today;
  return (
    <Window title="Add holiday" ok="Add" bad={!date || past || !name.trim()} close={close} say={past ? 'Choose a day after today.' : null}
      save={() => send({ said: `${name.trim()} is added.`, run: () => deadlineSettingsService.addHoliday(date, name.trim()) })}>
      <Field label="Day" note={date && !past ? longDay(date) : undefined}><input className="input" type="date" value={date} onChange={e => setDate(e.target.value)} /></Field>
      <Field label="Name"><input className="input" maxLength={80} placeholder="For example: Diwali" value={name} onChange={e => setName(e.target.value)} /></Field>
    </Window>
  );
}

function YearWindow({ s, win: { year }, send, close }: Props<'year'>) {
  const list = s.holidays.filter(h => h.date.startsWith(String(year)));
  return (
    <Window title={`Is the ${year} list complete?`} ok="Yes, it is complete" go="Go back" bad={false} close={close} say={null}
      save={() => send({ said: `${year} is confirmed.`, run: () => deadlineSettingsService.confirmYear(year) })}>
      {list.length ? <ul className="dl-hist">{list.map(h => <li key={h.id}><span>{dmy(h.date)}</span><span>{h.name}</span></li>)}</ul>
        : <p className="dl-say" data-tone="bad">The list is empty. Confirm only if the office has no holiday at all that year.</p>}
      <p className="dl-hint" style={{ margin: '12px 0 14px' }}>Office days in {year} are counted from this list. A missing holiday makes a deadline look further away than it is. Your name is kept.</p>
    </Window>
  );
}

function LeaveWindow({ s, send, close }: Props<'leave'>) {
  const [userId, setUserId] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const wrong = from && from < s.today ? 'The first day is in the past.' : from && to && to < from ? 'The last day is before the first.' : null;
  return (
    <Window title="Add leave" ok="Add leave" bad={!userId || !from || !to || !!wrong} close={close} say={wrong}
      save={() => send({ said: `Leave of ${s.staff.find(p => p.id === userId)?.name} is added.`, run: () => deadlineSettingsService.addLeave(userId, from, to) })}>
      <Field label="Who"><select className="input" value={userId} onChange={e => setUserId(e.target.value)}><option value="">Choose</option>{s.staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <div className="dl-two">
        <Field label="First day"><input className="input" type="date" min={s.today} value={from} onChange={e => setFrom(e.target.value)} /></Field>
        <Field label="Last day"><input className="input" type="date" min={from || s.today} value={to} onChange={e => setTo(e.target.value)} /></Field>
      </div>
    </Window>
  );
}

function Row({ title, children, act }: { title: string; children: ReactNode; act?: ReactNode }) {
  return <div className="dl-set-row"><div><b>{title}</b><p>{children}</p></div>{act}</div>;
}

/** Who stands behind the deadlines, which days count, and who is away. Administrators only: the server refuses everybody else. */
export function DeadlineSettings() {
  const qc = useQueryClient();
  const { data: s, isError, refetch } = useQuery({ queryKey: KEY, queryFn: () => deadlineSettingsService.read() });
  const [win, setWin] = useState<Win | null>(null);
  const [picked, setYear] = useState<number | null>(null);
  const send = async ({ said, run }: Save) => {
    const { moved, ...now } = await run();
    qc.setQueryData(KEY, now);
    toast.success(moved ? `${said} ${days(moved, 'component')} ${moved === 1 ? 'has' : 'have'} a new Holder.` : said);
    void invalidateComponentData(qc);
    void qc.invalidateQueries({ queryKey: ['crm-settings'] }); // "deadlines on" is read from it
    void qc.invalidateQueries({ queryKey: processKeys.calendar() });
  };
  // The buttons that need no window: remove a holiday, end a leave.
  const quick = useMutation({ mutationFn: send, onError: e => { toast.error(extractApiError(e).message); void refetch(); } });

  if (!s) return <Page title="Deadlines" lead="Who stands behind the deadlines, and which days count."><Waiting failed={isError} again={() => void refetch()} /></Page>;
  const named = PLACES.every(([k]) => s.people[k]?.able);
  const year = picked ?? s.years[0]!.year, state = s.years.find(y => y.year === year)!, holidays = s.holidays.filter(h => h.date.startsWith(String(year)));
  const change = (label: string, w: Win) => <button type="button" className="btn btn-secondary dl-small" aria-label={`Change the ${label}`} onClick={() => setWin(w)}>Change</button>;
  const close = () => setWin(null);

  return (
    <Page title="Deadlines" lead={`${s.since ? `On since ${dmy(s.since)}. ${s.open} open component${s.open === 1 ? ' is' : 's are'} being watched.` : 'Who stands behind the deadlines, and which days count.'} Every change here is kept in the Activity log.`}>
      {!s.since && (
        <section className="dl-set">
          <h3>Deadlines are off for your firm</h3>
          <p>Nobody sees an Actual Date or a Proposed Date until they are on.{!named && ' Name the Keeper, the Deputy and the Administrator first.'}</p>
          <button type="button" className="btn btn-primary" style={{ marginTop: 12 }} disabled={!named} onClick={() => setWin({ kind: 'on' })}>Switch on deadlines</button>
        </section>
      )}
      <section className="dl-set">
        <h3>Who stands behind the deadlines</h3>
        <p>Three different people. If one is away, the next one stands in.</p>
        {PLACES.map(([k, name, does]) => {
          const p = s.people[k], until = p && s.leave.find(l => l.userId === p.id && l.from <= s.today && l.to >= s.today)?.to;
          return (
            <Row key={k} title={`${name}: ${p?.name ?? 'Nobody yet'}`} act={change(name, { kind: 'person', place: k })}>
              {does} {p && (!p.able ? <span className="dl-warn">Cannot see every case any more. Name another person.</span> : until ? <span className="dl-warn">On leave until {dmy(until)}; the next person stands in.</span> : `Holds ${days(p.holds, 'component')} now.`)}
            </Row>
          );
        })}
      </section>
      <section className="dl-set">
        <h3>How days are counted</h3>
        <Row title={`Office days: ${weekText(s.workingWeekdays)}`} act={change('office days', { kind: 'week' })}>Only these count as days left.</Row>
        <Row title={`Safety days: we suggest ${s.safety.suggested}, never fewer than ${s.safety.minimum}`} act={change('safety days', { kind: 'safety' })}>Office days between our Proposed Date and the Actual Date.</Row>
      </section>
      <section className="dl-set">
        <h3>Holidays</h3>
        <div role="group" aria-label="Year" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '4px 0 8px' }}>
          {s.years.map(y => <button key={y.year} type="button" className={`stage-pill${y.year === year ? ' stage-pill--active' : ''}`} aria-pressed={y.year === year} onClick={() => setYear(y.year)}>{y.year}{y.confirmedAt ? '' : ', not confirmed'}</button>)}
        </div>
        {state.confirmedAt ? <p>Confirmed as complete by {state.confirmedBy || 'somebody who has left'} on {formatDateDMY(state.confirmedAt)}.</p>
          : <p><b className="dl-warn" style={{ fontWeight: 600 }}>Not confirmed yet.</b> The Keeper holds every component with an Actual Date in {year} until somebody confirms that the list is complete.</p>}
        {holidays.map(h => (
          <Row key={h.id} title={h.name} act={h.date > s.today && <button type="button" className="btn btn-ghost dl-small" aria-label={`Remove ${h.name}`} disabled={quick.isPending} onClick={() => quick.mutate({ said: `${h.name} is removed.`, run: () => deadlineSettingsService.removeHoliday(h.id) })}>Remove</button>}>{longDay(h.date)}</Row>
        ))}
        {!holidays.length && <p className="dl-set-none">No holidays entered.</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          <button type="button" className="btn btn-secondary" onClick={() => setWin({ kind: 'holiday' })}>Add holiday</button>
          {!state.confirmedAt && <button type="button" className="btn btn-primary" onClick={() => setWin({ kind: 'year', year })}>Confirm {year}</button>}
        </div>
      </section>
      <section className="dl-set">
        <h3>Leave</h3>
        <p>Their work passes to the next person on the first day, and comes back after the last.</p>
        {s.leave.map(l => {
          const now = l.from <= s.today, act = now ? 'Back today' : 'Remove';
          return (
            <Row key={l.id} title={l.name} act={<button type="button" className="btn btn-ghost dl-small" aria-label={`${now ? act : 'Remove leave'}: ${l.name}`} disabled={quick.isPending} onClick={() => quick.mutate({ said: now ? `${l.name} is back.` : `Leave of ${l.name} is removed.`, run: () => deadlineSettingsService.endLeave(l.id) })}>{act}</button>}>
              {dmy(l.from)} to {dmy(l.to)}{now && ', away now'}
            </Row>
          );
        })}
        {!s.leave.length && <p className="dl-set-none">Nobody has leave recorded.</p>}
        <button type="button" className="btn btn-secondary" style={{ marginTop: 16 }} onClick={() => setWin({ kind: 'leave' })}>Add leave</button>
      </section>

      {win?.kind === 'on' && (
        <Window title="Switch deadlines on?" ok="Switch on" bad={false} close={close} save={() => send({ said: 'Deadlines are on.', run: () => deadlineSettingsService.switchOn() })}>
          <p style={{ margin: '0 0 8px' }}>From today, for everybody in your firm:</p>
          <ul style={{ margin: '0 0 12px', paddingLeft: 18, listStyle: 'disc', display: 'grid', gap: 6 }}>
            <li>Every component has a person who holds it, and can carry an Actual Date and a Proposed Date.</li>
            <li>A component is completed only by entering the filing, and a second person checks it.</li>
            <li>A case cannot be completed, closed or deleted while a component is open.</li>
          </ul>
          {!s.years[0]!.confirmedAt && <p className="dl-warn" style={{ margin: '0 0 12px' }}>The {s.years[0]!.year} holidays are not confirmed: the Keeper will hold every component dated in {s.years[0]!.year}.</p>}
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>This cannot be switched off.</p>
        </Window>
      )}
      {win?.kind === 'person' && <PersonWindow s={s} win={win} send={send} close={close} />}
      {win?.kind === 'week' && <WeekWindow s={s} win={win as never} send={send} close={close} />}
      {win?.kind === 'safety' && <SafetyWindow s={s} win={win as never} send={send} close={close} />}
      {win?.kind === 'holiday' && <HolidayWindow s={s} win={win as never} send={send} close={close} />}
      {win?.kind === 'year' && <YearWindow s={s} win={win} send={send} close={close} />}
      {win?.kind === 'leave' && <LeaveWindow s={s} win={win as never} send={send} close={close} />}
    </Page>
  );
}
