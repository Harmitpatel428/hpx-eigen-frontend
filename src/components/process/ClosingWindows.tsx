import './deadlines.css';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../Modal';
import { LoadingRows, NotLoaded } from '../EmptyState';
import { Busy } from '../../loading/Busy';
import { toast } from '../notifications/notify';
import { ConfirmDates } from './ConfirmDates';
import { DateFields } from './DateFields';
import { DOC_MAX_BYTES, FileDropzone, MANDATE_ACCEPT, MANDATE_ALLOWED_TYPES } from '../documents/FileDropzone';
import { stateWords } from './DeadlineDates';
import { uploadToPresigned } from '../../services/mandate.service';
import { processKeys, processService } from '../../services/process.service';
import { extractApiError } from '../../utils/extractApiError';
import { NO_DATES, actualError, checkDates, countOffice, days, deadlineState, dmy, longDay, toNewDates } from '../../domain/deadline';
import type { ClosingFacts, ClosingView, DeadlineView, OfficeCalendar } from '../../types';

/** The component a window is about. */
export interface Part { selectionId: string; name: string; deadline?: DeadlineView | null; closing?: ClosingView | null; received: number; total: number;
  /** For a new round: who does the work, and whether Process had completed the case. */
  does?: string | null; reopens?: boolean }
export type ClosingStep = 'file' | 'check' | 'stop' | 'agree' | 'round';
interface Props {
  part: Part; cal: OfficeCalendar; onClose: () => void;
  /** Refused: what is on screen may be old. The window stays open. */
  onStale: () => void;
  /** In words, for a list that shows what was decided. */
  onDone: (words: string) => void;
}

/** The end of a component: enter the filing, check it, ask to stop, answer that. */
export function ClosingWindow({ what, ...props }: Props & { what: ClosingStep }) {
  const Window = { file: EnterFiling, check: CheckFiling, stop: AskToStop, agree: AgreeToStop, round: NewRound }[what];
  return <Window {...props} />;
}

const useFacts = ({ selectionId }: Part, number = '') =>
  useQuery({ queryKey: processKeys.closing(selectionId, number), queryFn: () => processService.closing(selectionId, number), placeholderData: keepPreviousData, staleTime: 0 }); // somebody else may have acted since

/** The reason at the field where the server found one, otherwise as a message; the page loads again unless only a field is wrong. */
function useRefusal(onStale: () => void, /** The window shows them. */ atFields = false) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const refused = (err: unknown) => {
    const { message, status, details } = extractApiError(err);
    setFields(details?.fields ?? {});
    if (atFields && details?.fields) return;
    toast.error(message);
    if (status) onStale();
  };
  return [fields, setFields, refused] as const;
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="dl-facts">{rows.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>;
}
const now = (p: Part, cal: OfficeCalendar): [string, ReactNode][] => [
  ['Now', stateWords(deadlineState(p.deadline ?? undefined, cal))[0]],
  ...(p.deadline ? [['Actual Date', `${dmy(p.deadline.actualDate)}${cal.today > p.deadline.actualDate ? ', passed' : `, ${days(countOffice(cal.today, p.deadline.actualDate, cal))} left`}`] as [string, ReactNode]] : []),
];
const Name = ({ children }: { children: ReactNode }) => <p className="dl-hint" style={{ margin: '0 0 12px' }}>{children}</p>;
const lateWords = (actual: string) => `After the Actual Date ${dmy(actual)}: it will read “Completed late”`;
const first = (name: string | null) => name?.split(' ')[0];

function EnterFiling({ part, cal, onClose, onStale, onDone }: Props) {
  const id = useId();
  const [number, setNumber] = useState('');
  const [looked, setLooked] = useState(''); // the number the server was asked about
  const [on, setOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [wrong, setWrong, refused] = useRefusal(onStale, true);
  /** The file that is in the store already: pressing again sends the same one, so one filing comes of it. */
  const sent = useRef<string | null>(null);
  const leave = useRef(new AbortController());
  useEffect(() => { const c = leave.current = new AbortController(); return () => c.abort(); }, []);
  const facts = useFacts(part, looked);
  const actual = part.deadline?.actualDate, no = number.trim(), missing = part.total - part.received;
  const year = on ? actualError(on, cal) : null, early = !!on && on > cal.today;
  const used = no && looked === no && !facts.isPlaceholderData ? facts.data?.usedOn : null;

  const save = useMutation({
    mutationFn: async (f: File) => {
      setWrong({});
      if (!sent.current) {
        setPct(0);
        const { uploadUrl, uploadId } = await processService.filingUploadUrl(part.selectionId, { fileName: f.name, contentType: f.type, fileSizeBytes: f.size });
        await uploadToPresigned(uploadUrl, f, setPct, leave.current.signal);
        sent.current = uploadId;
      }
      return processService.enterFiling(part.selectionId, { number: no, filedOn: on, uploadId: sent.current, fileName: f.name });
    },
    onSuccess: ({ holderName }) => { const who = holderName ?? 'Somebody else'; toast.success(`Saved. ${who} is asked to check it.`); onDone(`filed, number ${no}. ${who} checks it`); },
    onError: err => {
      if (leave.current.signal.aborted) return;
      const { status = 0, details } = extractApiError(err);
      // The server may have thrown the upload away. No answer, too many tries or a fault of its own: it is still there.
      if (details?.fields ? details.fields.proof : status >= 400 && status < 500 && status !== 429) sent.current = null;
      refused(err);
    },
    onSettled: () => setPct(null),
  });
  const checks = facts.data && `${facts.data.secondName ?? 'Somebody else'} checks it by ${facts.data.checkBy <= cal.today ? 'the end of today' : dmy(facts.data.checkBy)}. The clock runs until then.`;
  return (
    <Modal isOpen onClose={onClose} title="Enter filing" size="sm">
      <Name>{part.name}</Name>
      {part.closing?.sentBack && <p className="dl-say" data-tone="bad"><b style={{ fontWeight: 600 }}>Sent back.</b> {part.closing.sentBack}</p>}
      <div className="dl-field">
        <label htmlFor={`${id}n`}>Government reference number</label>
        <input id={`${id}n`} className="input" maxLength={100} placeholder="As printed on the acknowledgement" aria-describedby={`${id}nn`} value={number} onChange={e => setNumber(e.target.value)} onBlur={() => setLooked(no)} />
        <small id={`${id}nn`} role="status" className="dl-hint dl-late">{wrong.number ?? (used ? `Already used on ${used === 'OTHER' ? 'another component' : `${used.componentName}, ${used.clientName}`}. Check the number.` : '')}</small>
      </div>
      <div className="dl-field">
        <label htmlFor={`${id}d`}>Date it was filed</label>
        <input id={`${id}d`} className="input" type="date" max={cal.today} aria-describedby={`${id}dn`} value={on} onChange={e => setOn(e.target.value)} />
        <small id={`${id}dn`} role="status" className={`dl-hint${wrong.filedOn || year || early ? ' dl-late' : ''}`}>
          {wrong.filedOn ?? (!on ? '' : year ? 'Check the year.' : early ? 'This day has not come yet' : actual && on > actual ? lateWords(actual) : longDay(on))}
        </small>
      </div>
      <div className="dl-field" role="group" aria-labelledby={`${id}p`}>
        <span id={`${id}p`} style={{ display: 'block', marginBottom: 4 }}>Proof</span>
        <FileDropzone file={file} onSelect={f => { setFile(f); sent.current = null; }} disabled={save.isPending} progress={pct} allowed={MANDATE_ALLOWED_TYPES} maxBytes={DOC_MAX_BYTES} accept={MANDATE_ACCEPT} />
        <small role="status" className={`dl-hint${wrong.proof ? ' dl-late' : ''}`}>{wrong.proof ?? 'PDF or photo of the acknowledgement'}</small>
      </div>
      <p className="dl-say" data-tone="wait" role="status">
        {['It is not Completed yet.', checks || 'Somebody else checks it.', missing > 0 && `${missing} of ${part.total} papers ${missing === 1 ? 'is' : 'are'} still missing here.`].filter(Boolean).join(' ')}
      </p>
      <div className="dl-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!no || !on || !!year || early || !file || save.isPending} onClick={() => save.mutate(file!)}><Busy on={save.isPending} say="Sending">Send for checking</Busy></button>
      </div>
    </Modal>
  );
}

/** Two answers. The second needs a reason, which the other person reads. */
function Answer({ ask, hint, missing, no, yes, busy, onNo, onYes }: { ask: string; hint: string; missing: string; no: string; yes: string; busy: boolean; onNo: (why: string) => void; onYes: () => void }) {
  const id = useId();
  const [why, setWhy] = useState('');
  const [told, setTold] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="dl-field">
        <label htmlFor={id}>{ask}</label>
        <input ref={field} id={id} className="input" maxLength={300} placeholder={hint} aria-describedby={`${id}s`} value={why} onChange={e => setWhy(e.target.value)} />
        <small id={`${id}s`} role="status" className="dl-hint dl-late">{told && !why.trim() ? missing : ''}</small>
      </div>
      <div className="dl-foot">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { if (why.trim()) return onNo(why.trim()); setTold(true); field.current?.focus(); }}>{no}</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onYes}><Busy on={busy} say="Saving">{yes}</Busy></button>
      </div>
    </>
  );
}

/** Shows `children` once the server has said what waits; somebody else may have answered it meanwhile. */
function Waiting<T>({ title, part, number, pick, gone, onClose, children }: { title: string; part: Part; number?: string; pick: (f: ClosingFacts) => T | null; gone: string; onClose: () => void; children: (x: T, f: ClosingFacts) => ReactNode }) {
  const { data, isFetching, isError, error, refetch } = useFacts(part, number);
  const x = data && pick(data);
  return (
    <Modal isOpen onClose={onClose} title={title} size="sm">
      <Name>{part.name}</Name>
      {x ? children(x, data) : isFetching ? <LoadingRows rows={4} /> : isError ? <NotLoaded what="details" error={error} again={() => void refetch()} />
        : <><p className="dl-say">{gone}</p><div className="dl-foot"><button type="button" className="btn btn-secondary" onClick={onClose}>Close</button></div></>}
    </Modal>
  );
}

function CheckFiling({ part, onClose, onStale, onDone }: Props) {
  const [, , refused] = useRefusal(onStale);
  const save = useMutation({
    mutationFn: ({ id, wrong }: { id: string; by: string; wrong?: string }) => processService.checkFiling(part.selectionId, { filingId: id, right: !wrong, ...(wrong && { wrong }) }),
    onSuccess: (_, { by, wrong }) => {
      toast.success(wrong ? `Sent back to ${by}, with your reason.` : `${part.name} is Completed.`);
      onDone(wrong ? `sent back to ${by}. ${wrong}` : 'right. Completed');
    },
    onError: refused,
  });
  const actual = part.deadline?.actualDate;
  return (
    <Waiting title="Check the filing" part={part} number={part.closing?.filed?.number} pick={f => f.filing} gone="Nothing waits for a check here any more." onClose={onClose}>
      {(f, { usedOn }) => {
        const by = f.byName ?? 'somebody who has left';
        return (
          <>
            <Facts rows={[
              ['Filed by', by],
              ['Number', <><b style={{ fontWeight: 600 }}>{f.number}</b><br />{usedOn ? <span className="dl-late">Also used on {usedOn === 'OTHER' ? 'another component' : `${usedOn.componentName}, ${usedOn.clientName}`}</span> : 'Not used on any other component'}</>],
              ['Date filed', <>{dmy(f.filedOn)}{actual && <><br />{f.filedOn > actual ? <span className="dl-late">{lateWords(actual)}</span> : f.filedOn === actual ? 'On the Actual Date' : `Before the Actual Date ${dmy(actual)}`}</>}</>],
              ...(part.total ? [['Papers here', `${part.received} of ${part.total}`] as [string, ReactNode]] : []),
              ['Proof', <button type="button" className="dl-link" onClick={() => window.open(`/documents/process-file/${encodeURIComponent(f.id)}/preview`, '_blank', 'noopener')}>{f.file}</button>],
            ]} />
            <p className="dl-say">Look the number up on the government site. Then choose.</p>
            <Answer ask="If something is wrong, what?" hint="Needed only to send it back" missing="Say what is wrong first. The person who filed it will read it." no="Wrong, send back" yes="Right, complete it"
              busy={save.isPending} onNo={wrong => save.mutate({ id: f.id, by, wrong })} onYes={() => save.mutate({ id: f.id, by })} />
          </>
        );
      }}
    </Waiting>
  );
}

function AskToStop({ part, cal, onClose, onStale, onDone }: Props) {
  const id = useId();
  const [why, setWhy] = useState('');
  const [wrong, , refused] = useRefusal(onStale, true);
  const { data } = useFacts(part);
  const who = data?.agreesName ?? null;
  const save = useMutation({
    mutationFn: () => processService.askToStop(part.selectionId, why.trim()),
    onSuccess: ({ answererName }) => { const words = `${answererName ?? 'Another person'} is asked to agree to stop`; toast.success(`${words}. It stays open until then.`); onDone(words); },
    onError: refused,
  });
  return (
    <Modal isOpen onClose={onClose} title="Stop: it will not be filed" size="sm">
      <Name>{part.name}</Name>
      <Facts rows={now(part, cal)} />
      <div className="dl-field">
        <label htmlFor={id}>Why will it not be filed?</label>
        <textarea id={id} className="input" rows={3} maxLength={300} style={{ height: 'auto', padding: '8px 12px' }} placeholder="For example: the client withdrew" value={why} onChange={e => setWhy(e.target.value)} />
        <small role="status" className="dl-hint dl-late">{wrong.reason}</small>
      </div>
      <p className="dl-say" data-tone="wait">{who ?? 'Another person'} has to agree. Until then nothing changes and the clock runs.</p>
      <p className="dl-hint" style={{ marginBottom: 14 }}>
        After that: no more reminders, and the case can be completed without it.{part.deadline && cal.today > part.deadline.actualDate && ' It still says the Actual Date had passed.'} A new government date can open it again.
      </p>
      <div className="dl-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!why.trim() || save.isPending} onClick={() => save.mutate()}><Busy on={save.isPending} say="Sending">{who ? `Ask ${first(who)} to agree` : 'Ask to agree'}</Busy></button>
      </div>
    </Modal>
  );
}

function AgreeToStop({ part, cal, onClose, onStale, onDone }: Props) {
  const [, , refused] = useRefusal(onStale);
  const save = useMutation({
    mutationFn: ({ id, refusal }: { id: string; by: string; refusal?: string }) => processService.answerStop(part.selectionId, { stopId: id, agree: !refusal, ...(refusal && { refusal }) }),
    onSuccess: (_, { by, refusal }) => {
      toast.success(refusal ? `It stays open. ${by} can read why.` : `${part.name} is Stopped.`);
      onDone(refusal ? `kept open. ${refusal}` : 'agreed. Stopped');
    },
    onError: refused,
  });
  return (
    <Waiting title="Agree to stop?" part={part} pick={f => f.stop} gone="Nobody asks to stop this any more." onClose={onClose}>
      {s => {
        const by = s.byName ?? 'Somebody who has left';
        return (
          <>
            <Facts rows={[['Asked by', by], ['Reason', s.reason], ...now(part, cal), ...(part.total ? [['Papers here', `${part.received} of ${part.total}`] as [string, ReactNode]] : [])]} />
            <p className="dl-say" data-tone="wait">If you agree, it will not be filed and no more reminders come. Both names stay in the history.</p>
            <Answer ask="If you do not agree, why?" hint="Needed only to say no" missing={`Say why first. ${by} will read it.`} no="No, keep it open" yes="Agree, stop it"
              busy={save.isPending} onNo={refusal => save.mutate({ id: s.id, by, refusal })} onYes={() => save.mutate({ id: s.id, by })} />
          </>
        );
      }}
    </Waiting>
  );
}

/** A new government date on something finished or stopped. The old round stays as it was. */
function NewRound({ part, cal, onClose, onStale, onDone }: Props) {
  const [draft, setDraft] = useState(NO_DATES);
  const [asking, setAsking] = useState(false);
  const [, , refused] = useRefusal(onStale);
  const save = useMutation({
    mutationFn: () => processService.newRound(part.selectionId, { ...toNewDates(draft, cal), round: part.closing!.round! }),
    onSuccess: () => { toast.success('New round started.'); onDone(`new round, Actual Date ${dmy(draft.actualDate)}`); },
    onError: refused,
  });
  return (
    <Modal isOpen onClose={onClose} title="New government date" size="sm">
      <Name>{part.name}</Name>
      <p className="dl-say">This starts a new round. The old round stays in the history as it is.{part.reopens && ' The case opens again.'}</p>
      <DateFields value={draft} onChange={setDraft} cal={cal} />
      {part.does && <p className="dl-hint" style={{ margin: '0 0 12px' }}>{part.does} does the work again and is asked to press “I have it”.</p>}
      <div className="dl-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={!checkDates(draft, cal).ready || save.isPending} onClick={() => setAsking(true)}><Busy on={save.isPending} say="Saving">Start new round</Busy></button>
      </div>
      {asking && <ConfirmDates items={[{ name: part.name, date: draft.actualDate, source: draft.source.trim(), proposed: draft.proposedDate || null }]} cal={cal} onBack={() => setAsking(false)} onYes={() => { setAsking(false); save.mutate(); }} />}
    </Modal>
  );
}
