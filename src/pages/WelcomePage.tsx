import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { DRAFT } from '../account/draft';
import { send } from '../account/send';
import { keepSession, type Firm, type Opened } from '../auth/session';
import { Seal } from '../brand/Seal';
import { passwordProblem, PASSWORD_RULE } from '../domain/password';
import { PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { useForm } from '../forms/useForm';
import { PortalLink } from '../portal/PortalLink';

interface Waiting { companyName: string; name: string; email: string; color: string | null }

/** Where the link in the sign-up letter leads: a password, and the firm is open. */
export function WelcomePage() {
  const token = useSearchParams()[0].get('token');
  const [waiting, setWaiting] = useState<Waiting>();
  const [problem, setProblem] = useState<Refused | undefined>(token ? undefined : new Refused('', { code: 'LINK_EXPIRED' }));
  const [firm, setFirm] = useState<Firm>();
  const form = useForm({ password: '' });

  // Opening the link only reads it. Mail scanners open links too, and must not use one up.
  const read = useCallback(() => {
    if (!token) return;
    setProblem(undefined);
    send<Waiting>('signup/link', { token }).then(setWaiting, (error) => setProblem(error instanceof Refused ? error : new Refused('Something went wrong. Try again.')));
  }, [token]);
  useEffect(read, [read]);

  const open = form.run(async () => {
    const weak = passwordProblem(form.values.password, waiting);
    if (weak) throw new Refused('', { fields: { password: weak } });
    try {
      const { data } = await send<{ data: Opened & { firm: Firm } }>('signup/finish', { token, password: form.values.password });
      keepSession(data);
      DRAFT.drop();
      setFirm(data.firm);
    } catch (error) {
      if (error instanceof Refused && /^(LINK|USER)_/.test(error.code)) return setProblem(error);
      throw error;
    }
  });

  if (problem) {
    const used = /USED|EXISTS/.test(problem.code), gone = used || problem.code === 'LINK_EXPIRED';
    return (
      <AccountPage
        title={used ? 'This link was used already' : gone ? 'This link has run out' : 'We could not read your link'} aside={null}
        lead={used ? 'Your account is ready. Sign in with the password you chose.' : gone ? 'Links work for 24 hours. Start again and we send a new one: it takes a minute.' : problem.message}
      >
        <div className="account-actions">
          {used ? <Link className="action" to="/login">Sign in</Link> : gone ? <Link className="action" to="/signup">Start again</Link> : <button type="button" className="action" onClick={read}>Try again</button>}
        </div>
      </AccountPage>
    );
  }
  if (!waiting) return <AccountPage title="One moment" lead="We are reading your link." aside={null} />;

  // Until the password is chosen the seal is only five open rings. Then it is engraved.
  const seal = (size: number) => <Seal key={firm ? 'open' : 'waiting'} name={waiting.companyName} color={waiting.color} size={size} done={firm ? 5 : 0} cut={firm ? 'all' : undefined} />;
  const mark = { name: waiting.companyName, color: waiting.color, logoUrl: null };

  if (firm) {
    return (
      <AccountPage firm={mark} aside={seal(440)} title={`${firm.name} is open`} lead={firm.portalUrl ? 'Your clients follow their files here:' : undefined}>
        {firm.portalUrl
          ? <PortalLink url={firm.portalUrl} />
          : <p className="account-lead">We are checking the firm’s name, because it reads like a bank, a public office or HPX. Your client portal and emails to clients start after that. Everything else works now.</p>}
        <div className="account-actions">
          <a className="action" href="/leads?new=1">Add your first client</a>
          <a className="action action-quiet" href="/overview">Go to the overview</a>
        </div>
      </AccountPage>
    );
  }

  return (
    <AccountPage firm={mark} aside={seal(440)} title="Choose a password" lead={<>For <strong>{waiting.email}</strong>, who opens {waiting.companyName}.</>}>
      <form ref={form.form} className="account-form" noValidate onSubmit={open}>
        <Problem>{form.problem}</Problem>
        <input type="email" name="username" autoComplete="username" value={waiting.email} readOnly hidden />
        <PasswordField label="Password" autoComplete="new-password" hint={PASSWORD_RULE} {...form.bind('password')} />
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Opening…' : `Open ${waiting.companyName}`}</button>
      </form>
    </AccountPage>
  );
}
