import { useState } from 'react';
import { Figure, HpxPage } from '../account/HpxPage';
import { DRAFT } from '../account/draft';
import { DeadLink, useLink, type Dead } from '../account/link';
import { send } from '../account/send';
import { keepSession, type Firm, type Opened } from '../auth/session';
import { Seal } from '../brand/Seal';
import { passwordProblem, PASSWORD_RULE } from '../domain/password';
import { PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { useDetails } from '../account/useDetails';
import { PortalLink } from '../portal/PortalLink';

interface Waiting { companyName: string; name: string; email: string; color: string | null }

const USED: Dead = ['This link was used already', 'Your account is ready. Sign in with the password you chose.', '/login', 'Sign in'];
const REASONS: Record<string, Dead> = {
  LINK_EXPIRED: ['This link has run out', 'Links work for 24 hours. Start again and we send a new one: it takes a minute.', '/signup', 'Start again'],
  LINK_USED: USED,
  USER_EXISTS: USED,
};
// Opening the link only reads it. Mail scanners open links too, and must not use one up.
const read = (token: string) => send<Waiting>('signup/link', { token });

/** Where the link in the sign-up letter leads: a password, and the firm is open. */
export function WelcomePage() {
  const { token, found: waiting, problem, setProblem, again } = useLink(read, 'LINK_EXPIRED');
  const [firm, setFirm] = useState<Firm>();
  const form = useDetails({ password: '' });

  const open = form.run(async () => {
    const weak = passwordProblem(form.values.password, waiting);
    if (weak) throw new Refused('', { fields: { password: weak } });
    try {
      const { data } = await send<{ data: Opened & { firm: Firm } }>('signup/finish', { token, password: form.values.password });
      keepSession(data);
      DRAFT.drop();
      setFirm(data.firm);
    } catch (error) {
      if (error instanceof Refused && error.code in REASONS) return setProblem(error);
      throw error;
    }
  });

  if (problem) return <DeadLink problem={problem} reasons={REASONS} again={again} />;
  if (!waiting) return <HpxPage title="One moment" lead="We are reading your link." />;

  // Until the password is chosen the seal is only five open rings. Then it is engraved.
  const seal = (size: number) => <Seal key={firm ? 'open' : 'waiting'} name={waiting.companyName} color={waiting.color} size={size} done={firm ? 5 : 0} cut={firm ? 'all' : undefined} />;
  const page = { aside: <Figure firm seal={seal(440)}>{waiting.companyName}</Figure> };
  const strip = <div className="account-strip" aria-hidden="true">{seal(112)}<p>{waiting.companyName}</p></div>;

  if (firm) {
    return (
      <HpxPage {...page} title={`${firm.name} is open`}>
        {strip}
        {firm.portalUrl
          ? <><p className="account-lead">Your clients follow their files here:</p><PortalLink url={firm.portalUrl} /></>
          : <p className="account-lead">We are checking the firm’s name, because it reads like a bank, a public office or HPX. Your client portal and emails to clients start after that. Everything else works now.</p>}
        <div className="account-actions">
          <a className="action" href="/leads?new=1">Add your first client</a>
          <a className="action action-quiet" href="/overview">Go to the overview</a>
        </div>
      </HpxPage>
    );
  }

  return (
    <HpxPage {...page} title="Choose a password" lead={<>You sign in with <strong>{waiting.email}</strong></>}>
      {strip}
      <form ref={form.form} className="account-form" noValidate onSubmit={open}>
        <Problem>{form.problem}</Problem>
        <input type="email" name="username" autoComplete="username" value={waiting.email} readOnly hidden />
        <PasswordField label="Password" autoComplete="new-password" hint={PASSWORD_RULE} {...form.bind('password')} />
        <button className="action action-named" aria-busy={form.busy}>{form.busy ? 'Opening…' : `Open ${waiting.companyName}`}</button>
      </form>
    </HpxPage>
  );
}
