import { useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

const LIST: Record<string, string> = { late: 'OVERDUE', today: 'DUE_TODAY' };

/** The list a count in the account menu asks for (?due=late|today). `open` runs for every press, also for the same number twice. */
export function useDueLink(open: (list: string) => void): string | undefined {
  const [params] = useSearchParams(), { key } = useLocation();
  const asked = params.get('due') ?? '', list = Object.hasOwn(LIST, asked) ? LIST[asked] : undefined;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` changes with every press; `open` is a new function on every render
  useEffect(() => { if (list) open(list); }, [list, key]);
  return list;
}
