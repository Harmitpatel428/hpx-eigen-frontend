/**
 * /mandate/upload?token=… — a firm's client sends the document the firm asked for. No account.
 *
 * The token in the link is the credential: taken out of the address at once, kept in memory only, and sent in the body of
 * a request, never in an address. It also says whose page this is, so nobody can put another firm's name on it.
 */
import { useEffect, useRef, useState } from 'react';
import { Seal } from '../brand/Seal';
import { PortalFrame, PortalLead } from '../portal/FileView';
import { uploadWords } from '../portal/uploadWords';
import { day, words, type Lang } from '../portal/words';
import { mandateService, isScannerUnavailable, isStorageNotConfigured, MANDATE_POLICY, type AllowedContentType, type UploadPageResponse } from '../services/mandate.service';
import '../portal/page/page.css';
import './mandate-upload.css';

type Screen = 'loading' | UploadPageResponse['state'] | 'sent' | 'refused' | 'unknown' | 'unavailable' | 'failed';
/** With `noFile`, `wrongType` and `tooLarge` another file is needed; after the others the same one can be sent again. */
type Problem = 'noFile' | 'wrongType' | 'tooLarge' | 'offline' | 'later' | 'tooMany' | 'failed';
const needsAnother = (problem?: Problem) => problem === 'noFile' || problem === 'wrongType' || problem === 'tooLarge';

/** One digit after the point. Just above the limit it rounds up, so that nobody reads "5.0 MB, the limit is 5 MB". */
const megabytes = (bytes: number) => (bytes > MANDATE_POLICY.MAX_FILE_SIZE_BYTES ? Math.ceil(bytes / 104_857.6) / 10 : Math.max(0.1, bytes / 1_048_576)).toFixed(1);
const replyOf = (error: unknown) => (error as { response?: { status?: number; data?: { code?: string } } })?.response;

export function MandateUploadPage() {
  const [token] = useState(() => new URLSearchParams(location.search).get('token'));
  const [screen, setScreen] = useState<Screen>(token ? 'loading' : 'unknown');
  const [asked, setAsked] = useState<UploadPageResponse>();
  const [chosen, choose] = useState<Lang>();
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState<Problem>();
  const [part, setPart] = useState<number>(); // per cent sent; undefined: not sending
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null), sending = useRef<AbortController>(undefined), acted = useRef(false);
  const firm = asked?.firm ?? null, lang = chosen ?? firm?.language ?? 'en', other = lang === 'en' ? 'hi' : 'en', say = uploadWords[lang];
  const busy = part !== undefined;

  const load = async () => {
    setScreen('loading');
    try {
      const page = await mandateService.uploadPage(token!);
      setAsked(page); setScreen(page.state);
      return page.state;
    } catch (error) { setScreen(replyOf(error)?.status === 404 ? 'unknown' : 'failed'); }
  };
  useEffect(() => {
    history.replaceState({}, '', '/mandate/upload');
    if (token) load();
    return () => sending.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // What someone pressed is gone; whoever listens or uses keys goes on at the new headline.
  useEffect(() => { if (acted.current && screen !== 'loading') (document.querySelector<HTMLElement>('.portal-title') ?? document.querySelector<HTMLElement>('.portal-name'))?.focus(); }, [screen]);

  const pick = (next?: File) => {
    if (!next || busy) return;
    const known = MANDATE_POLICY.ALLOWED_CONTENT_TYPES.includes(next.type as AllowedContentType) && next.size > 0;
    setFile(next); setProblem(!known ? 'wrongType' : next.size > MANDATE_POLICY.MAX_FILE_SIZE_BYTES ? 'tooLarge' : undefined);
  };

  const send = async () => {
    if (sending.current) return; // `busy` comes too late for a second press before the page is drawn again
    if (!file || needsAnother(problem)) { if (!file) setProblem('noFile'); input.current?.focus(); return; }
    setProblem(undefined); setPart(0); acted.current = true;
    const { signal } = sending.current = new AbortController();
    try {
      const { uploadUrl, uploadId } = await mandateService.requestUploadUrl({ token: token!, fileName: file.name, contentType: file.type as AllowedContentType, fileSizeBytes: file.size });
      await mandateService.uploadToPresigned(uploadUrl, file, setPart, signal);
      setPart(100);
      await mandateService.confirmUpload({ token: token!, uploadId, fileName: file.name });
      setScreen('sent');
    } catch (error) {
      if (signal.aborted) return;
      const reply = replyOf(error);
      if (isStorageNotConfigured(error)) setScreen('unavailable');
      else if (reply?.data?.code === 'FILE_REJECTED') setScreen('refused'); // the server closed the link
      else if ([404, 409, 410, 422].includes(reply?.status ?? 0)) { if (await load() === 'OPEN') setProblem('failed'); } // used, replaced or run out meanwhile
      else setProblem(reply?.status === 400 ? 'wrongType' // its content is not what its name says
        : reply?.status === 429 ? 'tooMany' : isScannerUnavailable(error) ? 'later' : !reply && /^network/i.test((error as Error).message) ? 'offline' : 'failed');
    }
    sending.current = undefined; setPart(undefined);
  };

  const name = firm?.name ?? '';
  const message = (title: string, line: string) => <PortalLead firm={firm} title={title}><p className="portal-first">{line}</p></PortalLead>;
  const content = {
    loading: () => <p className="portal-wait">{words[lang].loading}</p>,
    OPEN: () => (
      <PortalLead firm={firm} title={say.title(asked!.document)}>
        <p className="portal-first">{say.why}</p>
        <p>{say.until(day(asked!.until))}</p>
        <div className="portal-form">
          <div className="field">
            <label htmlFor="upload">{say.label}</label>
            <label className="upload-box" data-over={over || undefined} data-wrong={needsAnother(problem) || undefined}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}>
              <input ref={input} id="upload" type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} aria-describedby={problem && 'upload-note'} onChange={(e) => pick(e.target.files?.[0])} />
              {file ? <><strong>{file.name}</strong><span>{megabytes(file.size)} MB{!busy && <>{' · '}<u>{say.other}</u></>}</span></>
                : <><strong><u>{say.choose}</u><span className="upload-drop">{say.drop}</span></strong><span>{say.rules}</span></>}
              {busy && <i style={{ inlineSize: `${part}%` }} />}
            </label>
            {problem && <p id="upload-note" className="field-error" role="alert">{problem === 'tooLarge' ? say.tooLarge(megabytes(file!.size)) : say[problem]}</p>}
          </div>
          <button type="button" className="action action-named" aria-busy={busy} onClick={send}>{!busy ? say.send(name) : part! < 100 ? `${say.sending} ${part}%` : say.checking}</button>
          <span className="portal-unseen" role="status">{busy && (part! < 100 ? say.sending : say.checking)}</span>
        </div>
      </PortalLead>
    ),
    sent: () => (
      <PortalLead firm={firm} title={say.sent}>
        <p className="portal-first">{say.sentWhy(name)}</p>
        <p>{say.close}</p>
        <section className="file-rows upload-done"><h3>{words[lang].documents}</h3><ul><li><span>{asked!.document}</span><span className="file-mark">{say.received}</span></li></ul></section>
      </PortalLead>
    ),
    RECEIVED: () => message(say.already, say.alreadyWhy(name)),
    EXPIRED: () => message(say.expired, say.askNew(name)),
    OVER: () => message(say.over, say.askNew(name)),
    refused: () => message(say.refused, say.refusedWhy(name)),
    unknown: () => message(say.unknown, say.unknownWhy),
    unavailable: () => message(say.unavailable, say.unavailableWhy(name)),
    failed: () => <PortalLead firm={null} title={words[lang].failed}><p>{words[lang].failedWhy}</p><button type="button" className="action portal-again" onClick={load}>{words[lang].again}</button></PortalLead>,
  }[screen]();

  return (
    <div className="upload-page">
      <PortalFrame firm={firm} lang={lang} tools={<button type="button" className="portal-tool" lang={other} onClick={() => choose(other)}>{other === 'hi' ? 'हिन्दी' : 'English'}</button>}>
        {content}
        <div className="portal-seal is-wide" aria-hidden="true"><div>{screen !== 'loading' && <Seal name={firm?.name ?? 'HPX Eigen'} color={firm?.color} size={440} />}</div></div>
      </PortalFrame>
    </div>
  );
}
