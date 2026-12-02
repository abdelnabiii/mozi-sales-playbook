import Link from 'next/link';
import type { PeriodKey } from '@/lib/periods';
import { PERIOD_LABELS, PERIODS } from '@/lib/periods';

/** Today, this week, last week, this month, as links that keep the page's other query values. */
export function PeriodSwitch({ base, current, extra = {} }: { base: string; current: PeriodKey; extra?: Record<string, string> }) {
  return (
    <nav className="subnav status-tabs" aria-label="Period">
      {PERIODS.map((period) => {
        const params = new URLSearchParams({ ...extra, period });
        return (
          <Link key={period} href={`${base}?${params}`} aria-current={period === current ? 'page' : undefined}>
            {PERIOD_LABELS[period]}
          </Link>
        );
      })}
    </nav>
  );
}
