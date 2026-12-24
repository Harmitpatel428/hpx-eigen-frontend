import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { send } from '../account/send';
import { knownFirm } from '../auth/session';
import { useCaptcha } from '../forms/captcha';
import { Field, Problem } from '../forms/Field';
import { useDetails } from '../account/useDetails';

export function ForgotPasswordPage() {
  const [firm] = useState(knownFirm);
  const form = useDetails({ email: (useLocation().state as { email?: string } | null)?.email ?? '' });
  const captcha = useCaptcha();
  const [letters, setLetters] = useState(0);
  const { email } = form.values;

  const post = form.run(async () => {
    const details = form.tidy(['email']);
    await send('forgot-password', { ...details, captcha: await captcha.token() });
    form.set('email', details.email);
    setLetters((n) => n + 1);
  });

  // The same words for a known and an unknown address: nobody learns here who has an account.
  if (letters) {
    return (
      <AccountPage firm={firm} title="Check your inbox" lead={<>If <strong>{email}</strong> has an account, a link is on its way. It works for 15 minutes.</>}>
        <div className="account-actions">
          <Problem>{form.problem}</Problem>
          <p className="account-fine" role="status">{letters > 1 && !form.busy ? 'Sent again. It can take a minute.' : 'Nothing there after a minute? Look in the spam folder.'}</p>
          <button type="button" className="action action-quiet" aria-busy={form.busy} onClick={post}>{form.busy ? 'Sending…' : 'Send again'}</button>
          <Link className="action action-quiet" to="/login">Back to sign in</Link>
          {captcha.box}
        </div>
      </AccountPage>
    );
  }
  return (
    <AccountPage firm={firm} title="Forgot your password?" lead="Enter your email. We send you a link to choose a new one.">
      <form ref={form.form} className="account-form" noValidate onSubmit={post} onFocus={captcha.warm}>
        <Problem>{form.problem}</Problem>
        <Field label="Email" type="email" inputMode="email" autoComplete="username" maxLength={254} {...form.bind('email')} />
        {captcha.box}
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Sending…' : 'Send the link'}</button>
        <p className="account-fine"><Link className="plain-link" to="/login">Back to sign in</Link></p>
      </form>
    </AccountPage>
  );
}
