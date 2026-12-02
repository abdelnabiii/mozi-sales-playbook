'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Reloads the page's server data on a timer, for screens left open such as the leaderboard. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return (
    <p className="muted auto-refresh" data-refresh-seconds={seconds}>
      Updates every {seconds} seconds.
    </p>
  );
}
