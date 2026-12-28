import { completeActivity } from '../../services/completeActivity';
import { isDateOnlyInstant } from '../activities/formatScheduled';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Circle, Clock, FileText, Phone, type LucideIcon } from 'lucide-react';
import { useAuth } from '../../auth/context/AuthContext';
import { EmptyState, LoadingRows } from '../EmptyState';
import { toast } from '../notifications/notify';
import { processKeys, processService, type ProcessActivity } from '../../services/process.service';
import { displayName, formatDateDMY, formatDateTime, formatRelativeTime } from '../../utils/crm';
import { extractApiError } from '../../utils/extractApiError';
import type { DocCase } from '../../types';
import './lead-history.css';

// Notes and Activities of one Process case. Notes that Process writes are activities of type NOTE:
// the case notes themselves belong to Documentation, and Process can only read them.

const PART = 30;
const SENT_AT_MOST = 200; // GET /process/cases/:id/activities has no pages

const TYPES: Record<string, { name: string; a: string; did: string; Icon: LucideIcon }> = {
  FOLLOW_UP: { name: 'Follow-up', a: 'a follow-up', did: 'logged a follow-up', Icon: Clock },
  CALL: { name: 'Call', a: 'a call', did: 'logged a call', Icon: Phone },
  MEETING: { name: 'Meeting', a: 'a meeting', did: 'logged a meeting', Icon: Calendar },
  NOTE: { name: 'Note', a: 'a note', did: 'added a note', Icon: FileText },
  OTHER: { name: 'Other work', a: 'other work', did: 'logged other work', Icon: Circle },
};
const typeOf = (a: ProcessActivity) => TYPES[a.type] ?? TYPES.OTHER;
/** A day with no time (every plan made from now on) reads as a day; an older plan keeps its time. */
const planned = (iso: string) => isDateOnlyInstant(iso) ? formatDateDMY(iso, { utc: true }) : formatDateTime(iso);
const actorName = (a: ProcessActivity) => (a.actor && [a.actor.firstName, a.actor.lastName].filter(Boolean).join(' ').trim()) || 'A colleague';
/** When it happened; for a plan, when it was made. */
const happened = (a: ProcessActivity) => a.completedAt ?? a.createdAt;

/** Whole calendar days from today: -1 is yesterday. */
export function daysFromToday(iso: string): number {
  const d = new Date(iso), now = new Date();
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}
const dueText = (n: number) => n < 0 ? `${-n} day${n === -1 ? '' : 's'} late` : n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : `Due in ${n} days`;

// ─── What was typed and not saved ─────────────────────────────────────────────
// Lives in the browser tab, like the sign-up draft: closing the panel or a refresh loses nothing.
const unsaved = new Map<string, string>();
const draftOf = {
  read: (key: string) => { try { return sessionStorage.getItem(key) ?? unsaved.get(key) ?? ''; } catch { return unsaved.get(key) ?? ''; } },
  write(key: string, text: string) {
    if (text) unsaved.set(key, text); else unsaved.delete(key);
    try { if (text) sessionStorage.setItem(key, text); else sessionStorage.removeItem(key); } catch { /* no storage: the map holds it until a refresh */ }
  },
};

/** A text that is saved once, stays when saving fails, and is still there after the panel was closed. */
function useDraft(key: string, what: string, save: (text: string) => Promise<unknown>) {
  const [text, setText] = useState(() => draftOf.read(key));
  const [found, setFound] = useState(() => text.trim() !== '');
  const [failed, setFailed] = useState<string>();
  const [saving, setSaving] = useState(false);
  const live = useRef({ mounted: true, saving: false, typed: false, text });

  const change = (next: string) => {
    live.current.typed = true; live.current.text = next;
    setText(next); setFailed(undefined); draftOf.write(key, next);
    if (!next) setFound(false);
  };
  const submit = async () => {
    const at = live.current, sent = text.trim();
    if (!sent || at.saving) return; // the ref blocks a second press before React has drawn the first
    at.saving = true; setSaving(true); setFailed(undefined);
    draftOf.write(key, ''); // a panel opened again meanwhile must not offer this text for a second save
    try {
      await save(sent);
      at.text = ''; at.typed = false;
      setText(''); setFound(false);
    } catch (e) {
      const later = draftOf.read(key); // typed in a panel that was opened again meanwhile
      draftOf.write(key, later ? `${sent}\n\n${later}` : sent);
      const { status, message } = extractApiError(e);
      setFailed(status && status < 500 ? message : 'That did not go through.');
      if (!at.mounted) toast.error(`Your ${what} was not saved. Open the lead again: the text is still there.`);
    } finally { at.saving = false; setSaving(false); }
  };

  useEffect(() => {
    const at = live.current;
    at.mounted = true;
    const leaving = (e: BeforeUnloadEvent) => { if (at.text.trim()) e.preventDefault(); };
    window.addEventListener('beforeunload', leaving);
    return () => {
      at.mounted = false;
      window.removeEventListener('beforeunload', leaving);
      if (at.typed && at.text.trim() && !at.saving) toast.info(`Your ${what} is not saved yet. It is kept here for when you come back.`);
    };
  }, [what]);

  return { text, change, submit, saving, failed, found };
}

// ─── Shared pieces ────────────────────────────────────────────────────────────
function useCaseActivities(caseId: string) {
  return useQuery({ queryKey: processKeys.activities(caseId), queryFn: () => processService.listCaseActivities(caseId), staleTime: 10_000 });
}

/** Adds one and shows it at once, without waiting for the list to be read again. */
function useAdd(caseId: string) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const key = processKeys.activities(caseId);
  return async (input: { type: string; subject: string; scheduledAt?: string }) => {
    try {
      const made = await processService.createCaseActivity(caseId, input);
      const [firstName, ...rest] = (user?.name ?? '').split(' ');
      const actor = { firstName: user?.firstName ?? (firstName || 'You'), lastName: user?.lastName ?? rest.join(' ') };
      if (made?.id) qc.setQueryData<ProcessActivity[]>(key, old => old && [{ ...made, actor }, ...old]);
      return made;
    } finally { void qc.invalidateQueries({ queryKey: key }); } // also after a failure: a lost answer may have been a saved one
  };
}

function Instead({ what, error, again }: { what: string; error: unknown; again: () => void }) {
  const { status } = extractApiError(error);
  if (status === 403 || status === 404) return <EmptyState title={`You can’t see these ${what}`}>This lead is not open to you. A Process Manager can give you access.</EmptyState>;
  return (
    <div role="alert">
      <EmptyState title={`These ${what} did not load`} action={<button type="button" className="btn btn-secondary" onClick={again}>Try again</button>}>
        Check your connection, then try again.
      </EmptyState>
    </div>
  );
}

/** `text`, and the exact time on hover or press. */
function Time({ iso, text }: { iso: string; text: string }) {
  const [exact, setExact] = useState(false);
  const full = formatDateTime(iso);
  return (
    <button type="button" className="lh-time" title={full} aria-label={full} onClick={() => setExact(x => !x)}>
      <time dateTime={iso}>{exact ? full : text}</time>
    </button>
  );
}

const Older = ({ left, onClick }: { left: number; onClick: () => void }) => left <= 0 ? null : (
  <button type="button" className="btn btn-secondary lh-older" onClick={onClick}>Show {Math.min(PART, left)} older <span className="lh-hint">({left} left)</span></button>
);

// ─── Notes ────────────────────────────────────────────────────────────────────
interface Note { id: string; by: string; from?: string; at: string; text: string; client: boolean }

/** Documentation's notes and Process's own, newest first. */
function allNotes(docCase: DocCase, acts: ProcessActivity[], me: { id?: string; firstName?: string; lastName?: string } | null | undefined): Note[] {
  // The server sends only the id of who wrote a case note. These are the people whose names came along.
  const names = new Map<string, string>();
  if (me?.id && me.firstName) names.set(me.id, displayName(me));
  if (docCase.assignedUser) names.set(docCase.assignedUser.id, displayName(docCase.assignedUser));
  if (docCase.processHandoffBy && docCase.processHandoffByName) names.set(docCase.processHandoffBy, docCase.processHandoffByName);
  return [
    ...acts.filter(a => a.type === 'NOTE' && a.state === 'COMPLETED').map(a => ({ id: a.id, by: actorName(a), at: happened(a), text: a.subject, client: false })),
    ...(docCase.caseNotes ?? []).map(n => {
      const by = names.get(n.createdBy);
      return { id: n.id, by: by ?? 'Documentation team', from: by && 'Documentation', at: n.createdAt, text: n.content, client: n.clientVisible };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

const isLong = (t: string) => t.length > 420 || t.split('\n').length > 6;

function NoteItem({ note, fresh }: { note: Note; fresh: boolean }) {
  const [open, setOpen] = useState(false);
  const long = isLong(note.text);
  return (
    <li className={fresh ? 'lh-in' : undefined}>
      <div className="lh-by">
        <b>{note.by}</b>{note.from && <span>{note.from}</span>}
        <Time iso={note.at} text={formatRelativeTime(note.at)} />
        {note.client && <span className="lh-client">Client can see this</span>}
      </div>
      <p className={`lh-text${long && !open ? ' lh-clamp' : ''}`}>{note.text}</p>
      {long && <button type="button" className="lh-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Show more'}</button>}
    </li>
  );
}

const KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ + Enter' : 'Ctrl + Enter';

export function ProcessNotesTab({ docCase }: { docCase: DocCase }) {
  const { user, permissions } = useAuth();
  const canWrite = permissions.can('process:activity:write');
  const { data: acts, error, refetch } = useCaseActivities(docCase.id);
  const add = useAdd(docCase.id);
  const [fresh, setFresh] = useState<string>();
  const [shown, setShown] = useState(PART);
  const draft = useDraft(`hpx:process-note:${user?.id}:${docCase.id}`, 'note', async subject => setFresh((await add({ type: 'NOTE', subject }))?.id));
  const notes = allNotes(docCase, acts ?? [], user);
  const failed = !!error && !acts;

  return (
    <div>
      {canWrite ? (
        <form className="lh-form" onSubmit={e => { e.preventDefault(); void draft.submit(); }}>
          <textarea className="input lh-area" rows={3} aria-label="New note" placeholder="Write a note for your team" value={draft.text} readOnly={draft.saving}
            onChange={e => draft.change(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void draft.submit(); } }} />
          <div className="lh-under">
            <span className="lh-hint" role="status">
              {draft.failed ? <span className="lh-bad">{draft.failed} Your note is still here, so nothing is lost.</span>
                : draft.found ? <>You had not saved this note yet. <button type="button" className="lh-link" onClick={() => draft.change('')}>Discard it</button></>
                : 'Only staff can see this.'}
            </span>
            <span className="lh-hint lh-keys">{KEYS}</span>
            <button type="submit" className="btn btn-primary" disabled={!draft.text.trim() || draft.saving}>{draft.saving ? 'Saving…' : 'Save note'}</button>
          </div>
        </form>
      ) : <p className="lh-hint lh-form">You can read these notes. To add one, ask your Process Manager for access.</p>}

      {failed && <Instead what="notes" error={error} again={() => void refetch()} />}
      {!acts && !failed ? <LoadingRows rows={4} />
        : notes.length > 0 ? (
          <>
            <ul className="lh-list">{notes.slice(0, shown).map(n => <NoteItem key={n.id} note={n} fresh={n.id === fresh} />)}</ul>
            <Older left={notes.length - shown} onClick={() => setShown(n => n + PART)} />
          </>
        ) : !failed && <EmptyState title="No notes yet">Write down what the next person should know about this lead.</EmptyState>}
    </div>
  );
}

// ─── Activities ───────────────────────────────────────────────────────────────
/** Two lines, and a button for the rest where there is more. */
function Subject({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const p = ref.current;
    if (!p || open) return;
    const measure = () => setCut(p.scrollHeight > p.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure); // a turned phone cuts elsewhere
    watch.observe(p);
    return () => watch.disconnect();
  }, [text, open]);
  return (
    <>
      <p ref={ref} className={`lh-text${open ? '' : ' lh-two'}`}>{text}</p>
      {cut && <button type="button" className="lh-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Show more'}</button>}
    </>
  );
}

function Row({ a, late, children, side, fresh }: { a: ProcessActivity; late?: boolean; children: ReactNode; side: ReactNode; fresh?: boolean }) {
  const { name, Icon } = typeOf(a);
  const result = a.metadata?.completionNote;
  return (
    <li className={`lh-act${fresh ? ' lh-in' : ''}`}>
      <span className={`lh-icon${late ? ' lh-late' : ''}`} role="img" aria-label={name} title={name}><Icon size={14} aria-hidden="true" /></span>
      <div className="lh-main">
        <div className="lh-by">{children}</div>
        <Subject text={a.subject} />
        {typeof result === 'string' && result && <p className="lh-result">Result: {result}</p>}
      </div>
      <div className="lh-side">{side}</div>
    </li>
  );
}

/** Who did what, in words. Nobody records who marked a plan done, so the sentence does not say it. */
function Did({ a }: { a: ProcessActivity }) {
  const t = typeOf(a), who = <b>{actorName(a)}</b>;
  if (a.state === 'CANCELLED') return <>{t.name} cancelled. {who} had planned it{a.scheduledAt && ` for ${planned(a.scheduledAt)}`}</>;
  if (a.scheduledAt) return <>{t.name} done. {who} had planned it for {planned(a.scheduledAt)}</>;
  return <>{who} {t.did}</>;
}

export function ProcessActivitiesTab({ caseId }: { caseId: string }) {
  const { user, permissions } = useAuth();
  const canWrite = permissions.can('process:activity:write');
  const qc = useQueryClient();
  const { data: acts, error, refetch } = useCaseActivities(caseId);
  const add = useAdd(caseId);
  const [type, setType] = useState('FOLLOW_UP');
  const [when, setWhen] = useState('');
  const [allDue, setAllDue] = useState(false);
  const [shown, setShown] = useState(PART);
  const [fresh, setFresh] = useState<string>();
  const draft = useDraft(`hpx:process-activity:${user?.id}:${caseId}`, 'activity', async subject => {
    const made = await add({ type, subject, scheduledAt: when ? `${when}T00:00:00.000Z` : undefined }); // a day with no time, kept as its UTC midnight
    setFresh(made?.id); setWhen('');
  });
  const refresh = () => qc.invalidateQueries({ queryKey: processKeys.activities(caseId) });
  const done = useMutation({
    mutationFn: (id: string) => completeActivity('Process', { id }),
    onSuccess: (_, id) => {
      setFresh(id);
      for (const key of ['dashboard', 'process-activities-global']) void qc.invalidateQueries({ queryKey: [key] });
      return refresh();
    },
    onError: e => { toast.error(extractApiError(e).message); void refresh(); }, // refused: our copy is stale
  });

  const due = (acts ?? []).filter(a => a.state === 'PENDING').sort((a, b) => (a.scheduledAt ?? '').localeCompare(b.scheduledAt ?? ''));
  const past = (acts ?? []).filter(a => a.state !== 'PENDING').sort((a, b) => happened(b).localeCompare(happened(a)));
  const days: { day: string; rows: ProcessActivity[] }[] = [];
  for (const a of past.slice(0, shown)) {
    const day = formatDateDMY(happened(a));
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(a);
  }

  return (
    <div>
      {canWrite && (
        <form className="lh-form" onSubmit={e => { e.preventDefault(); void draft.submit(); }}>
          <div className="lh-row">
            <select className="input" value={type} onChange={e => setType(e.target.value)} aria-label="Activity type">
              {Object.entries(TYPES).map(([key, t]) => <option key={key} value={key}>{t.name}</option>)}
            </select>
            <input className="input lh-subject" aria-label="Activity subject" placeholder={when ? 'What is planned?' : 'What happened?'} value={draft.text} readOnly={draft.saving} onChange={e => draft.change(e.target.value)} />
            <input className="input lh-when" type="date" aria-label="Due date (only for a plan)" value={when} onChange={e => setWhen(e.target.value)} />
            <button type="submit" className="btn btn-primary" disabled={!draft.text.trim() || draft.saving}>{draft.saving ? 'Saving…' : when ? 'Save' : 'Log it'}</button>
          </div>
          <p className="lh-hint" role="status">
            {draft.failed ? <span className="lh-bad">{draft.failed} Your text is still here, so nothing is lost.</span>
              : draft.found ? <>You had not saved this yet. <button type="button" className="lh-link" onClick={() => draft.change('')}>Discard it</button></>
              : when ? 'It stays under To do until someone marks it done.' : 'Without a date it is logged as done.'}
          </p>
        </form>
      )}

      {!acts ? (error ? <Instead what="activities" error={error} again={() => void refetch()} /> : <LoadingRows rows={4} />)
        : acts.length === 0 ? <EmptyState title="Nothing logged yet">Log a call or meeting, or plan the next follow-up.</EmptyState>
        : (
          <>
            {due.length > 0 && past[0] && (
              <p className="lh-last">Last: {past[0].scheduledAt ? `${typeOf(past[0]).name} ${past[0].state === 'CANCELLED' ? 'cancelled' : 'done'}` : <Did a={past[0]} />}, {formatRelativeTime(happened(past[0]))}</p>
            )}
            {due.length > 0 && (
              <section>
                <h3 className="lh-day">To do <span>{due.length}</span></h3>
                <ul className="lh-list lh-acts">
                  {(allDue ? due : due.slice(0, 3)).map(a => {
                    const n = a.scheduledAt ? daysFromToday(a.scheduledAt) : undefined, late = n !== undefined && n < 0;
                    return (
                      <Row key={a.id} a={a} late={late} fresh={a.id === fresh} side={<>
                        {n !== undefined && <span className={late ? 'lh-bad' : undefined}>{dueText(n)}</span>}
                        {canWrite && <button type="button" className="btn btn-secondary lh-done" aria-label={`Mark Done: ${a.subject}`} disabled={done.isPending} onClick={() => done.mutate(a.id)}>Mark Done</button>}
                      </>}>
                        <b>{actorName(a)}</b> planned {typeOf(a).a}{a.scheduledAt && ` for ${planned(a.scheduledAt)}`}
                      </Row>
                    );
                  })}
                </ul>
                {due.length > 3 && !allDue && <button type="button" className="lh-link" onClick={() => setAllDue(true)}>Show all {due.length}</button>}
              </section>
            )}
            {days.map(({ day, rows }) => {
              const n = daysFromToday(happened(rows[0])), word = n === 0 ? 'Today' : n === -1 ? 'Yesterday' : undefined;
              return (
                <section key={day}>
                  <h3 className="lh-day">{word ? <>{word} <span>{day}</span></> : day}</h3>
                  <ul className="lh-list lh-acts">
                    {rows.map(a => <Row key={a.id} a={a} fresh={a.id === fresh} side={<Time iso={happened(a)} text={formatDateTime(happened(a)).split(', ')[1]} />}><Did a={a} /></Row>)}
                  </ul>
                </section>
              );
            })}
            <Older left={past.length - shown} onClick={() => setShown(n => n + PART)} />
            {acts.length >= SENT_AT_MOST && past.length <= shown && <p className="lh-hint lh-older">This list holds {SENT_AT_MOST} activities at most. Others are not shown.</p>}
          </>
        )}
    </div>
  );
}
