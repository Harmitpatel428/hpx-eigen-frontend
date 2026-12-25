import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { DeadLink, type Dead } from '../account/link';
import { send } from '../account/send';
import { knownFirm, rememberDevice, type Opened } from '../auth/session';
import { passwordProblem, PASSWORD_RULE } from '../domain/password';
import { PasswordField, Problem } from '../forms/Field';
import { Refused } from '../forms/refused';
import { useDetails } from '../account/useDetails';

const REASONS: Record<string, Dead> = { INVALID_TOKEN: ['This link has run out', 'It works for 15 minutes, and only once.', '/forgot-password', 'Get a new link'] };

/** Where the link in the "Choose a new password" letter leads. */
export function ResetPasswordPage() {
  const token = useSearchParams()[0].get('token');
  const [firm] = useState(knownFirm);
  const form = useDetails({ password: '' });
  const [state, setState] = useState<'open' | 'gone' | 'done'>(token ? 'open' : 'gone');

  const save = form.run(async () => {
    const weak = passwordProblem(form.values.password);
    if (weak) throw new Refused('', { fields: { password: weak } });
    try {
      const { user, device } = await send<Partial<Opened>>('reset-password', { token, newPassword: form.values.password });
      rememberDevice(user?.id, device);
      setState('done');
    } catch (error) {
      if (error instanceof Refused && error.code in REASONS) return setState('gone');
      throw error;
    }
  });

  if (state === 'gone') return <DeadLink problem={new Refused('', { code: 'INVALID_TOKEN' })} reasons={REASONS} again={() => {}} />;
  if (state === 'done') {
    return (
      <AccountPage firm={firm} title="Your password is changed" lead="You are signed out on every device. Sign in with the new password.">
        <div className="account-actions"><Link className="action" to="/login">Sign in</Link></div>
      </AccountPage>
    );
  }
  return (
    <AccountPage firm={firm} title="Choose a new password">
      <form ref={form.form} className="account-form" noValidate onSubmit={save}>
        <Problem>{form.problem}</Problem>
        <PasswordField label="New password" autoComplete="new-password" hint={PASSWORD_RULE} {...form.bind('password')} />
        <button className="action" aria-busy={form.busy}>{form.busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </AccountPage>
  );
}
