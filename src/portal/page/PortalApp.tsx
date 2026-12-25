import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Seal } from '../../brand/Seal';
import { useCaptcha } from '../../forms/captcha';
import { Field, Problem } from '../../forms/Field';
import { showPhone } from '../../forms/phone';
import { clock, Refused } from '../../forms/refused';
import { useForm } from '../../forms/useForm';
import { Crash } from '../../services/reports';
import { FileView, PortalFrame, PortalLead, type PortalFile, type PortalFirm } from '../FileView';
import { lead, words, type Lang } from '../words';
import './page.css';

type Firm = PortalFirm & { open: boolean; casePrefix?: string };
interface Opened { token?: string; endsIn: number; firm: Firm; file: PortalFile }
/** What this tab remembers. Without a token its time is over, and only the Case ID is left. */
interface Visit { at: string | null; caseId: string; token?: string; until?: number }

interface Page {
  screen: 'loading' | 'form' | 'file' | 'hidden' | 'over' | 'shut' | 'nowhere' | 'failed';
  firm: Firm | null;
  file?: PortalFile;
  checked?: Date;
  /** Why the file on the screen may be older than it looks. */
  stale?: 'offline' | 'other';
  /** Read out by screen readers: the file moved on, or it was closed. */
  news?: 'moved' | 'closed';
  cut?: 'all' | 'newest';
}

/** The firm's address in the link, its own web address, or null on the page that belongs to no firm. */
const whose = () => /^\/p\/([^/]+)\/?$/.exec(location.pathname)?.[1] ?? (location.pathname === '/file' ? location.hostname : null);

/** An answer without what every screen draws is not our server's, whatever its status says. */
const whole = (path: string, data: any) => path === 'sign-out' || !!(path === 'open' || path === 'file' ? data?.file?.history && data.firm?.contact : data?.contact);

async function ask<T>(path: string, { body, token }: { body?: object; token?: string } = {}): Promise<T> {
  const reply = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/v1/portal/${path}`, {
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), keepalive: path === 'sign-out', signal: AbortSignal.timeout(20_000),
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
  }).catch(() => undefined);
  if (!reply) throw new Refused('', { code: 'OFFLINE' });
  const data = reply.status === 204 ? null : await reply.json().catch(() => undefined);
  if (!reply.ok || !whole(path, data)) throw new Refused('', { code: (reply.status < 500 && data?.code) || 'OTHER', until: data?.details?.until });
  return data;
}

/** The firm, as portal.html asked for it before this program was there: only at the page's own address, and only once. */
function early(): Promise<Firm> | undefined {
  const page = window as { firm?: Promise<Firm> }, { firm } = page;
  delete page.firm;
  return import.meta.env.VITE_API_URL ? undefined : firm;
}

const KEPT = 'portal', LANGUAGE = 'portal:language';
const inStorage = (work: () => string | null | void) => { try { return work() ?? null; } catch { return null; } }; // blocked: a reload asks again
const codeOf = (caseId: string) => caseId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(-8);

/** The visit this tab kept, if it belongs to this address and the link does not name another file. */
function keptVisit(at: string | null, linked: string): Visit | undefined {
  try {
    const visit = JSON.parse(sessionStorage.getItem(KEPT)!) as Visit | null;
    return visit?.at === at && typeof visit.caseId === 'string' && (!linked || codeOf(linked) === codeOf(visit.caseId)) ? visit : undefined;
  } catch { return undefined; } // blocked or damaged
}

const WIDE = '(min-width: 960px)';
const useWide = () => useSyncExternalStore((tell) => { const wide = window.matchMedia?.(WIDE); wide?.addEventListener('change', tell); return () => wide?.removeEventListener('change', tell); }, () => !!window.matchMedia?.(WIDE).matches);

/** The right half of a wide window, beside every screen but the file itself. */
const RightHalf = ({ firm, empty }: { firm: Firm | null; empty?: boolean }) => <div className="portal-seal is-wide" aria-hidden="true"><div>{!empty && <Seal name={firm?.name ?? 'HPX Eigen'} color={firm?.color} size={440} />}</div></div>;

const Failed = ({ firm, lang, again }: { firm: Firm | null; lang: Lang; again(): void }) => (
  <PortalLead firm={firm} title={words[lang].failed}><p>{words[lang].failedWhy}</p><button type="button" className="action portal-again" onClick={again}>{words[lang].again}</button></PortalLead>
);

/** In place of a program that broke. Without the firm, whose data may be what broke it. */
function Broken() {
  const lang = document.documentElement.lang === 'hi' ? 'hi' : 'en';
  return <PortalFrame firm={null} lang={lang}><Failed firm={null} lang={lang} again={() => location.reload()} /><RightHalf firm={null} /></PortalFrame>;
}

export const PortalApp = () => <Crash fallback={<Broken />}><Portal /></Crash>;

function Portal() {
  const [at] = useState(whose);
  const [linked] = useState(() => { const link = new URLSearchParams(location.search); return link.get('id') ?? link.get('caseId') ?? ''; });
  const [page, setPage] = useState<Page>({ screen: 'loading', firm: null });
  const [chosen, choose] = useState(() => inStorage(() => localStorage.getItem(LANGUAGE)));
  const visit = useRef<Visit>(undefined);
  const form = useForm({ caseId: linked, phone: '' });
  const captcha = useCaptcha();
  const wide = useWide();
  const { screen, firm, file, checked } = page;
  const lang: Lang = chosen === 'en' || chosen === 'hi' ? chosen : firm?.language ?? 'en', other = lang === 'en' ? 'hi' : 'en';
  const say = words[lang];

  const remember = (next?: Visit) => {
    visit.current = next;
    inStorage(() => (next ? sessionStorage.setItem(KEPT, JSON.stringify(next)) : sessionStorage.removeItem(KEPT)));
  };

  const opened = ({ token, endsIn, firm, file }: Opened) => {
    remember({ at, caseId: file.caseNumber, token: token ?? visit.current?.token, until: Date.now() + endsIn * 1000 });
    setPage((was) => ({
      screen: 'file', firm, file, checked: new Date(),
      news: was.file && lead(lang, firm.name, was.file).title !== lead(lang, firm.name, file).title ? 'moved' : undefined,
      cut: token ? 'all' : was.file && file.done > was.file.done ? 'newest' : was.cut,
    }));
  };

  const hide = () => { if (!visit.current) return; remember({ at, caseId: visit.current.caseId }); setPage(({ firm }) => ({ screen: 'hidden', firm })); };

  const refresh = async () => {
    const token = visit.current?.token;
    if (!token) return;
    const result = await ask<Opened>('file', { token }).catch((error: Refused) => error);
    if (visit.current?.token !== token) return; // closed or hidden meanwhile
    if (!(result instanceof Refused)) opened(result);
    else if (result.code === 'SESSION_EXPIRED') hide();
    else if (result.code === 'PORTAL_CLOSED') { remember(); setPage(({ firm }) => ({ screen: 'shut', firm })); }
    else setPage((was) => ({ ...was, stale: result.code === 'OFFLINE' ? 'offline' : 'other' }));
  };

  const start = async () => {
    setPage({ screen: 'loading', firm: null });
    visit.current = keptVisit(at, linked);
    const { token } = visit.current ?? {};
    const [whom, what] = await Promise.allSettled([
      at ? early() ?? ask<Firm>(`firm?at=${encodeURIComponent(at)}`) : null,
      token ? ask<Opened>('file', { token }) : null,
    ]);
    if (what.status === 'fulfilled' && what.value) return opened(what.value);
    if (whom.status === 'rejected') return setPage({ screen: whom.reason?.code === 'RESOURCE_NOT_FOUND' || whom.reason?.code === 'NOT_FOUND' ? 'nowhere' : 'failed', firm: null });
    const firm = whom.value;
    if ((firm && !firm.open) || (what.status === 'rejected' && what.reason?.code === 'PORTAL_CLOSED')) return setPage({ screen: 'shut', firm });
    if (what.status === 'rejected' && what.reason?.code !== 'SESSION_EXPIRED') return setPage({ screen: 'failed', firm });
    if (visit.current) remember({ at, caseId: visit.current.caseId });
    setPage({ screen: visit.current ? 'hidden' : 'form', firm });
  };
  useEffect(() => { start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once

  /** While a file is open: hide it on time, and ask for news once a minute, only while someone looks. */
  useEffect(() => {
    if (screen !== 'file') return;
    const over = () => Date.now() >= (visit.current?.until ?? Infinity);
    const look = () => { if (over()) hide(); else if (document.visibilityState === 'visible') refresh(); };
    const end = setTimeout(hide, visit.current!.until! - Date.now());
    const poll = setInterval(look, 60_000 + Math.random() * 5000);
    const events: [EventTarget, string][] = [[document, 'visibilitychange'], [window, 'online'], [window, 'offline'], [window, 'pageshow']];
    for (const [on, name] of events) on.addEventListener(name, look);
    return () => { clearTimeout(end); clearInterval(poll); for (const [on, name] of events) on.removeEventListener(name, look); };
  }, [screen, checked]); // eslint-disable-line react-hooks/exhaustive-deps -- each check sets the times anew

  // Back to a page the browser kept, and a later page closed the file or opened another one: nothing of the old one stays.
  useEffect(() => {
    const back = ({ persisted }: PageTransitionEvent) => {
      if (persisted && visit.current && inStorage(() => sessionStorage.getItem(KEPT)) !== JSON.stringify(visit.current)) start();
    };
    addEventListener('pageshow', back);
    return () => removeEventListener('pageshow', back);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once

  // A new screen, except the first one: from the top, and a screen reader starts at what it says.
  const shown = useRef(false);
  useEffect(() => {
    if (screen === 'loading') return;
    if (shown.current) { scrollTo?.(0, 0); (document.querySelector<HTMLElement>('.portal-title') ?? document.querySelector<HTMLElement>('.portal-name'))?.focus({ preventScroll: true }); }
    shown.current = true;
  }, [screen]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const send = form.run(async () => {
    const before = visit.current, caseId = before?.caseId ?? form.values.caseId.trim(), phone = form.values.phone.trim();
    if (!caseId || !phone) throw new Refused('', { fields: { ...(!caseId && { caseId: '!' }), ...(!phone && { phone: '!' }) } });
    try {
      const reply = await captcha.guard((token) => ask<Opened>('open', { body: { at, caseId, phone, ...(token && { captcha: token }) } }));
      if (visit.current !== before) return; // "Open another file" was quicker
      opened(reply);
      form.setValues({ caseId: '', phone: '' });
    } catch (error) {
      if (visit.current !== before) return;
      const screen = { CASE_CLOSED: 'over', PORTAL_CLOSED: 'shut' }[(error as Refused).code] as Page['screen'] | undefined;
      if (!screen) throw error;
      setPage(({ firm }) => ({ screen, firm }));
    }
  });

  /** Nothing private is left on the screen or in the tab before the server has even heard of it. */
  const close = (news?: 'closed') => {
    const token = visit.current?.token;
    remember();
    form.setValues({ caseId: '', phone: '' });
    form.clear();
    setPage(({ firm }) => ({ screen: 'form', firm: at ? firm : null, news }));
    if (token) ask('sign-out', { body: {}, token }).catch(() => {}); // unheard, the session ends by itself after 15 minutes
  };

  const refused = form.refused && !Object.keys(form.refused.fields).length ? form.refused : undefined;
  const call = firm?.contact.phone && showPhone(firm.contact.phone).replaceAll(' ', '\u00A0');
  const problem = refused && (say.refused[refused.code] ?? say.refused.OTHER)({ firm: firm?.name, until: refused.until && clock(refused.until), call });
  const phone = form.bind('phone'), caseId = form.bind('caseId');
  const questions = (withCaseId: boolean) => (
    <form ref={form.form} className="portal-form" onSubmit={send} noValidate>
      {withCaseId && <Field label={say.caseId} {...caseId} error={caseId.error && say.noCaseId} placeholder={`${firm?.casePrefix ?? 'HPX'}-XXXX-XXXX`} maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
      <Field label={say.phone} {...phone} error={phone.error && say.noPhone} hint={say.phoneHint(firm?.name)} type="tel" maxLength={30} autoComplete="tel" />
      <Problem>{problem}</Problem>
      {captcha.box}
      <button className="action" aria-busy={form.busy}>{say.show}</button>
    </form>
  );
  const another = <p><button type="button" className="plain-link" onClick={() => close()}>{say.another}</button></p>;

  const content = {
    loading: () => <p className="portal-wait">{say.loading}</p>,
    form: () => <PortalLead firm={firm} title={say.where}>{firm?.welcome && <p>{firm.welcome}</p>}{questions(true)}</PortalLead>,
    hidden: () => (
      <PortalLead firm={firm} title={say.hidden}>
        <p>{say.hiddenWhy}</p>
        <p className="file-id">{say.caseId} <span translate="no">{visit.current?.caseId}</span></p>
        {questions(false)}
        {another}
      </PortalLead>
    ),
    over: () => <PortalLead firm={firm} title={say.over}><p>{say.overWhy(firm?.name)}</p>{another}</PortalLead>,
    shut: () => <PortalLead firm={firm} title={say.shut}><p>{say.shutWhy(firm?.name)}</p></PortalLead>,
    nowhere: () => <PortalLead firm={null} title={say.nowhere}><p>{say.nowhereWhy}</p><p><a className="plain-link" href="/client-portal">{say.find}</a></p></PortalLead>,
    failed: () => <Failed firm={firm} lang={lang} again={start} />,
    file: () => <FileView firm={firm!} file={file!} lang={lang} cut={page.cut} sealSize={wide ? 440 : 320} />,
  }[screen]();

  const note = page.news === 'closed' ? say.closed : page.stale && checked ? say.checked(page.stale === 'offline', clock(checked)) : '';
  const tools = (
    <>
      {screen === 'file' && <button type="button" className="portal-tool" onClick={() => close('closed')}>{say.close}</button>}
      {/* always outermost, so that a second tap on the same place never closes the file */}
      <button type="button" className="portal-tool" lang={other} onClick={() => { choose(other); inStorage(() => localStorage.setItem(LANGUAGE, other)); }}>{other === 'hi' ? 'हिन्दी' : 'English'}</button>
    </>
  );
  return (
    <PortalFrame firm={firm} lang={lang} tools={tools}>
      <p className={note ? 'portal-note' : 'portal-unseen'} role="status">{note || (page.news && file ? lead(lang, firm!.name, file).title : '')}</p>
      {content}
      {screen !== 'file' && <RightHalf firm={firm} empty={screen === 'loading'} />}
    </PortalFrame>
  );
}
