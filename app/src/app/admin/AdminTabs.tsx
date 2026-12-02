import Link from 'next/link';

const TABS = [
  { key: 'users', href: '/admin/users', label: 'People' },
  { key: 'settings', href: '/admin/settings', label: 'Settings' },
] as const;

/** The tabs across the top of every admin page. Add later admin pages here. */
export function AdminTabs({ current }: { current: (typeof TABS)[number]['key'] }) {
  return (
    <nav className="subnav" aria-label="Admin">
      {TABS.map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
