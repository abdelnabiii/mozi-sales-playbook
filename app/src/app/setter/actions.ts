'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { assignNextLead } from '@/lib/lead-data';

/** Give the oldest unassigned new lead to this setter and open it. */
export async function takeNextLeadAction(_prev: ActionState): Promise<ActionState> {
  const user = await requireRole('setter');
  const id = await assignNextLead(user.id);
  if (id === null) return fail('There is no unassigned new lead to take.');
  revalidatePath('/setter');
  revalidatePath('/leads');
  redirect(`/leads/${id}`);
}
