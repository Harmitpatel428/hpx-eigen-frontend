import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import './forms.css';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> { label: string; hint?: ReactNode; error?: string; action?: ReactNode }

/** A label above, the input, and one line below: what helps, or what is wrong. */
export function Field({ label, hint, error, action, className = '', ...input }: FieldProps) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={`field ${className}`}>
      <div className="field-top"><label htmlFor={id}>{label}</label>{action}</div>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={note ? `${id}-note` : undefined} {...input} />
      {note && <p id={`${id}-note`} className={error ? 'field-error' : undefined}>{note}</p>}
    </div>
  );
}

export function PasswordField(props: FieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      maxLength={200} autoCapitalize="none" spellCheck={false} {...props} type={shown ? 'text' : 'password'}
      action={<button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>}
    />
  );
}

/** What stopped the whole form, read out at once. */
export const Problem = ({ children }: { children: ReactNode }) => (children ? <p className="problem" role="alert">{children}</p> : null);
