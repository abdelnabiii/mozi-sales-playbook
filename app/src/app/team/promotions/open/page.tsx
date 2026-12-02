import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { quarterMonths } from '@/lib/training';

// The "open a review" form lands here and is sent on to the rep's checklist, which checks access to that rep.
export default async function OpenReviewPage({ searchParams }: { searchParams: Promise<{ rep?: string; quarter?: string }> }) {
  await requireRole('manager', 'exec');
  const { rep, quarter } = await searchParams;
  if (!/^\d{1,15}$/.test(rep ?? '') || quarterMonths(quarter ?? '') === null) redirect('/team/promotions');
  redirect(`/team/promotions/${rep}?quarter=${quarter}`);
}
