'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { promotionCriteria } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { setSettings } from '@/lib/settings';
import { getManagedRep } from '@/lib/team-data';
import type { PromotionResults } from '@/lib/training';
import { meetsThreshold, promotionEligible, quarterMonths } from '@/lib/training';
import { chapter09, PROMOTION_SETTING_KEYS, promotionThresholds } from '@/lib/training-data';

const field = (formData: FormData, name: string) => String(formData.get(name) ?? '');
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a date.');
const OptionalDay = z.string().trim().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a date.').transform((v) => (v === '' ? null : v));

const ReviewInput = z.object({
  rep_id: z.coerce.number().int().positive(),
  quarter: z.string().refine((v) => quarterMonths(v) !== null, 'Choose a quarter.'),
  review_date: Day,
  missed: z.string().trim().max(500).transform((v) => (v === '' ? null : v)),
  restart_from: OptionalDay,
  told_on: OptionalDay,
});

const VALUE_COUNT = 3;

/**
 * Save the promotion checklist for one rep and one quarter. Eligible is worked out here: only when
 * every box is ticked. A box cannot be ticked against the figures typed beside it.
 */
export async function savePromotionReviewAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('manager', 'exec');
  const parsed = ReviewInput.safeParse(Object.fromEntries(['rep_id', 'quarter', 'review_date', 'missed', 'restart_from', 'told_on'].map((k) => [k, field(formData, k)])));
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  const rep = await getManagedRep(user, r.rep_id);
  if (!rep) return fail('You do not manage this person.');

  const criteria = promotionCriteria(chapter09());
  const thresholds = await promotionThresholds();
  const errors: Record<string, string> = {};
  const results: PromotionResults = { criteria: {}, values: [] };
  let numeric = 0;
  for (const c of criteria) {
    const months = [1, 2, 3].map((m) => field(formData, `m${m}_${c.key}`).trim().slice(0, 40));
    const met = formData.get(`met_${c.key}`) === 'on';
    const label = c.criterion;
    if (c.needsThreshold) {
      const threshold = thresholds[numeric] ?? null;
      numeric += 1;
      if (met && months.some((m) => m === '')) errors[`met_${c.key}`] = `${label}: give all three months before ticking the box.`;
      else if (met && months.some((m) => meetsThreshold(m, threshold) === false)) errors[`met_${c.key}`] = `${label}: a month is below the threshold of ${threshold}, so the box cannot be ticked.`;
    } else if (met && months.some((m) => m !== 'yes')) {
      errors[`met_${c.key}`] = `${label}: every month must be a yes before the box is ticked.`;
    }
    results.criteria[c.key] = { m1: months[0], m2: months[1], m3: months[2], met };
  }
  for (let i = 0; i < VALUE_COUNT; i += 1) {
    const value = { name: field(formData, `value_name_${i}`).trim().slice(0, 120), example: field(formData, `value_example_${i}`).trim().slice(0, 600), met: formData.get(`value_met_${i}`) === 'on' };
    if (value.met && (value.name === '' || value.example === '')) errors[`value_met_${i}`] = `Value ${i + 1}: name the value and give one observed example before ticking the box.`;
    results.values.push(value);
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  const eligible = promotionEligible(criteria.map((c) => c.key), results, VALUE_COUNT);
  await query(
    `insert into promotion_reviews (rep_id, quarter, results, eligible, reviewer_id, review_date, missed, restart_from, told_on)
     values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9)
     on conflict (rep_id, quarter) do update
       set results = excluded.results, eligible = excluded.eligible, reviewer_id = excluded.reviewer_id, review_date = excluded.review_date,
           missed = excluded.missed, restart_from = excluded.restart_from, told_on = excluded.told_on, updated_at = now()`,
    [rep.id, r.quarter, JSON.stringify(results), eligible, user.id, r.review_date, r.missed, r.restart_from, r.told_on],
  );
  revalidatePath('/team/promotions');
  revalidatePath(`/team/promotions/${rep.id}`);
  return { ok: true, message: eligible ? 'Saved. Result: ELIGIBLE. Eligibility is not a promotion: a seat must be open.' : 'Saved. Result: NOT YET. Every box must be ticked for the rep to be eligible.' };
}

/** The team's own promotion thresholds. Top management only. Each is empty until set: the playbook leaves them as blanks. */
export async function savePromotionThresholdsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const settings: Record<string, string> = {};
  const errors: Record<string, string> = {};
  PROMOTION_SETTING_KEYS.forEach((key, i) => {
    const value = field(formData, `threshold_${i}`).trim();
    if (!/^(\d{1,5}(\.\d{1,2})?)?$/.test(value)) errors[`threshold_${i}`] = 'Enter a number, or leave it empty.';
    else if (/rate/.test(key) && Number(value) > 100) errors[`threshold_${i}`] = 'A percentage cannot be more than 100.';
    settings[key] = value;
  });
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await setSettings(settings);
  revalidatePath('/team/promotions');
  return { ok: true, message: 'Thresholds saved.' };
}
