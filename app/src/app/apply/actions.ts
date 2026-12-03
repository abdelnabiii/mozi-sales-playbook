'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { normaliseEmail } from '@/lib/auth';
import { queryOne, withTransaction } from '@/lib/db';
import { getFormTokenKey } from '@/lib/form-key';
import { checkFormToken } from '@/lib/form-token';
import { APPLY_LIMITS, isHttpUrl, isSource, ROLES_APPLIED, withinApplyLimits } from '@/lib/hiring';
import { getHiringSettings, insertApplicant } from '@/lib/hiring-data';
import { callerHash, recentAttempts, recordAttempt } from '@/lib/public-limit';

const answer = (label: string) => z.string().trim().min(1, `${label}: please answer this.`).max(2000, `${label}: keep this under 2,000 characters.`);

const ApplyInput = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(120, 'Name: keep this under 120 characters.'),
  email: z.email('Enter a valid email address.').max(254),
  phone: z.string().trim().min(5, 'Enter a phone number.').max(40, 'Phone: keep this under 40 characters.').regex(/^[0-9+() .-]+$/, 'Phone: use digits, spaces and + ( ) - only.'),
  role_applied: z.enum(ROLES_APPLIED, 'Choose the role you are applying for.'),
  years_experience: z.string().trim().regex(/^\d{1,2}(\.\d)?$/, 'Years of selling experience: enter a number such as 2 or 1.5.').transform(Number),
  match_buyer: answer('Buyers'),
  match_process: answer('Sales process'),
  match_product: answer('Products'),
  video_url: z.string().trim().refine(isHttpUrl, 'The 60-second video link is required and must start with http:// or https://.'),
  cv_url: z.string().trim().refine((v) => v === '' || isHttpUrl(v), 'CV link: it must start with http:// or https://.').transform((v) => (v === '' ? null : v)),
  source: z.string().trim().refine((v) => v === '' || isSource(v), 'Choose how you heard about the role from the list.').transform((v) => (v === '' ? null : v)),
});

const FIELDS = Object.keys(ApplyInput.shape);
const STALE = 'We could not take this application. Please reload the page and send it again.';
const LIMITED = 'We could not take this application: one has already been received from this email address or too many have been sent from this connection. Please try again later.';

/**
 * The public application form. No session: anyone may post here while the form is switched on.
 * Input is validated, a hidden field catches simple bots, a signed and time-stamped token ties the
 * submission to a page this server rendered a few seconds to a few hours earlier, and attempts are
 * limited per email and per network address in the database. No third-party service is involved.
 * Nothing about existing applicants or users is revealed.
 */
export async function applyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!(await getHiringSettings()).publicFormEnabled) return fail('Applications are not open at the moment.');
  // The honeypot: a field people never see. A bot that fills it is told all went well, and nothing is stored.
  if (String(formData.get('website') ?? '').trim() !== '') redirect('/apply?sent=1');

  // The signed token the page was rendered with: the submission must come from a page rendered a
  // few seconds to a few hours ago. Anything else gets one neutral message and counts against the address.
  if (checkFormToken(await getFormTokenKey(), 'apply', String(formData.get('form_token') ?? '')) !== 'ok') {
    await recordAttempt('apply', await callerHash(), null, false);
    return fail(STALE);
  }

  const raw = Object.fromEntries(FIELDS.map((k) => [k, String(formData.get(k) ?? '').slice(0, 5000)]));
  raw.email = normaliseEmail(raw.email);
  const parsed = ApplyInput.safeParse(raw);
  const ipHash = await callerHash();
  const email = parsed.success ? parsed.data.email : null;
  const [counts, existing] = await Promise.all([
    recentAttempts('apply', ipHash, APPLY_LIMITS.perIpMinutes, email ?? undefined, APPLY_LIMITS.perEmailHours),
    email ? queryOne(`select 1 from applicants where lower(email) = $1 and stage not in ('rejected', 'withdrawn') and applied_at > now() - make_interval(hours => $2)`, [email, APPLY_LIMITS.perEmailHours]) : null,
  ]);
  if (!withinApplyLimits(counts) || existing) {
    await recordAttempt('apply', ipHash, null, false);
    return fail(LIMITED);
  }
  // An invalid attempt counts against the address only, so a typing mistake does not lock an email out.
  if (!parsed.success) {
    await recordAttempt('apply', ipHash, null, false);
    return invalid(parsed.error);
  }
  const a = parsed.data;
  await withTransaction((client) =>
    insertApplicant(client, {
      name: a.name, email: a.email, phone: a.phone, source: a.source as never, roleApplied: a.role_applied, videoUrl: a.video_url, cvUrl: a.cv_url,
      matchBuyer: a.match_buyer, matchProcess: a.match_process, matchProduct: a.match_product, yearsExperience: a.years_experience, viaPublicForm: true,
    }, null),
  );
  await recordAttempt('apply', ipHash, a.email, true);
  redirect('/apply?sent=1');
}
