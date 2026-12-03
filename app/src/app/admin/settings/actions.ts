'use server';

import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import { parseIntList, PLACEHOLDER_KEYS, setSettings } from '@/lib/settings';
import { isValidTimeZone } from '@/lib/time';

/** Field names cannot contain spaces reliably, so 'DELIVERY LEAD' is posted as 'ph_DELIVERY_LEAD'. */
const fieldFor = (key: string) => `ph_${key.replace(/ /g, '_')}`;

const PlaceholderValue = z.string().trim().max(200, 'Use 200 characters or fewer.');

export async function savePlaceholdersAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const entries: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const key of PLACEHOLDER_KEYS) {
    const field = fieldFor(key);
    const parsed = PlaceholderValue.safeParse(formData.get(field) ?? '');
    if (parsed.success) entries[`placeholder.${key}`] = parsed.data;
    else errors[field] = parsed.error.issues[0]?.message ?? 'Not valid.';
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await setSettings(entries);
  // Placeholders appear in every rendered chapter.
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Placeholders saved.' };
}

const whole = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,6}$/, `${label} must be a whole number.`)
    .transform(Number)
    .refine((n) => n >= min && n <= max, `${label} must be between ${min} and ${max}.`);

const RulesInput = z
  .object({
    callsPerDay: z.string().trim(),
    emailDays: z.string().trim(),
    textDays: z.string().trim(),
    textOnOptIn: z.boolean(),
    bookingMaxDays: whole('Booking window', 0, 60),
    conversationMinSeconds: whole('Conversation length', 1, 3600),
    pipelineDays: whole('Pipeline look-back', 1, 730),
    timezone: z.string().trim().refine(isValidTimeZone, 'Enter a time zone such as Europe/London or UTC.'),
  })
  .superRefine((value, ctx) => {
    const calls = parseIntList(value.callsPerDay);
    if (!calls || calls.length < 1 || calls.length > 14 || calls.some((n) => n > 20)) {
      ctx.addIssue({
        code: 'custom',
        path: ['callsPerDay'],
        message: 'List the call attempts for each day, separated by commas, for example 3,2,1,1 (1 to 14 days).',
      });
      return;
    }
    if (calls.reduce((sum, n) => sum + n, 0) < 1) {
      ctx.addIssue({ code: 'custom', path: ['callsPerDay'], message: 'The cadence needs at least one call attempt.' });
    }
    for (const key of ['emailDays', 'textDays'] as const) {
      const days = parseIntList(value[key]);
      if (!days || days.some((d) => d < 1 || d > calls.length)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `List day numbers from 1 to ${calls.length}, separated by commas, or leave it empty.`,
        });
      }
    }
  });

const tidyList = (value: string) => (parseIntList(value) ?? []).join(',');

export async function saveRulesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const parsed = RulesInput.safeParse({
    callsPerDay: formData.get('callsPerDay') ?? '',
    emailDays: formData.get('emailDays') ?? '',
    textDays: formData.get('textDays') ?? '',
    textOnOptIn: formData.get('textOnOptIn') === 'on',
    bookingMaxDays: formData.get('bookingMaxDays') ?? '',
    conversationMinSeconds: formData.get('conversationMinSeconds') ?? '',
    pipelineDays: formData.get('pipelineDays') ?? '',
    timezone: formData.get('timezone') ?? '',
  });
  if (!parsed.success) return invalid(parsed.error);
  const v = parsed.data;
  await setSettings({
    'cadence.calls_per_day': tidyList(v.callsPerDay),
    'cadence.email_days': tidyList(v.emailDays),
    'cadence.text_days': tidyList(v.textDays),
    'cadence.text_on_opt_in': v.textOnOptIn ? 'true' : 'false',
    booking_max_days: String(v.bookingMaxDays),
    conversation_min_seconds: String(v.conversationMinSeconds),
    pipeline_days: String(v.pipelineDays),
    timezone: v.timezone,
  });
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Rules saved.' };
}

/** Replace the lead intake token. Anything still posting with the old token stops working. */
export async function regenerateIntakeTokenAction(): Promise<void> {
  await requireRole('exec');
  await setSettings({ intake_token: randomBytes(24).toString('hex') });
  revalidatePath('/admin/settings');
}

/** The intake limit per token and client address. Empty means the app's own default. Top management only. */
export async function saveIntakeLimitsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const errors: Record<string, string> = {};
  const settings: Record<string, string> = {};
  for (const [field, key, label] of [
    ['intake_limit_per_minute', 'intake.limit_per_minute', 'Calls in one minute'],
    ['intake_limit_per_hour', 'intake.limit_per_hour', 'Calls in one hour'],
  ] as const) {
    const value = String(formData.get(field) ?? '').trim();
    if (!/^\d{0,6}$/.test(value) || value === '0') errors[field] = `${label}: enter a whole number of 1 or more, or leave it empty.`;
    settings[key] = value;
  }
  if (Object.keys(errors).length > 0) return fail('Check the highlighted fields.', errors);
  await setSettings(settings);
  revalidatePath('/admin/settings');
  return { ok: true, message: 'Intake limits saved.' };
}

// ---------- closer rules ----------

const optionalWhole = (label: string, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{0,4}$/, `${label} must be a whole number, or empty.`)
    .refine((value) => value === '' || Number(value) <= max, `${label} must be ${max} or less.`);

const CLOSER_FIELDS = {
  reengage_after_days: whole('Re-engagement wait', 1, 365),
  closer_max_scheduled_per_day: whole('Cap on scheduled calls', 1, 200),
  confirm_no_reply_hours: whole('No-reply message', 1, 168),
  confirm_request_hours_before: whole('Confirmation request', 1, 168),
  confirm_cancel_hours_before: whole('Cancellation', 1, 168),
  confirm_reminder_hours_before: whole('Short reminder', 1, 24),
  noshow_daily_days: whole('Daily no-show contact', 1, 60),
  noshow_direct_days: whole('Direct requests', 1, 120),
  noshow_week2_contacts: optionalWhole('Lighter contacts', 60),
  nurture_proof_days_before: whole('Nurture step 3', 1, 30),
  reengage_interval_days: optionalWhole('Interval between re-engagement steps', 365),
} as const;

const CloserRulesInput = z.object(CLOSER_FIELDS).superRefine((value, ctx) => {
  if (value.confirm_cancel_hours_before > value.confirm_request_hours_before) {
    ctx.addIssue({ code: 'custom', path: ['confirm_cancel_hours_before'], message: 'Cancellation comes after the confirmation request, so it must be the smaller number of hours.' });
  }
  if (value.noshow_direct_days < value.noshow_daily_days) {
    ctx.addIssue({ code: 'custom', path: ['noshow_direct_days'], message: 'This cannot be shorter than the days of daily contact.' });
  }
});

/** The closer's timings: the priority list, the confirmation timeline, no-shows, nurture and re-engagement. */
export async function saveCloserRulesAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireRole('exec');
  const raw = Object.fromEntries(Object.keys(CLOSER_FIELDS).map((key) => [key, String(formData.get(key) ?? '')]));
  const parsed = CloserRulesInput.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);
  await setSettings(Object.fromEntries(Object.entries(parsed.data).map(([key, value]) => [key, String(value)])));
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Closer rules saved.' };
}
