'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { requireUser } from '@/lib/auth';
import { query, withTransaction } from '@/lib/db';
import { findDuplicateLead, getLeadIfAllowed, insertLead, isActiveWithRole, lockLeadInserts } from '@/lib/lead-data';
import { cleanEmail, isValidEmail, isValidPhone, leadAccess, TIERS } from '@/lib/leads';
import { hasRole, isLeader } from '@/lib/roles';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((value) => (value === '' ? null : value));
const OptionalId = z
  .string()
  .trim()
  .regex(/^\d{0,15}$/)
  .transform((value) => (value === '' ? null : Number(value)));

/** The sources a person can choose when adding a lead by hand. `import` is for CSV files. */
const MANUAL_SOURCES = ['referral', 'walk_in', 'cold_list', 'opt_in'] as const;

const NewLeadInput = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(200),
  email: optionalText(254),
  phone: optionalText(40),
  company: optionalText(200),
  source: z.enum(MANUAL_SOURCES, { message: 'Choose a source.' }),
  source_detail: optionalText(200),
  tier: z.enum(['', ...TIERS]),
  notes: optionalText(4000),
  setterId: OptionalId,
  referredById: OptionalId,
  // Anyone may add a test lead: it is left out of every metric and carries a "Test" badge.
  isTest: z.boolean(),
});

export async function createLeadAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? '');
  const parsed = NewLeadInput.safeParse({
    name: text('name'),
    email: text('email'),
    phone: text('phone'),
    company: text('company'),
    source: formData.get('source'),
    source_detail: text('source_detail'),
    tier: text('tier'),
    notes: text('notes'),
    setterId: text('setterId'),
    referredById: text('referredById'),
    isTest: formData.get('isTest') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const input = parsed.data;
  const email = cleanEmail(input.email);

  const errors: Record<string, string> = {};
  if (email && !isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if (input.phone && !isValidPhone(input.phone)) errors.phone = 'Enter a valid phone number.';

  // A rep may give a lead to themselves or leave it for the pool; a manager or top management may choose any setter.
  let setterId = input.setterId;
  if (setterId !== null) {
    if (!isLeader(user) && setterId !== user.id) errors.setterId = 'You can assign a lead to yourself or leave it unassigned.';
    else if (!(await isActiveWithRole(setterId, 'setter'))) errors.setterId = 'Choose an active setter.';
  }
  // A closer who is not a setter keeps the lead they bring in; otherwise they could not open it again.
  const closerId = hasRole(user, 'closer') && !hasRole(user, 'setter') && !isLeader(user) ? user.id : null;
  if (!isLeader(user) && !hasRole(user, 'setter')) setterId = null;

  let referredBy: number | null = null;
  if (input.source === 'referral' && input.referredById !== null) {
    const referrer = await findReferrer(user, input.referredById);
    if (!referrer) errors.referredById = 'Choose the referrer from the list.';
    else referredBy = referrer.id;
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);

  const result = await withTransaction(async (client) => {
    await lockLeadInserts(client);
    const duplicate = await findDuplicateLead(email, input.phone, client);
    if (duplicate !== null) return { duplicate };
    const id = await insertLead(
      {
        name: input.name,
        email,
        phone: input.phone,
        company: input.company,
        source: input.source,
        source_detail: input.source_detail,
        tier: input.tier || null,
        notes: input.notes,
        setter_id: setterId,
        closer_id: closerId,
        referred_by_lead_id: referredBy,
        opted_in_at: input.source === 'opt_in' ? new Date() : null,
        created_by: user.id,
        is_test: input.isTest,
      },
      client,
    );
    return { id };
  });
  if ('duplicate' in result) {
    return fail(`A lead with this email or phone number already exists (lead ${result.duplicate}). Nothing was added.`, {
      email: email ? 'Already on a lead.' : '',
      phone: input.phone ? 'Already on a lead.' : '',
    });
  }

  revalidatePath('/leads');
  revalidatePath('/setter');
  // Someone who cannot open the new lead (a setter who left it for the pool can) goes back to the list.
  const visible = (await getLeadIfAllowed(user, result.id)) !== null;
  redirect(visible ? `/leads/${result.id}` : '/leads');
}

export type Referrer = { id: number; name: string; company: string | null; status: string };

/** A referrer must be a lead this person may see, or a customer (a won lead), whose name is all they are shown. */
async function findReferrer(user: { id: number; roles: readonly string[] }, id: number): Promise<Referrer | null> {
  const access = leadAccess(user, { alias: 'l', firstParam: 2 });
  const { rows } = await query<Referrer>(
    `select l.id, l.name, l.company, l.status from leads l where l.id = $1 and (l.status = 'won' or ${access.sql})`,
    [id, ...access.params],
  );
  return rows[0] ?? null;
}

/** "Referred by" lookup: up to eight leads by name, email or company. */
export async function searchReferrersAction(term: string): Promise<Referrer[]> {
  const user = await requireUser();
  const q = String(term ?? '').trim().toLowerCase().slice(0, 100);
  if (q.length < 2) return [];
  const access = leadAccess(user, { alias: 'l', firstParam: 2 });
  const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const { rows } = await query<Referrer>(
    `select l.id, l.name, l.company, l.status
       from leads l
      where (l.status = 'won' or ${access.sql})
        and (lower(l.name) like $1 or lower(coalesce(l.email, '')) like $1 or lower(coalesce(l.company, '')) like $1)
      order by (l.status = 'won') desc, lower(l.name)
      limit 8`,
    [like, ...access.params],
  );
  return rows;
}
