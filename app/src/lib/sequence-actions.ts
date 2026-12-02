'use server';

// Marking a closer's sequence message as sent (confirmation, no-show, nurture,
// re-engagement). The app sends nothing: this records that the closer did.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from './action-state.ts';
import { fail } from './action-state.ts';
import { requireUser } from './auth.ts';
import { loadLeadSequence } from './closer-data.ts';
import { query } from './db.ts';
import { getLeadIfAllowed } from './lead-data.ts';
import { hasRole } from './roles.ts';
import { isSequenceKey } from './sequences.ts';

const Input = z.object({
  leadId: z.coerce.number().int().positive(),
  templateKey: z.string().regex(/^[a-z0-9_]{1,40}$/),
});

/**
 * Only a step that is due now can be marked: the server works the sequence out again
 * rather than trusting the form. Closers, managers and top management, and only for a
 * lead they may see.
 */
export async function markSequenceMessageSentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!hasRole(user, 'closer', 'manager', 'exec')) return fail('Only a closer or a manager marks these messages.');
  const parsed = Input.safeParse({ leadId: formData.get('leadId'), templateKey: formData.get('templateKey') });
  if (!parsed.success || !isSequenceKey(parsed.data.templateKey)) return fail('That message is not recognised.');
  const { leadId, templateKey } = parsed.data;
  const lead = await getLeadIfAllowed(user, leadId);
  if (!lead) return fail('You do not have access to this lead.');
  if (lead.do_not_contact || lead.status === 'opted_out') return fail('This lead has opted out and must not be contacted.');

  const sequence = await loadLeadSequence(lead);
  if (!sequence.status.due.some((step) => step.key === templateKey)) {
    return fail('That message is not due now. Reload the page to see the current step.');
  }
  await query(`insert into message_log (lead_id, appointment_id, user_id, template_key) values ($1, $2, $3, $4)`, [
    leadId,
    sequence.appointment?.id ?? null,
    user.id,
    templateKey,
  ]);
  revalidatePath(`/leads/${leadId}`);
  revalidatePath('/closer');
  if (sequence.appointment) revalidatePath(`/appointments/${sequence.appointment.id}`);
  return { ok: true, message: 'Marked as sent.' };
}
