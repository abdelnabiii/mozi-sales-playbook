import type { ReactNode } from 'react';
import Link from 'next/link';

/** A bordered box. With `href` the whole card is a link. */
export function Card({ title, href, children }: { title?: string; href?: string; children?: ReactNode }) {
  const body = (
    <>
      {title ? <h2 className="card-title">{title}</h2> : null}
      {children ? <div className="card-body">{children}</div> : null}
    </>
  );
  if (href) {
    return (
      <Link href={href} className="card card-link">
        {body}
      </Link>
    );
  }
  return <section className="card">{body}</section>;
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="card-grid">{children}</div>;
}
