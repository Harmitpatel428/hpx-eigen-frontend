import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import './forms.css';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> { label: string; hint?: ReactNode; error?: string; action?: ReactNode }

/** A label above, the input, and one line below: what helps, or what is wrong. An action stands beside the label, but the Tab key reaches it after the input. */
export function Field({ label, hint, error, action, className = '', 'aria-describedby': outside, ...input }: FieldProps) {
  const id = useId();
  const note = error || hint;
  return (
    <div className={`field ${action ? 'field-with-action' : ''} ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={[note && `${id}-note`, outside].filter(Boolean).join(' ') || undefined} {...input} />
      {action}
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
