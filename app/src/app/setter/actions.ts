'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { assignNextLead } from '@/lib/lead-data';
import { blockingCap } from '@/lib/ramp';
import { loadCapState } from '@/lib/ramp-caps';
import { getTimezone } from '@/lib/settings';

/** Give the oldest unassigned new lead to this setter and open it. */
export async function takeNextLeadAction(_prev: ActionState): Promise<ActionState> {
  const user = await requireRole('setter');
  // A rep at their connect cap for the day has nobody further to call, so takes no further lead.
  const cap = blockingCap((await loadCapState(user.id, await getTimezone())).lines, 'connects');
  if (cap) return fail(cap.message);
  const id = await assignNextLead(user.id);
  if (id === null) return fail('There is no unassigned new lead to take.');
  revalidatePath('/setter');
  revalidatePath('/leads');
  redirect(`/leads/${id}`);
}
