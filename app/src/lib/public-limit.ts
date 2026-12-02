// Limits for the public forms (/apply and the survey link), kept in the database so they hold
// across server instances. Server-only. Only a keyed hash of the caller's address is stored.
import { headers } from 'next/headers';
import { hashToken } from './auth.ts';
import { query, queryOne } from './db.ts';

/** A hash of the caller's network address, as the proxy reports it. */
export async function callerHash(): Promise<string> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  const address = forwarded || h.get('x-real-ip')?.trim() || 'unknown';
  return hashToken(`ip:${address.slice(0, 100)}`);
}

export type AttemptKind = 'apply' | 'survey';

/** Attempts of one kind from this address in the last `minutes`, and from this email in the last `emailHours`. */
export async function recentAttempts(kind: AttemptKind, ipHash: string, minutes: number, email?: string, emailHours = 24): Promise<{ fromIp: number; fromEmail: number }> {
  const row = await queryOne<{ from_ip: number; from_email: number }>(
    `select (select count(*)::int from public_form_attempts where kind = $1 and ip_hash = $2 and at > now() - make_interval(mins => $3)) as from_ip,
            (select count(*)::int from public_form_attempts where kind = $1 and $4::text is not null and email = $4 and at > now() - make_interval(hours => $5)) as from_email`,
    [kind, ipHash, minutes, email ?? null, emailHours],
  );
  return { fromIp: row?.from_ip ?? 0, fromEmail: row?.from_email ?? 0 };
}

export async function recordAttempt(kind: AttemptKind, ipHash: string, email: string | null, accepted: boolean): Promise<void> {
  await query(`insert into public_form_attempts (kind, ip_hash, email, accepted) values ($1, $2, $3, $4)`, [kind, ipHash, email, accepted]);
  // Housekeeping: nothing older than a week is needed for any limit.
  await query(`delete from public_form_attempts where at < now() - interval '7 days'`);
}
