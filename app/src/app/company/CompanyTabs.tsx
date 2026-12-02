import Link from 'next/link';

const TABS = [
  { key: 'dashboard', href: '/company', label: 'Dashboard' },
  { key: 'targets', href: '/company/targets', label: 'Targets' },
  { key: 'benchmarks', href: '/company/benchmarks', label: 'Benchmarks' },
] as const;

/** The tabs across the top-management pages. */
export function CompanyTabs({ current }: { current: (typeof TABS)[number]['key'] }) {
  return (
    <nav className="subnav" aria-label="Company">
      {TABS.map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
