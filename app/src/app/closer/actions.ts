'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { parseCloserPool } from '@/lib/closer-pool';
import { takeFromCloserPool } from '@/lib/closer-pool-data';
import { getAllSettings, setSettings } from '@/lib/settings';

/**
 * The daily block's "take next lead": make the signed-in closer the closer of the newest opted-in
 * lead that nobody is working, and open it. The closer sees the lead only because it is now theirs.
 */
export async function takeFromPoolAction(_prev: ActionState): Promise<ActionState> {
  const user = await requireRole('closer');
  const pool = parseCloserPool(await getAllSettings());
  if (!pool.enabled) return fail('The closer lead pool is switched off.');
  const id = await takeFromCloserPool(user.id, pool.idleHours);
  if (id === null) return fail('No lead is waiting in the pool.');
  revalidatePath('/closer');
  revalidatePath('/leads');
  redirect(`/leads/${id}`);
}

/** A manager or top management switches the closer lead pool on or off and sets the idle time. Empty hours means the app's own default. */
export async function saveCloserPoolAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('manager', 'exec');
  const hours = String(formData.get('closer_pool_idle_hours') ?? '').trim();
  if (!/^\d{0,4}$/.test(hours) || hours === '0') {
    return fail('Check the highlighted fields.', { closer_pool_idle_hours: 'Idle time: enter a whole number of hours of 1 or more, or leave it empty.' });
  }
  await setSettings({ closer_pool_enabled: formData.get('closer_pool_enabled') === 'on' ? 'true' : 'false', closer_pool_idle_hours: hours });
  revalidatePath('/closer');
  return { ok: true, message: 'Closer lead pool saved.' };
}
