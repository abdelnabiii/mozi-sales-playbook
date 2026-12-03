// Limits for the public forms (/apply and the survey link) and the intake endpoint, kept in the database so they hold
// across server instances. Server-only. Only a keyed hash of the caller's address is stored.
import { headers } from 'next/headers';
import { hashToken } from './auth.ts';
import { query, queryOne } from './db.ts';
import type { IntakeWindow } from './rate-limits.ts';
import { clientAddress } from './rate-limits.ts';

/** The caller's network address as the proxy reports it: the first address in x-forwarded-for, or a constant. */
export async function callerAddress(): Promise<string> {
  return clientAddress((await headers()).get('x-forwarded-for'));
}

/** A keyed hash of the caller's network address. The address itself is never stored. */
export async function callerHash(): Promise<string> {
  return hashToken(`ip:${await callerAddress()}`);
}

/** The intake limit is per token and client address: one keyed hash of the two together. */
export const intakeCallerHash = (token: string, address: string): string => hashToken(`intake:${token}:${address}`);

export type AttemptKind = 'apply' | 'survey' | 'intake';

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

/** Intake calls from one token and address in the last minute and the last hour, each with its oldest call, for intakeDecision(). */
export async function intakeWindows(callerKey: string): Promise<{ minute: IntakeWindow; hour: IntakeWindow }> {
  const row = await queryOne<{ minute_count: number; minute_oldest: Date | null; hour_count: number; hour_oldest: Date | null }>(
    `select count(*) filter (where at > now() - interval '1 minute')::int as minute_count,
            min(at) filter (where at > now() - interval '1 minute') as minute_oldest,
            count(*)::int as hour_count, min(at) as hour_oldest
       from public_form_attempts where kind = 'intake' and ip_hash = $1 and at > now() - interval '1 hour'`,
    [callerKey],
  );
  return {
    minute: { count: row?.minute_count ?? 0, oldest: row?.minute_oldest ?? null },
    hour: { count: row?.hour_count ?? 0, oldest: row?.hour_oldest ?? null },
  };
}
