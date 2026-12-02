'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '@/lib/action-state';
import { fail, invalid } from '@/lib/action-state';
import { hashToken, INVITE_DAYS, newToken, normaliseEmail, requireRole, RESET_HOURS } from '@/lib/auth';
import { query, queryOne, withTransaction } from '@/lib/db';
import { getOrigin } from '@/lib/request';
import { ROLES } from '@/lib/roles';

const Roles = z.array(z.enum(ROLES)).min(1, 'Choose at least one role.');
const OptionalId = z
  .string()
  .trim()
  .regex(/^\d{0,15}$/)
  .transform((value) => (value === '' ? null : Number(value)));
const Id = z.coerce.number().int().positive();

/** A manager must be an active user who is a manager or top management. */
async function isValidManager(managerId: number): Promise<boolean> {
  const row = await queryOne(
    `select 1 from users where id = $1 and active and roles && array['manager', 'exec']::text[]`,
    [managerId],
  );
  return row !== null;
}

// ---------- invites ----------

const InviteInput = z.object({
  email: z.email('Enter a valid email address.').max(254),
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  roles: Roles,
  managerId: OptionalId,
});

export type InviteCreated = { link: string; email: string; expiresInDays: number };

export async function createInviteAction(
  _prev: ActionState<InviteCreated>,
  formData: FormData,
): Promise<ActionState<InviteCreated>> {
  const exec = await requireRole('exec');
  const parsed = InviteInput.safeParse({
    email: normaliseEmail(String(formData.get('email') ?? '')),
    name: formData.get('name'),
    roles: formData.getAll('roles'),
    managerId: formData.get('managerId') ?? '',
  });
  if (!parsed.success) return invalid(parsed.error);
  const { email, name, roles, managerId } = parsed.data;

  if (await queryOne('select 1 from users where email = $1', [email])) {
    return fail('Check the highlighted fields.', { email: 'Someone with this email already has an account.' });
  }
  if (managerId !== null && !(await isValidManager(managerId))) {
    return fail('Check the highlighted fields.', { managerId: 'Choose an active manager.' });
  }

  const token = newToken();
  await withTransaction(async (client) => {
    // A new invite replaces any earlier unused one for the same email.
    await client.query('delete from invites where email = $1 and accepted_at is null', [email]);
    await client.query(
      `insert into invites (email, name, roles, manager_id, token_hash, expires_at, created_by)
       values ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7)`,
      [email, name, roles, managerId, hashToken(token), INVITE_DAYS, exec.id],
    );
  });

  revalidatePath('/admin/users');
  // The raw token exists only in this link; only its hash is stored.
  return {
    ok: true,
    message: `Invite created for ${email}. Copy the link and send it yourself; it is shown only once.`,
    data: { link: `${await getOrigin()}/invite/${token}`, email, expiresInDays: INVITE_DAYS },
  };
}

export async function revokeInviteAction(formData: FormData): Promise<void> {
  await requireRole('exec');
  const id = Id.safeParse(formData.get('id'));
  if (!id.success) return;
  await query('delete from invites where id = $1 and accepted_at is null', [id.data]);
  revalidatePath('/admin/users');
}

// ---------- users ----------

const UpdateInput = z.object({
  id: Id,
  roles: Roles,
  managerId: OptionalId,
  active: z.boolean(),
});

export async function updateUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const exec = await requireRole('exec');
  const parsed = UpdateInput.safeParse({
    id: formData.get('id'),
    roles: formData.getAll('roles'),
    managerId: formData.get('managerId') ?? '',
    active: formData.get('active') === 'on',
  });
  if (!parsed.success) return invalid(parsed.error);
  const { id, roles, managerId, active } = parsed.data;

  if (id === exec.id) {
    if (!roles.includes('exec')) return fail('You cannot remove your own top management role.', { roles: 'Keep top management for yourself.' });
    if (!active) return fail('You cannot deactivate yourself.');
  }
  if (managerId === id) return fail('Check the highlighted fields.', { managerId: 'A person cannot be their own manager.' });
  if (managerId !== null && !(await isValidManager(managerId))) {
    return fail('Check the highlighted fields.', { managerId: 'Choose an active manager.' });
  }

  const updated = await query('update users set roles = $2, manager_id = $3, active = $4 where id = $1', [
    id,
    roles,
    managerId,
    active,
  ]);
  if (updated.rowCount === 0) return fail('That person no longer exists.');
  if (!active) await query('delete from sessions where user_id = $1', [id]);

  revalidatePath('/admin/users');
  revalidatePath(`/admin/users/${id}`);
  return { ok: true, message: 'Saved.' };
}

const ActiveInput = z.object({ id: Id, active: z.enum(['true', 'false']) });

/** Deactivate or reactivate from the list. Deactivating signs the person out everywhere. */
export async function setActiveAction(formData: FormData): Promise<void> {
  const exec = await requireRole('exec');
  const parsed = ActiveInput.safeParse({ id: formData.get('id'), active: formData.get('active') });
  if (!parsed.success) return;
  const active = parsed.data.active === 'true';
  // An exec cannot deactivate themselves.
  if (parsed.data.id === exec.id && !active) return;
  await query('update users set active = $2 where id = $1', [parsed.data.id, active]);
  if (!active) await query('delete from sessions where user_id = $1', [parsed.data.id]);
  revalidatePath('/admin/users');
}

// ---------- password reset links ----------

export type ResetLinkCreated = { link: string; hours: number };

/**
 * Generate a one-time link with which the person sets a new password. The app sends no
 * email: top management copies the link and passes it on. Only the token's keyed hash is
 * stored. The account is not locked: the current password works until the link is used.
 */
export async function createResetLinkAction(
  _prev: ActionState<ResetLinkCreated>,
  formData: FormData,
): Promise<ActionState<ResetLinkCreated>> {
  const exec = await requireRole('exec');
  const parsed = Id.safeParse(formData.get('id'));
  if (!parsed.success) return fail('That person was not found.');
  const target = await queryOne<{ id: number; name: string; active: boolean }>('select id, name, active from users where id = $1', [parsed.data]);
  if (!target) return fail('That person was not found.');
  if (!target.active) return fail('This person is deactivated. Reactivate them before sending a reset link.');

  const token = newToken();
  await withTransaction(async (client) => {
    // A new link replaces any earlier unused one for the same person.
    await client.query('delete from reset_tokens where user_id = $1 and used_at is null', [target.id]);
    await client.query(
      `insert into reset_tokens (user_id, token_hash, expires_at, created_by)
       values ($1, $2, now() + make_interval(hours => $3), $4)`,
      [target.id, hashToken(token), RESET_HOURS, exec.id],
    );
  });
  return {
    ok: true,
    message: `Reset link created for ${target.name}. Copy it and pass it on yourself; it is shown only once and works once.`,
    data: { link: `${await getOrigin()}/reset/${token}`, hours: RESET_HOURS },
  };
}
