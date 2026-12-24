import { Link } from 'react-router-dom';
import { AccountPage } from '../account/AccountPage';
import { DeadLink, useLink, type Dead } from '../account/link';
import { send } from '../account/send';

const REASONS: Record<string, Dead> = { INVALID_TOKEN: ['This link has run out', 'Sign in with your password, and we offer you a new one.', '/login', 'Sign in'] };
const confirm = (token: string) => send('verify-email', { token });

/** The link in letters to accounts from before sign-up asked for the password last. New firms get /welcome. */
export function VerifyEmailPage() {
  const { found, problem, again } = useLink(confirm, 'INVALID_TOKEN');
  if (problem) return <DeadLink problem={problem} reasons={REASONS} again={again} />;
  if (!found) return <AccountPage title="One moment" lead="We are confirming your email." />;
  return (
    <AccountPage title="Your email is confirmed" lead="You can sign in now.">
      <div className="account-actions"><Link className="action" to="/login">Sign in</Link></div>
    </AccountPage>
  );
}
