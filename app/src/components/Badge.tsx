import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad';

/** A small label for a status or a role. */
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

/** The mark on a test lead, wherever the lead is listed. Test leads are left out of every metric. */
export function TestBadge() {
  return (
    <span className="badge badge-warn" data-testid="test-badge" title="A test lead: left out of every metric and the leaderboard">
      Test
    </span>
  );
}
