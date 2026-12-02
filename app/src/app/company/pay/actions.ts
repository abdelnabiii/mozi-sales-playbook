'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import type { PlanInputs } from '@/lib/pay';
import { CLOSER_KEYS, PLAN_TEXT_KEYS, planResults, readTiers, SETTER_KEYS, tierProblems } from '@/lib/pay';

const cell = z.string().max(40);
const shape = <K extends string>(keys: readonly K[], item: z.ZodType<string>) => z.object(Object.fromEntries(keys.map((key) => [key, item])) as Record<K, z.ZodType<string>>);

const PlanShape = z.object({
  kind: z.enum(['closer', 'setter']),
  closer: shape(CLOSER_KEYS, cell),
  setter: shape(SETTER_KEYS, cell),
  tiers: z.array(z.object({ first: cell, last: cell, rate: cell })).max(12),
  tierSales: cell,
  tierFlatRate: cell,
  tierTolerance: cell,
  text: shape(PLAN_TEXT_KEYS, z.string().max(600)),
});

/** Save a named pay plan. The results are worked out again here from the inputs; nothing computed in the browser is trusted. Top management only. */
export async function savePayPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const exec = await requireRole('exec');
  const name = String(formData.get('name') ?? '').trim();
  if (name === '' || name.length > 120) return fail('Give the plan a name of up to 120 characters.', { name: 'Give the plan a name.' });
  let json: unknown;
  try {
    json = JSON.parse(String(formData.get('inputs') ?? ''));
  } catch {
    return fail('The plan could not be read. Reload the page and try again.');
  }
  const parsed = PlanShape.safeParse(json);
  if (!parsed.success) return fail('The plan could not be read. Reload the page and try again.');
  const inputs = parsed.data as PlanInputs;
  const problems = tierProblems(readTiers(inputs).tiers);
  if (problems.length > 0) return fail(problems.join(' '));
  const results = planResults(inputs);
  const figures = inputs.kind === 'closer' ? results.closer : results.setter;
  if (figures.ratePerSale === null) return fail(`Fill in every ${inputs.kind} input before saving: the rate per sale cannot be worked out yet.`);

  const idText = String(formData.get('id') ?? '');
  let id: number;
  if (/^\d{1,15}$/.test(idText)) {
    const updated = await queryOne<{ id: number }>(`update pay_plans set name = $2, inputs = $3::jsonb, results = $4::jsonb, updated_at = now() where id = $1 returning id`, [Number(idText), name, JSON.stringify(inputs), JSON.stringify(results)]);
    if (!updated) return fail('That plan no longer exists.');
    id = updated.id;
  } else {
    const created = await queryOne<{ id: number }>(`insert into pay_plans (name, inputs, results, created_by) values ($1, $2::jsonb, $3::jsonb, $4) returning id`, [name, JSON.stringify(inputs), JSON.stringify(results), exec.id]);
    id = (created as { id: number }).id;
  }
  revalidatePath('/company/pay');
  redirect(`/company/pay/${id}`);
}

export async function deletePayPlanAction(formData: FormData): Promise<void> {
  await requireRole('exec');
  const id = z.coerce.number().int().positive().safeParse(formData.get('id'));
  if (!id.success) return;
  await query(`delete from pay_plans where id = $1`, [id.data]);
  revalidatePath('/company/pay');
}
