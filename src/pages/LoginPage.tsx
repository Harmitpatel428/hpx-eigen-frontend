import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { HpxPage } from '../account/HpxPage';
import { send } from '../account/send';
import { useDetails } from '../account/useDetails';
import { enter, keepSession, knownDevices, knownFirm, placeFor, rememberDevice, rememberFirm, type KnownFirm, type Opened } from '../auth/session';
import { useCaptcha } from '../forms/captcha';
import { Field, PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { tokenStorage } from '../auth/storage/tokenStorage';
import { formatDateDMY } from '../utils/crm';

type Detail = 'name' | 'phone' | 'age';
interface Lacking { missing: Detail[]; token: string; firm: KnownFirm }
/** This person is new on this device: a code is on its way to their email. */
interface CodeSent { codeSent: true; token: string }
/** The email and password fit an account in each of these firms. `id` is the account, `token` opens it. */
interface Choice { firms: { id: string; name: string; lastSignedIn: string | null; token: string; device?: string }[] }
type Answer = Opened | Lacking | Choice;
interface Waiting { token: string; email: string; keep: boolean }

const COUNT = ['no', 'one', 'two', 'three', 'four', 'five']; // the server reads no more
const EMPTY = { email: '', password: '', code: '', name: '', phone: '', age: '' };
/** After these answers the code is worth nothing. */
const OVER = ['CODE_GONE', 'INVALID_CREDENTIALS', 'FIRM_CLOSED', 'ACCOUNT_DISABLED'];

// The code step outlives a reload, because a phone drops the page while its owner reads the email. The password is never kept.
const WAITING = 'hpx:sign-in';
function kept(): Waiting | undefined {
  try {
    const waiting = JSON.parse(sessionStorage.getItem(WAITING) ?? 'null');
    return waiting?.until > Date.now() ? waiting : undefined;
  } catch { return undefined; }
}
function keepWaiting(waiting?: Waiting): void {
  try {
    if (waiting) sessionStorage.setItem(WAITING, JSON.stringify({ ...waiting, until: Date.now() + 10 * 60_000 })); // as long as the code
    else sessionStorage.removeItem(WAITING);
  } catch { /* no storage: a reload starts again */ }
}

export function LoginPage() {
  const { state } = useLocation();
  const [firm, setFirm] = useState(knownFirm);
  const [waiting, setWaiting] = useState(kept);
  const [keep, setKeep] = useState(waiting?.keep ?? false);
  const [lacking, setLacking] = useState<Lacking>();
  const [choice, setChoice] = useState<Choice>();
  const [chosen, setChosen] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [letter, setLetter] = useState<'sending' | 'sent'>();
  const captcha = useCaptcha();
  const form = useDetails({ ...EMPTY, email: waiting?.email ?? '' });
  const { email, password, code } = form.values;

  useEffect(() => { // The second letter can go missing too.
    if (letter !== 'sent') return;
    const timer = setTimeout(() => setLetter(undefined), 30_000);
    return () => clearTimeout(timer);
  }, [letter]);

  useEffect(() => { // Everyone's tabs end up here when a session is over. Signing in on one of them opens the others again.
    const elsewhere = ({ key, newValue }: StorageEvent) => {
      const person = key === 'auth:tokens' && newValue && tokenStorage.get()?.userId;
      if (person) void enter(placeFor(person, state));
    };
    window.addEventListener('storage', elsewhere);
    return () => window.removeEventListener('storage', elsewhere);
  }, [state]);

  const wait = (next?: Waiting) => { setWaiting(next); keepWaiting(next); };

  const attempt = (work: () => Promise<unknown>) => form.run(async () => {
    try { await work(); } catch (error) {
      if (error instanceof Refused && OVER.includes(error.code)) wait();
      throw error;
    }
  });

  const go = async (data: Answer) => {
    wait();
    if ('firms' in data) {
      for (const { id, device } of data.firms) rememberDevice(id, device);
      return setChoice(data);
    }
    if ('missing' in data) { setChoice(undefined); return setLacking(data); }
    keepSession(data);
    await enter(placeFor(data.user.id, state));
  };

  /** Email and password. Repeated for every new code. */
  const ask = async () => {
    const details = form.tidy(['email'], { password: password ? null : 'Enter your password.' });
    try {
      const { data } = await captcha.guard((token) => send<{ data: Answer | CodeSent }>('login', { ...details, password, asks: true, keep, devices: knownDevices(), captcha: token }));
      if (!('codeSent' in data)) return await go(data);
      form.set('code', '');
      wait({ token: data.token, email: details.email, keep });
    } catch (error) {
      if (error instanceof Refused && error.code === 'EMAIL_NOT_VERIFIED') return setUnconfirmed(true);
      throw error;
    }
  };

  const signIn = attempt(ask);

  const sendAgain = attempt(async () => {
    if (!password) { wait(); throw new Refused('Enter your password again to get a new code.'); } // after a reload
    setLetter('sending');
    try { await ask(); } catch (error) { setLetter(undefined); throw error; }
    setLetter('sent');
    form.form.current?.querySelector('input')?.focus();
  });

  const checkCode = attempt(async () => {
    const digits = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(digits)) throw new Refused('', { fields: { code: 'Enter the 6 digits from the email.' } });
    try { await go((await send<{ data: Answer }>('login/code', { token: waiting!.token, code: digits, keep: waiting!.keep })).data); } catch (error) {
      if (error instanceof Refused && error.code === 'WRONG_CODE') form.set('code', '');
      throw error;
    }
  });

  const tookTooLong = (error: unknown) => {
    if (!(error instanceof Refused) || error.code !== 'AUTHENTICATION_FAILED') throw error;
    setLacking(undefined); setChoice(undefined);
    throw new Refused('That took longer than ten minutes. Sign in again.');
  };

  const open = (token: string) => attempt(async () => {
    setChosen(token);
    try { await go((await send<{ data: Opened | Lacking }>('login/firm', { token })).data); } catch (error) { tookTooLong(error); }
  });

  const complete = attempt(async () => {
    const { missing, token } = lacking!;
    const details = form.tidy(missing);
    try { await go((await send<{ data: Opened }>('complete-details', { token, ...details })).data); } catch (error) { tookTooLong(error); }
  });

  const sendLink = form.run(async () => {
    const details = form.tidy(['email']);
    await captcha.guard((token) => send('resend-verification', { ...details, captcha: token }));
    setLetter('sent');
  });
  const startAgain = (values = form.values) => form.run(async () => { wait(); setChoice(undefined); setUnconfirmed(false); setLetter(undefined); form.setValues(values); });

  if (lacking) {
    const { missing } = lacking;
    return (
      <HpxPage title={missing.length === 1 ? 'One detail is missing' : `${missing.length === 2 ? 'Two' : 'Three'} details are missing`} lead={`${lacking.firm.name} needs ${missing.length === 1 ? 'it' : 'them'} from everyone who works here. You are asked once.`}>
        <form key="details" ref={form.form} className="account-form" noValidate onSubmit={complete}>
          <Problem>{form.problem}</Problem>
          {missing.includes('name') && <Field label="Your name" autoComplete="name" maxLength={80} {...form.bind('name')} />}
          {missing.includes('phone') && <Field label="Phone" type="tel" autoComplete="tel" maxLength={40} hint="With the country code if it is not Indian." {...form.bind('phone')} />}
          {missing.includes('age') && <Field label="Age" className="field-short" inputMode="numeric" autoComplete="off" maxLength={3} hint="You must be 18 or over to use this account." {...form.bind('age')} />}
          <button className="action" aria-busy={form.busy}>{form.busy ? 'Saving…' : 'Continue'}</button>
        </form>
      </HpxPage>
    );
  }

  if (choice) {
    return (
      <HpxPage title="Which firm?" lead={<><strong>{email.trim().toLowerCase()}</strong> has an account in {COUNT[choice.firms.length]} firms.</>}>
        <ul className="firm-list">
          {form.problem && <li><Problem>{form.problem}</Problem></li>}
          {choice.firms.map(({ id, name, lastSignedIn, token }) => (
            <li key={id}>
              <button type="button" className="firm-choice" aria-busy={form.busy && chosen === token} onClick={open(token)}>
                <span><b>{name}</b><small>{form.busy && chosen === token ? 'Opening…' : lastSignedIn ? `Last signed in ${formatDateDMY(lastSignedIn)}` : 'Not signed in yet'}</small></span>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
              </button>
            </li>
          ))}
        </ul>
        <p className="account-links account-fine"><button type="button" className="plain-link" onClick={startAgain(EMPTY)}>Use another email</button></p>
      </HpxPage>
    );
  }

  if (unconfirmed) {
    return (
      <HpxPage title="Confirm your email first" lead={<>Open the link we sent to <strong>{email}</strong>, then sign in.</>}>
        <div className="account-actions">
          <Problem>{form.problem}</Problem>
          <p className="account-fine" role="status">{letter && !form.busy ? 'A new link is on its way. It can take a minute.' : ''}</p>
          {captcha.box}
          <button type="button" className="action" aria-busy={form.busy} onClick={sendLink}>{form.busy ? 'Sending…' : 'Send a new link'}</button>
          <button type="button" className="action action-quiet" onClick={startAgain()}>Back to sign in</button>
        </div>
      </HpxPage>
    );
  }

  if (waiting) {
    return (
      <HpxPage title="Check your email" lead={<>We sent a 6-digit code to <strong>{waiting.email}</strong>. We ask once on every new device.</>}>
        <form key="code" ref={form.form} className="account-form" noValidate onSubmit={checkCode}>
          <Problem>{form.problem}</Problem>
          <Field label="Code" className="hpx-code" inputMode="numeric" autoComplete="one-time-code" maxLength={20} autoFocus aria-describedby="lead" {...form.bind('code')} />
          {captcha.box}
          <button className="action" aria-busy={form.busy}>{form.busy && letter !== 'sending' ? 'Checking…' : 'Sign in'}</button>
          <p className="account-links account-fine">
            <span role="status">
              {letter === 'sent' ? 'A new code is on its way.' : <button type="button" className="plain-link" onClick={sendAgain}>{letter ? 'Sending…' : 'Send a new code'}</button>}
            </span>
            <button type="button" className="plain-link" onClick={startAgain(EMPTY)}>Use another email</button>
          </p>
        </form>
      </HpxPage>
    );
  }

  return (
    <HpxPage title={firm ? 'Welcome back' : 'Sign in'} firm={firm?.name}>
      <form key="sign-in" ref={form.form} className="account-form" noValidate onSubmit={signIn}>
        <Problem>{form.problem}</Problem>
        <Field label="Email" type="email" inputMode="email" autoComplete="username" maxLength={254} {...form.bind('email')} />
        <PasswordField label="Password" autoComplete="current-password" {...form.bind('password')} />
        {captcha.box}
        <label className="tick"><input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} />Keep me signed in for 30 days</label>
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="account-links account-fine">
          <Link className="plain-link" to="/forgot-password" state={{ email }}>Forgot password?</Link>
          {firm && <button type="button" className="plain-link" onClick={() => { rememberFirm(null); setFirm(null); }}>Not your firm?</button>}
        </p>
        {/* No link to /signup: staff must never meet the form that asks for a firm's name. New firms get its address from HPX Eigen. */}
        {!firm && <p className="account-fine">New here? Your firm’s admin sends you an invitation by email.</p>}
      </form>
    </HpxPage>
  );
}
