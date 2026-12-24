import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Refused } from '../forms/refused';
import { AccountPage } from './AccountPage';

/** What a link in a letter stands for, or why it cannot be used. `missing` is the code when the address carries no token. */
export function useLink<T>(read: (token: string) => Promise<T>, missing: string) {
  const token = useSearchParams()[0].get('token') ?? '';
  const [found, setFound] = useState<T>();
  const [problem, setProblem] = useState<Refused | undefined>(token ? undefined : new Refused('', { code: missing }));
  const again = useCallback(() => {
    if (!token) return;
    setProblem(undefined);
    read(token).then(setFound, (error) => setProblem(error instanceof Refused ? error : new Refused('Something went wrong. Try again.')));
  }, [token, read]);
  useEffect(again, [again]);
  return { token, found, problem, setProblem, again };
}

export type Dead = [title: string, lead: string, to: string, action: string];

/** Why the link cannot be used, and the one way on. An unknown reason is a connection or a server that may come back. */
export function DeadLink({ problem, reasons, again }: { problem: Refused; reasons: Record<string, Dead>; again: () => void }) {
  const [title, lead, to, action] = reasons[problem.code] ?? ['We could not read your link', problem.message];
  return (
    <AccountPage title={title} lead={lead}>
      <div className="account-actions">
        {to ? <Link className="action" to={to}>{action}</Link> : <button type="button" className="action" onClick={again}>Try again</button>}
      </div>
    </AccountPage>
  );
}
