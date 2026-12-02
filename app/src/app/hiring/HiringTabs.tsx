import Link from 'next/link';

const TABS = [
  { key: 'pipeline', href: '/hiring', label: 'Pipeline', execOnly: false },
  { key: 'new', href: '/hiring/new', label: 'Add applicant', execOnly: false },
  { key: 'funnel', href: '/hiring/funnel', label: 'Funnel numbers', execOnly: false },
  { key: 'settings', href: '/hiring/settings', label: 'Application page and settings', execOnly: true },
] as const;

/** The tabs across the hiring pages. The settings tab is shown to top management only; the page checks the role itself. */
export function HiringTabs({ current, exec }: { current?: (typeof TABS)[number]['key']; exec: boolean }) {
  return (
    <nav className="subnav" aria-label="Hiring">
      {TABS.filter((tab) => exec || !tab.execOnly).map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
