import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { check, parse, SAY, showPhone } from '../domain/identity';
import { Refused } from './refused';

type Checked = keyof typeof parse;
const isChecked = (name: string): name is Checked => name in parse;

/** What is typed, what is wrong beside each field, and one request at a time. */
export function useForm<K extends string>(start: Record<K, string>) {
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusals, setRefusals] = useState(0);
  const running = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  // After a refusal the person lands in the first field that needs them.
  useEffect(() => { if (refusals) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [refusals]);

  const set = (name: K, value: string) => {
    setValues((all) => ({ ...all, [name]: value }));
    setErrors(({ [name]: _, ...rest }) => rest);
  };

  const leave = (name: K) => {
    const typed = values[name];
    if (!isChecked(name) || !typed.trim()) return;
    const kept = parse[name](typed);
    if (kept === null) setErrors((all) => ({ ...all, [name]: SAY[name] }));
    else if (name === 'phone') set(name, showPhone(String(kept)));
  };

  return {
    values, busy, problem, form, set, setValues,
    bind: (name: K) => ({
      name, value: values[name], error: errors[name],
      onChange: (event: ChangeEvent<HTMLInputElement>) => set(name, event.target.value),
      onBlur: () => leave(name),
    }),
    /** The tidy details, or a refusal that names every field that is missing or wrong. */
    tidy: <F extends Checked & K>(fields: F[], more: Record<string, string | null> = {}) => {
      const { values: kept, errors: wrong } = check(values, fields);
      const all = { ...wrong, ...Object.fromEntries(Object.entries(more).filter((entry) => entry[1])) } as Record<string, string>;
      if (Object.keys(all).length) throw new Refused('', { fields: all });
      return kept as unknown as { [P in F]: P extends 'age' ? number : string };
    },
    /** Runs one piece of work. A second click while it runs does nothing. */
    run: (work: () => Promise<unknown>) => async (event?: { preventDefault(): void }) => {
      event?.preventDefault();
      if (running.current) return;
      running.current = true;
      setBusy(true); setProblem(''); setErrors({});
      try { await work(); } catch (error) {
        if (!(error instanceof Refused)) throw error;
        const beside = Object.keys(error.fields).some((name) => name in values);
        setErrors(error.fields);
        setProblem(beside ? '' : error.message);
        setRefusals((n) => n + 1);
      } finally { running.current = false; setBusy(false); }
    },
  };
}
