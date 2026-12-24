import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { send } from '../account/send';
import { enter, keepSession, knownFirm, rememberFirm, type KnownFirm, type Opened } from '../auth/session';
import { useCaptcha } from '../forms/captcha';
import { Field, PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { useDetails } from '../account/useDetails';

type Detail = 'name' | 'phone' | 'age';
interface Lacking { missing: Detail[]; token: string; firm: KnownFirm }

export function LoginPage() {
  const [firm, setFirm] = useState(knownFirm);
  const [lacking, setLacking] = useState<Lacking>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [letter, setLetter] = useState(false);
  const captcha = useCaptcha();
  const form = useDetails({ email: '', password: '', name: '', phone: '', age: '' });
  const { email, password } = form.values;

  const open = async (session: Opened) => { keepSession(session); await enter(); };

  const signIn = form.run(async () => {
    const details = form.tidy(['email'], { password: password ? null : 'Enter your password.' });
    try {
      const { data } = await send<{ data: Opened | Lacking }>('login', { ...details, password, asks: true, captcha: await captcha.token() });
      if ('missing' in data) return setLacking(data);
      await open(data);
    } catch (error) {
      if (error instanceof Refused && error.code === 'EMAIL_NOT_VERIFIED') { setLetter(false); return setUnconfirmed(true); }
      throw error;
    }
  });

  const complete = form.run(async () => {
    const { missing, token } = lacking!;
    const details = form.tidy(missing);
    let session: Opened;
    try { session = (await send<{ data: Opened }>('complete-details', { token, ...details })).data; } catch (error) {
      if (!(error instanceof Refused) || error.code !== 'AUTHENTICATION_FAILED') throw error;
      setLacking(undefined);
      throw new Refused('That took longer than ten minutes. Sign in again.');
    }
    await open(session);
  });

  const sendLink = form.run(async () => { await send('resend-verification', form.tidy(['email'])); setLetter(true); });

  if (lacking) {
    const { missing } = lacking;
    return (
      <AccountPage firm={lacking.firm} title={missing.length === 1 ? 'One detail is missing' : `${missing.length === 2 ? 'Two' : 'Three'} details are missing`} lead={`${lacking.firm.name} needs them for everyone who works here. You are asked once.`}>
        <form key="details" ref={form.form} className="account-form" noValidate onSubmit={complete}>
          <Problem>{form.problem}</Problem>
          {missing.includes('name') && <Field label="Your name" autoComplete="name" maxLength={80} {...form.bind('name')} />}
          {missing.includes('phone') && <Field label="Phone" type="tel" autoComplete="tel" maxLength={40} hint="With the country code if it is not Indian." {...form.bind('phone')} />}
          {missing.includes('age') && <Field label="Age" className="field-short" inputMode="numeric" autoComplete="off" maxLength={3} hint="You must be 18 or over to use this account." {...form.bind('age')} />}
          <button className="action" aria-busy={form.busy}>{form.busy ? 'Saving…' : 'Continue'}</button>
        </form>
      </AccountPage>
    );
  }

  if (unconfirmed) {
    return (
      <AccountPage firm={firm} title="Confirm your email first" lead={<>Open the link we sent to <strong>{email}</strong>, then sign in.</>}>
        <div className="account-actions">
          <Problem>{form.problem}</Problem>
          <p className="account-fine" role="status">{letter && !form.busy ? 'A new link is on its way. It can take a minute.' : ''}</p>
          <button type="button" className="action" aria-busy={form.busy} onClick={sendLink}>{form.busy ? 'Sending…' : 'Send a new link'}</button>
          <button type="button" className="action action-quiet" onClick={() => setUnconfirmed(false)}>Back to sign in</button>
        </div>
      </AccountPage>
    );
  }

  return (
    <AccountPage firm={firm} title={firm ? `Sign in to ${firm.name}` : 'Sign in'}>
      <form key="sign-in" ref={form.form} className="account-form" noValidate onSubmit={signIn} onFocus={captcha.warm}>
        <Problem>{form.problem}</Problem>
        <Field label="Email" type="email" inputMode="email" autoComplete="username" maxLength={254} {...form.bind('email')} />
        <PasswordField label="Password" autoComplete="current-password" {...form.bind('password')} />
        {captcha.box}
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="account-links account-fine">
          <Link className="plain-link" to="/forgot-password" state={{ email }}>Forgot password?</Link>
          {firm
            ? <button type="button" className="plain-link" onClick={() => { rememberFirm(null); setFirm(null); }}>Not {firm.name}?</button>
            : <Link className="plain-link" to="/signup">Open a firm account</Link>}
        </p>
      </form>
    </AccountPage>
  );
}
