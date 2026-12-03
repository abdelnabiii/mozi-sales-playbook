'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { benchmarkGroups } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { RAMP_SETTING_KEYS } from '@/lib/ramp';
import { setSettings } from '@/lib/settings';
import { parseTargetInput, TARGET_DEFS } from '@/lib/targets';
import { chapterMarkdown } from '@/lib/team-data';

/** Field names cannot hold dots reliably, so 'ramp.setter_gate1_connect_cap' is posted as 'ramp_setter_gate1_connect_cap'. */
const settingField = (key: string) => key.replace(/\./g, '_');

/** Save every target (empty clears it), the ramp gate thresholds, whether the caps are enforced, and the stalled-deal days. Top management only. */
export async function saveTargetsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('exec');
  const errors: Record<string, string> = {};
  const values: (number | null)[] = [];
  TARGET_DEFS.forEach((def, i) => {
    const value = parseTargetInput(String(formData.get(`t_${i}`) ?? ''));
    if (value === undefined) errors[`t_${i}`] = 'Enter a number, or leave it empty.';
    else if (value !== null && def.unit.startsWith('%') && value > 100) errors[`t_${i}`] = 'A percentage cannot be more than 100.';
    values.push(value ?? null);
  });
  const settings: Record<string, string> = {};
  for (const key of [...RAMP_SETTING_KEYS, 'pipeline_stalled_days']) {
    const text = String(formData.get(settingField(key)) ?? '').trim();
    if (!/^\d{0,4}$/.test(text)) errors[settingField(key)] = 'Enter a whole number, or leave it empty.';
    else if (/rate$/.test(key) && Number(text) > 100) errors[settingField(key)] = 'A percentage cannot be more than 100.';
    settings[key] = text;
  }
  settings['ramp.enforce_caps'] = formData.get('ramp_enforce_caps') === 'on' ? 'true' : 'false';
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await query(
    `insert into targets (metric, scope, period, value, updated_by, updated_at)
     select m, s, p, v, $5, now() from unnest($1::text[], $2::text[], $3::text[], $4::numeric[]) as t (m, s, p, v)
     on conflict (metric, scope, period) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [TARGET_DEFS.map((d) => d.metric), TARGET_DEFS.map((d) => d.scope), TARGET_DEFS.map((d) => d.period), values, user.id],
  );
  await setSettings(settings);
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Targets and thresholds saved.' };
}

/** Save "your figure" for the rows of one group of the benchmark table. Top management only. */
export async function saveBenchmarksAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireRole('exec');
  const group = benchmarkGroups(chapterMarkdown('11')).find((g) => g.group === String(formData.get('group') ?? ''));
  if (!group) return fail('That group is not in the benchmark table.');
  const values = group.rows.map((row) => String(formData.get(`b_${row.key}`) ?? '').trim());
  const errors = Object.fromEntries(group.rows.flatMap((row, i) => (values[i].length > 200 ? [[`b_${row.key}`, 'Keep this under 200 characters.']] : [])));
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await query(
    `insert into benchmarks_own (row_key, value, updated_by, updated_at)
     select k, v, $3, now() from unnest($1::text[], $2::text[]) as t (k, v)
     on conflict (row_key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [group.rows.map((row) => row.key), values, user.id],
  );
  revalidatePath('/company/benchmarks');
  return { ok: true, message: 'Your figures saved.' };
}
