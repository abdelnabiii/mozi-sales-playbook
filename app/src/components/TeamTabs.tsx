import Link from 'next/link';

const TABS = [
  { key: 'dashboard', href: '/team', label: 'Dashboard' },
  { key: 'today', href: '/team/today', label: 'Today' },
  { key: 'pipeline', href: '/team/pipeline', label: 'Pipeline inspection' },
  { key: 'reviews', href: '/team/reviews', label: 'Call review' },
  { key: 'one-to-ones', href: '/team/one-to-ones', label: 'One-to-ones' },
  { key: 'huddles', href: '/team/huddles', label: 'Huddles' },
  { key: 'ramp', href: '/team/ramp', label: 'Ramp' },
  { key: 'coaching', href: '/team/coaching', label: 'Coaching plans' },
  { key: 'promotions', href: '/team/promotions', label: 'Promotions' },
] as const;

/** The tabs across the top of the manager tools. Shown to managers and top management only. */
export function TeamTabs({ current }: { current?: (typeof TABS)[number]['key'] }) {
  return (
    <nav className="subnav" aria-label="Team">
      {TABS.map((tab) => (
        <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? 'page' : undefined}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
