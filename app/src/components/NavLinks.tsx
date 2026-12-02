'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { isActive } from '@/lib/nav';

/** The navigation links, with the current section marked. Client-side only for usePathname. */
export function NavLinks({ items }: { items: { key: string; href: string; label: string }[] }) {
  const pathname = usePathname() ?? '/';
  return (
    <ul className="nav-links">
      {items.map((item) => {
        const active = isActive(item, pathname);
        return (
          <li key={item.key}>
            <Link href={item.href} className={active ? 'nav-link nav-link-active' : 'nav-link'} aria-current={active ? 'page' : undefined}>
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
