'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { withTransaction } from '@/lib/db';
import { MAX_STEPS } from '@/lib/ladder';
import { ladderChecks } from '@/lib/pay-content';
import { setSettings } from '@/lib/settings';
import { chapterMarkdown } from '@/lib/team-data';

const Step = z.object({
  title: z.string().trim().min(1).max(120),
  track: z.enum(['setter', 'closer']),
  how_reached: z.string().trim().max(600),
  threshold: z.string().trim().regex(/^\d{0,7}$/),
  perk: z.string().trim().max(600),
  pay_change_note: z.string().trim().max(600),
});

/** Save the ladder's steps and the worksheet's yes/no checks. A row with no title is left out. Top management only. */
export async function saveLadderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const errors: Record<string, string> = {};
  const steps: z.infer<typeof Step>[] = [];
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const raw = Object.fromEntries(['title', 'track', 'how_reached', 'threshold', 'perk', 'pay_change_note'].map((k) => [k, String(formData.get(`${k}_${i}`) ?? '')]));
    if (raw.title.trim() === '') continue;
    const parsed = Step.safeParse(raw);
    if (!parsed.success) errors[`step_${i}`] = `Step ${steps.length + 1} (${raw.title.trim().slice(0, 40)}): the threshold must be a whole number or empty, and each text under 600 characters.`;
    else steps.push(parsed.data);
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  if (steps.length === 0) return fail('Give at least one step a title.');
  const checks = ladderChecks(chapterMarkdown('08')).map((_, i) => {
    const value = String(formData.get(`check_${i}`) ?? '');
    return value === 'yes' || value === 'no' ? value : '';
  });
  await withTransaction(async (client) => {
    await client.query(`delete from ladder_steps`);
    for (const [index, step] of steps.entries()) {
      await client.query(
        `insert into ladder_steps (position, title, track, how_reached, threshold, perk, pay_change_note) values ($1, $2, $3, $4, $5, $6, $7)`,
        [index + 1, step.title, step.track, step.how_reached || null, step.threshold === '' ? null : Number(step.threshold), step.perk || null, step.pay_change_note || null],
      );
    }
  });
  await setSettings({ 'ladder.checks': JSON.stringify(checks) });
  revalidatePath('/company/ladder');
  revalidatePath('/ladder');
  return { ok: true, message: `Ladder saved: ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}.` };
}
