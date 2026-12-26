import { Figure, HpxPage } from '../account/HpxPage';
import { DeadLink, useLink, type Dead } from '../account/link';
import { send } from '../account/send';
import { enter, keepSession, type KnownFirm, type Opened } from '../auth/session';
import { Seal } from '../brand/Seal';
import { passwordProblem, PASSWORD_RULE } from '../domain/password';
import { Field, PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { useDetails } from '../account/useDetails';

interface Invite { email: string; roleName: string; userExists: boolean; firm: KnownFirm }

const ASK = 'Ask the person who invited you';
const REASONS: Record<string, Dead> = {
  INVITATION_EXPIRED: ['This invitation has run out', `${ASK} for a new one.`, '/login', 'Sign in'],
  INVITATION_REVOKED: ['This invitation was withdrawn', `${ASK} if that is a mistake.`, '/login', 'Sign in'],
  INVITATION_ALREADY_ACCEPTED: ['This invitation was used already', 'Your account is ready. Sign in with the password you chose.', '/login', 'Sign in'],
  INVITATION_NOT_FOUND: ['We do not know this invitation', 'Check that the whole link was opened, or ask for a new invitation.', '/login', 'Sign in'],
};
const look = (token: string) => send<Invite>(`invite/${encodeURIComponent(token)}`);

/** An invited colleague joins a firm that exists. Its name is shown here and is never theirs to type. */
export function AcceptInvitePage() {
  const { token, found: invite, problem, setProblem, again } = useLink(look, 'INVITATION_NOT_FOUND');
  const form = useDetails({ name: '', phone: '', age: '', password: '' });

  const join = form.run(async () => {
    const { name, password } = form.values;
    const details = invite!.userExists ? {} : { ...form.tidy(['name', 'phone', 'age'], { password: passwordProblem(password, { name }) }), password };
    try {
      keepSession((await send<{ data: Opened }>('accept-invite', { token, ...details })).data);
    } catch (error) {
      if (error instanceof Refused && error.code in REASONS) return setProblem(error);
      throw error;
    }
    await enter();
  });

  if (problem) return <DeadLink problem={problem} reasons={REASONS} again={again} />;
  if (!invite) return <HpxPage title="One moment" lead="We are reading your invitation." />;
  const { firm, roleName, email, userExists } = invite;
  return (
    <HpxPage
      aside={<Figure firm seal={<Seal name={firm.name} color={firm.color} size={440} />}>{firm.name}</Figure>} title={`Join ${firm.name}`}
      lead={userExists
        ? <>Your account {email} also becomes <strong>{roleName}</strong>. Your password stays the same.</>
        : <>You join as <strong>{roleName}</strong> with the address {email}.</>}
    >
      <form ref={form.form} className="account-form" noValidate onSubmit={join}>
        <Problem>{form.problem}</Problem>
        {!userExists && <>
          <div className="field-pair">
            <Field label="Your name" autoComplete="name" maxLength={80} {...form.bind('name')} />
            <Field label="Age" inputMode="numeric" autoComplete="off" maxLength={3} hint="You must be 18 or over to use this account." {...form.bind('age')} />
          </div>
          <Field label="Phone" type="tel" autoComplete="tel" maxLength={40} hint="With the country code if it is not Indian." {...form.bind('phone')} />
          <PasswordField label="Password" autoComplete="new-password" hint={PASSWORD_RULE} {...form.bind('password')} />
        </>}
        <button className="action action-named" aria-busy={form.busy}>{form.busy ? 'Joining…' : userExists ? 'Accept' : `Join ${firm.name}`}</button>
      </form>
    </HpxPage>
  );
}
