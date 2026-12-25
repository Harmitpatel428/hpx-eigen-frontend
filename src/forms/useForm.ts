import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Refused } from './refused';

/** What is typed, what is wrong beside each field, and one request at a time. */
export function useForm<K extends string>(start: Record<K, string>) {
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Refused>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  // After a refusal the person lands in the first field that needs them.
  useEffect(() => { if (refused) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [refused]);

  const set = (name: K, value: string) => {
    setValues((all) => ({ ...all, [name]: value }));
    setErrors(({ [name]: _, ...rest }) => rest);
  };

  return {
    values, busy, form, set, setValues,
    /** The last refusal, and its words when they belong to the whole form instead of one field. */
    refused, problem: refused && !Object.keys(refused.fields).some((name) => name in values) ? refused.message : '',
    /** Forgets what was wrong. The values stay. */
    clear: () => { setErrors({}); setRefused(undefined); },
    setError: (name: K, error: string) => setErrors((all) => ({ ...all, [name]: error })),
    bind: (name: K) => ({
      name, value: values[name], error: errors[name],
      onChange: (event: ChangeEvent<HTMLInputElement>) => set(name, event.target.value),
    }),
    /** Runs one piece of work. A second click while it runs does nothing. */
    run: (work: () => Promise<unknown>) => async (event?: { preventDefault(): void }) => {
      event?.preventDefault();
      if (running.current) return;
      running.current = true;
      setBusy(true); setRefused(undefined); setErrors({});
      try { await work(); } catch (error) {
        if (!(error instanceof Refused)) throw error;
        setErrors(error.fields);
        setRefused(error);
      } finally { running.current = false; setBusy(false); }
    },
  };
}
