'use server';

// Referral asks (playbook chapters 04 and 06): recording that a customer was asked,
// and adding each person they named as a new lead.
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from './action-state.ts';
import { fail, invalid } from './action-state.ts';
import { requireUser } from './auth.ts';
import { query, withTransaction } from './db.ts';
import { findDuplicateLead, getLeadIfAllowed, insertLead, lockLeadInserts } from './lead-data.ts';
import { cleanEmail, isValidEmail, isValidPhone } from './leads.ts';
import { hasRole } from './roles.ts';

const Id = z.coerce.number().int().positive();
const NOT_ALLOWED = 'Only a closer or a manager records referrals.';

function refresh(leadId: number, appointmentId: number | null) {
  revalidatePath(`/leads/${leadId}`);
  revalidatePath('/leads');
  revalidatePath('/closer');
  revalidatePath('/daily');
  if (appointmentId !== null) revalidatePath(`/appointments/${appointmentId}`);
}

const AskInput = z.object({
  leadId: Id,
  appointmentId: z.string().regex(/^\d{0,15}$/),
  onCall: z.boolean(),
  namesReceived: z.coerce.number({ message: 'Enter a number.' }).int('Enter a whole number.').min(0, 'Enter zero or more.').max(50, 'That is too many names for one ask.'),
});

/** Record one referral ask of a customer: on the closing call, or in follow-up. */
export async function logReferralAskAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!hasRole(user, 'closer', 'manager', 'exec')) return fail(NOT_ALLOWED);
  const parsed = AskInput.safeParse({
    leadId: formData.get('leadId'),
    appointmentId: String(formData.get('appointmentId') ?? ''),
    onCall: formData.get('onCall') === 'true',
    namesReceived: String(formData.get('namesReceived') ?? '') || '0',
  });
  if (!parsed.success) return invalid(parsed.error);
  const { leadId, onCall, namesReceived } = parsed.data;
  const lead = await getLeadIfAllowed(user, leadId);
  if (!lead) return fail('You do not have access to this lead.');
  if (lead.status !== 'won') return fail('A referral ask is recorded for a customer: close the sale first.');
  if (lead.do_not_contact) return fail('This lead has opted out and must not be contacted.');

  // The ask belongs to the closer who made it: the signed-in closer, otherwise the customer's closer.
  const closerId = hasRole(user, 'closer') ? user.id : lead.closer_id;
  await query(`insert into referral_asks (customer_lead_id, closer_id, on_call, names_received) values ($1, $2, $3, $4)`, [
    leadId,
    closerId,
    onCall,
    namesReceived,
  ]);
  refresh(leadId, parsed.data.appointmentId === '' ? null : Number(parsed.data.appointmentId));
  return {
    ok: true,
    message: namesReceived > 0 ? `Referral ask logged with ${namesReceived} ${namesReceived === 1 ? 'name' : 'names'}. Add each person below.` : 'Referral ask logged.',
  };
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((value) => (value === '' ? null : value));

const ReferredInput = z.object({
  customerLeadId: Id,
  appointmentId: z.string().regex(/^\d{0,15}$/),
  name: z.string().trim().min(1, 'Enter a name.').max(200),
  phone: optional(40),
  email: optional(254),
});

export type ReferredCreated = { id: number; name: string };

/** Add a person the customer named as a new lead: source referral, referred by the customer, owned by the closer. */
export async function addReferredLeadAction(
  _prev: ActionState<ReferredCreated>,
  formData: FormData,
): Promise<ActionState<ReferredCreated>> {
  const user = await requireUser();
  if (!hasRole(user, 'closer', 'manager', 'exec')) return fail(NOT_ALLOWED);
  const parsed = ReferredInput.safeParse({
    customerLeadId: formData.get('customerLeadId'),
    appointmentId: String(formData.get('appointmentId') ?? ''),
    name: String(formData.get('referredName') ?? ''),
    phone: String(formData.get('referredPhone') ?? ''),
    email: String(formData.get('referredEmail') ?? ''),
  });
  if (!parsed.success) {
    const state = invalid(parsed.error);
    const errors = state.errors ?? {};
    return { ...state, errors: { referredName: errors.name, referredPhone: errors.phone, referredEmail: errors.email } as Record<string, string> };
  }
  const input = parsed.data;
  const customer = await getLeadIfAllowed(user, input.customerLeadId);
  if (!customer) return fail('You do not have access to this lead.');
  if (customer.status !== 'won') return fail('Referrals are added for a customer.');

  const email = cleanEmail(input.email);
  const errors: Record<string, string> = {};
  if (email && !isValidEmail(email)) errors.referredEmail = 'Enter a valid email address.';
  if (input.phone && !isValidPhone(input.phone)) errors.referredPhone = 'Enter a valid phone number.';
  if (!email && !input.phone) errors.referredPhone = 'Enter a phone number or an email address.';
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);

  const closerId = hasRole(user, 'closer') ? user.id : customer.closer_id;
  const result = await withTransaction(async (client) => {
    await lockLeadInserts(client);
    const duplicate = await findDuplicateLead(email, input.phone, client);
    if (duplicate !== null) return { duplicate };
    const id = await insertLead(
      {
        name: input.name,
        email,
        phone: input.phone,
        company: null,
        source: 'referral',
        source_detail: `Referred by ${customer.name}`,
        tier: null,
        notes: null,
        closer_id: closerId,
        referred_by_lead_id: customer.id,
        created_by: user.id,
      },
      client,
    );
    return { id };
  });
  if ('duplicate' in result) {
    return fail('A lead with this phone number or email already exists.', { referredPhone: `Already in the system as lead ${result.duplicate}.` });
  }
  refresh(customer.id, input.appointmentId === '' ? null : Number(input.appointmentId));
  return { ok: true, message: `${input.name} added as a referral lead.`, data: { id: result.id, name: input.name } };
}
