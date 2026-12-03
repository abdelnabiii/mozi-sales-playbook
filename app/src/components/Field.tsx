import type { InputHTMLAttributes, ReactNode } from 'react';

type FieldProps = {
  label: string;
  name: string;
  /** Shown under the control in red. */
  error?: string;
  /** Shown under the control in grey. */
  hint?: ReactNode;
  /** Replace the default <input>, for example with a <select> or <textarea>. Give it id={name}. */
  children?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'name' | 'children'>;

/** Label, input and error. Works in server and client components. */
export function Field({ label, name, error, hint, children, ...input }: FieldProps) {
  const describedBy = [hint ? `${name}-hint` : null, error ? `${name}-error` : null].filter(Boolean).join(' ');
  return (
    <div className={error ? 'field field-invalid' : 'field'}>
      <label htmlFor={name}>{label}</label>
      {children ?? (
        <input
          id={name}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...input}
        />
      )}
      {hint ? (
        <p className="field-hint" id={`${name}-hint`}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p className="field-error" id={`${name}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A labelled checkbox. */
export function CheckField({
  label,
  name,
  id: givenId,
  value,
  defaultChecked,
  disabled,
  hint,
}: {
  label: string;
  name: string;
  /** Only when two forms on one page use the same field name. */
  id?: string;
  value?: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  hint?: ReactNode;
}) {
  const id = givenId ?? (value ? `${name}-${value}` : name);
  return (
    <div className="check">
      <input type="checkbox" id={id} name={name} value={value} defaultChecked={defaultChecked} disabled={disabled} />
      <label htmlFor={id}>{label}</label>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
