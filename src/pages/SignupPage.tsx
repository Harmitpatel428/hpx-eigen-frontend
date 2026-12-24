import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { DRAFT, type Draft } from '../account/draft';
import { send } from '../account/send';
import { DEFAULT_COLOR } from '../brand/color';
import { Seal } from '../brand/Seal';
import { parse, prefixFrom } from '../domain/identity';
import { useCaptcha } from '../forms/captcha';
import { Field, Problem } from '../forms/Field';
import { useDetails } from '../account/useDetails';
import { FileView, PortalFrame, type PortalFile, type PortalFirm } from '../portal/FileView';

const INKS = { Teal: DEFAULT_COLOR, Navy: '#1E3A8A', Forest: '#1B5E3B', Burgundy: '#7F1D3A', Violet: '#4C2A85', Bronze: '#8A4B14' };
const EMPTY: Draft = { companyName: '', name: '', email: '', phone: '', age: '', color: DEFAULT_COLOR, sent: '' };
const AN_EXAMPLE: PortalFile = { caseNumber: '', state: 'PROCESSING', done: 3, needed: 0, late: false, expected: null, history: [], documents: null, updates: null };

/** The value once typing has paused, so that the seal is engraved per name and not per letter. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const pause = setTimeout(() => setSettled(value), 300); return () => clearTimeout(pause); }, [value]);
  return settled;
}

export function SignupPage() {
  const [start] = useState(() => DRAFT.read(EMPTY));
  const form = useDetails(start);
  const captcha = useCaptcha();
  const [mail, setMail] = useState<'sent' | 'again' | 'failed'>('sent');
  const { values, set } = form;
  useEffect(() => DRAFT.keep(values), [values]);

  const name = parse.companyName(values.companyName) ?? (values.companyName.trim().slice(0, 100) || 'Your firm');
  const settled = useSettled(name);
  const firm: PortalFirm = {
    name, color: values.color, logoUrl: null, language: 'en', welcome: null,
    contact: { email: parse.email(values.email), phone: parse.phone(values.phone), address: null },
  };

  const post = (again = false) => form.run(async () => {
    const details = form.tidy(['companyName', 'name', 'email', 'phone', 'age', 'color']);
    const reply = await send<{ email: string; emailSent: boolean }>('signup', { ...details, captcha: await captcha.token() });
    setMail(!reply.emailSent ? 'failed' : again ? 'again' : 'sent');
    form.setValues((all) => ({ ...all, email: reply.email, sent: 'yes' }));
  });

  const aside = (
    <div className="mini">
      <p>What your clients will see</p>
      <div className="mini-page" inert>
        <PortalFrame firm={firm} lang="en">
          <FileView firm={firm} lang="en" cut="all" sealOf={settled} file={{ ...AN_EXAMPLE, caseNumber: `${prefixFrom(settled)}-7K3M-92QD` }} />
        </PortalFrame>
      </div>
    </div>
  );
  const page = { aside, asideLabel: 'Example of your client portal' };

  if (values.sent) {
    const failed = mail === 'failed';
    return (
      <AccountPage
        {...page} title={failed ? 'We could not send the letter' : 'Check your inbox'}
        lead={failed
          ? <>Your details are safe in this tab. Check the address, then try again: <strong>{values.email}</strong></>
          : <>We sent a link to <strong>{values.email}</strong>. Open it within 24 hours to choose your password and open {name}.</>}
      >
        <div className="account-actions">
          <Problem>{form.problem}</Problem>
          <p className="account-fine" role="status">{mail === 'again' && !form.busy && !form.problem ? 'Sent again. It can take a minute.' : failed ? '' : 'Nothing there after a minute? Look in the spam folder.'}</p>
          <button type="button" className={failed ? 'action' : 'action action-quiet'} aria-busy={form.busy} onClick={post(true)}>{form.busy ? 'Sending…' : 'Send again'}</button>
          <button type="button" className="action action-quiet" onClick={() => set('sent', '')}>Change address</button>
          {captcha.box}
        </div>
      </AccountPage>
    );
  }

  return (
    <AccountPage {...page} title="Open your firm’s account" lead="Your clients will see your firm’s name, not ours.">
      <div className="account-strip" aria-hidden="true">
        <Seal key={settled} name={settled} color={values.color} size={112} cut="all" />
        <p>{name}</p>
      </div>
      <form ref={form.form} className="account-form" noValidate onSubmit={post()} onFocus={captcha.warm}>
        <Problem>{form.problem}</Problem>
        <Field label="Company name" autoComplete="organization" maxLength={100} {...form.bind('companyName')} />
        <Field label="Your name" autoComplete="name" maxLength={80} {...form.bind('name')} />
        <Field label="Email" type="email" inputMode="email" autoComplete="email" maxLength={254} {...form.bind('email')} />
        <Field label="Phone" type="tel" autoComplete="tel" maxLength={40} hint="With the country code if it is not Indian." {...form.bind('phone')} />
        <Field label="Age" className="field-short" inputMode="numeric" autoComplete="off" maxLength={3} hint="You must be 18 or over to open a firm account." {...form.bind('age')} />
        <fieldset className="choice">
          <legend>Your firm’s colour</legend>
          <div>
            {Object.entries(INKS).map(([ink, color]) => (
              <label key={ink} className="swatch" style={{ '--ink': color } as React.CSSProperties} title={ink}>
                <input type="radio" name="color" aria-label={ink} checked={values.color === color} onChange={() => set('color', color)} /><span />
              </label>
            ))}
            <label className={`swatch swatch-other ${Object.values(INKS).includes(values.color) ? '' : 'is-chosen'}`} title="Another colour">
              <input type="color" aria-label="Another colour" value={values.color} onChange={(event) => set('color', event.target.value.toUpperCase())} /><span />
            </label>
          </div>
        </fieldset>
        {captcha.box}
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Sending…' : 'Continue'}</button>
        <p className="account-fine">Next, we email you a link to confirm your address. Already have an account? <Link className="plain-link" to="/login">Sign in</Link></p>
      </form>
    </AccountPage>
  );
}
