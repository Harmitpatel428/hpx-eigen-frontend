import { check, parse, SAY } from '../domain/identity';
import { showPhone } from '../forms/phone';
import { Refused } from '../forms/refused';
import { useForm } from '../forms/useForm';

type Checked = keyof typeof parse;
const isChecked = (name: string): name is Checked => name in parse;

/** A form that knows the rules for names, emails, phone numbers and ages. */
export function useDetails<K extends string>(start: Record<K, string>) {
  const form = useForm(start);
  const { values, set, setError } = form;

  const leave = (name: K) => {
    const typed = values[name];
    if (!isChecked(name) || !typed.trim()) return;
    const kept = parse[name](typed);
    if (kept === null) setError(name, SAY[name]);
    else if (name === 'phone') set(name, showPhone(String(kept)));
  };

  return {
    ...form,
    bind: (name: K) => ({ ...form.bind(name), onBlur: () => leave(name) }),
    /** The tidy details, or a refusal that names every field that is missing or wrong. */
    tidy: <F extends Checked & K>(fields: F[], more: Record<string, string | null> = {}) => {
      const { values: kept, errors: wrong } = check(values, fields);
      const all = { ...wrong, ...Object.fromEntries(Object.entries(more).filter((entry) => entry[1])) } as Record<string, string>;
      if (Object.keys(all).length) throw new Refused('', { fields: all });
      return kept as unknown as { [P in F]: P extends 'age' ? number : string };
    },
  };
}
