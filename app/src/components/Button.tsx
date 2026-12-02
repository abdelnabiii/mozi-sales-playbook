import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Link from 'next/link';

type Variant = 'primary' | 'secondary' | 'danger' | 'quiet';

const classFor = (variant: Variant, small?: boolean) => `button button-${variant}${small ? ' button-small' : ''}`;

/** A button. `type` defaults to submit, since most buttons here submit a form. */
export function Button({
  variant = 'primary',
  small,
  className,
  children,
  ...rest
}: { variant?: Variant; small?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="submit" {...rest} className={[classFor(variant, small), className].filter(Boolean).join(' ')}>
      {children}
    </button>
  );
}

/** A link that looks like a button. */
export function LinkButton({
  href,
  variant = 'secondary',
  small,
  children,
}: {
  href: string;
  variant?: Variant;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={classFor(variant, small)}>
      {children}
    </Link>
  );
}
