'use server';

// The six-line call note (playbook chapter 06). One action for every screen
// that shows <CallNoteForm>: the lead page now, the appointment page later.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from './action-state.ts';
import { fail, invalid } from './action-state.ts';
import { requireUser } from './auth.ts';
import { query, queryOne } from './db.ts';
import { getLeadIfAllowed } from './lead-data.ts';

const Line = z
  .string()
  .trim()
  .max(1000, 'Keep each line under 1,000 characters.')
  .transform((value) => (value === '' ? null : value));
const OptionalId = z
  .string()
  .trim()
  .regex(/^\d{0,15}$/)
  .transform((value) => (value === '' ? null : Number(value)));

const NoteInput = z.object({
  leadId: z.coerce.number().int().positive(),
  appointmentId: OptionalId,
  noteId: OptionalId,
  situation: Line,
  goal: Line,
  obstacle: Line,
  objections: Line,
  approach: Line,
  next_step: Line,
});

/**
 * Save a call note. Without `noteId` a new note is added; with it, that note
 * is updated (the setter writes the note and the closer completes it).
 * Anyone who may see the lead may write its notes.
 */
export async function saveCallNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? '');
  const parsed = NoteInput.safeParse({
    leadId: formData.get('leadId'),
    appointmentId: text('appointmentId'),
    noteId: text('noteId'),
    situation: text('situation'),
    goal: text('goal'),
    obstacle: text('obstacle'),
    objections: text('objections'),
    approach: text('approach'),
    next_step: text('next_step'),
  });
  if (!parsed.success) return invalid(parsed.error);
  const { leadId, appointmentId, noteId, ...lines } = parsed.data;

  const lead = await getLeadIfAllowed(user, leadId);
  if (!lead) return fail('You do not have access to this lead.');
  if (Object.values(lines).every((line) => line === null)) {
    return fail('Write at least one line. Put "not established" where something is not known yet.');
  }
  if (appointmentId !== null) {
    const appointment = await queryOne('select 1 from appointments where id = $1 and lead_id = $2', [appointmentId, leadId]);
    if (!appointment) return fail('That appointment does not belong to this lead.');
  }

  const values = [lines.situation, lines.goal, lines.obstacle, lines.objections, lines.approach, lines.next_step];
  if (noteId !== null) {
    const updated = await query(
      `update call_notes
          set situation = $3, goal = $4, obstacle = $5, objections = $6, approach = $7, next_step = $8,
              appointment_id = coalesce($9::bigint, appointment_id), updated_at = now()
        where id = $1 and lead_id = $2`,
      [noteId, leadId, ...values, appointmentId],
    );
    if (updated.rowCount === 0) return fail('That note no longer exists.');
  } else {
    await query(
      `insert into call_notes (lead_id, appointment_id, author_id, situation, goal, obstacle, objections, approach, next_step)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [leadId, appointmentId, user.id, ...values],
    );
  }

  revalidatePath(`/leads/${leadId}`);
  if (appointmentId !== null) revalidatePath(`/appointments/${appointmentId}`);
  return { ok: true, message: noteId !== null ? 'Note updated.' : 'Note saved.' };
}
