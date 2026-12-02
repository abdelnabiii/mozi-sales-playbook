// Database access for the hiring pipeline. Server-only. Applicant records hold personal data:
// every caller must already have checked for a manager or top management.
import { notFound } from 'next/navigation';
import type { PoolClient } from 'pg';
import { getChapterSource } from './content.ts';
import { candidateSources } from './content-tables.ts';
import { query, queryOne } from './db.ts';
import type { MatchAnswer, RoleApplied, SourceKey, Stage } from './hiring.ts';
import { SOURCE_KEYS } from './hiring.ts';
import { getAllSettings, parseBool, parseOptionalCount } from './settings.ts';

export const chapter07 = (): string => getChapterSource('07')?.markdown ?? '';

export type Applicant = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  source: SourceKey | null;
  referred_by_user: number | null;
  role_applied: RoleApplied;
  video_url: string | null;
  cv_url: string | null;
  match_buyer: string | null;
  match_process: string | null;
  match_product: string | null;
  buyer_met: MatchAnswer;
  process_met: MatchAnswer;
  product_met: MatchAnswer;
  years_experience: string | null;
  stage: Stage;
  applied_at: Date;
  group_call_at: Date | null;
  skills_call_at: Date | null;
  culture_call_at: Date | null;
  offer_at: Date | null;
  hired_at: Date | null;
  closed_at: Date | null;
  closed_from: Stage | null;
  closed_reason: string | null;
  ready_to_hire_at: Date | null;
  ready_to_hire_by: number | null;
  invite_id: number | null;
  user_id: number | null;
  owner_id: number | null;
  notes: string | null;
  via_public_form: boolean;
  created_at: Date;
};

export async function getApplicant(id: number): Promise<Applicant | null> {
  return queryOne<Applicant>(`select * from applicants where id = $1`, [id]);
}

/** For pages: the applicant, or the 404 page. The page has already required a manager or top management. */
export async function requireApplicant(idText: string): Promise<Applicant> {
  if (!/^\d{1,15}$/.test(idText)) notFound();
  const applicant = await getApplicant(Number(idText));
  if (!applicant) notFound();
  return applicant;
}

/** The candidate sources as options: the key the table stores and the playbook's own name for it. */
export function sourceOptions(): { key: SourceKey; label: string }[] {
  const rows = candidateSources(chapter07());
  return [...SOURCE_KEYS.map((key, index) => ({ key: key as SourceKey, label: rows[index]?.source ?? key.replace(/_/g, ' ') })), { key: 'other' as SourceKey, label: 'Other' }];
}

export type NewApplicant = {
  name: string;
  email: string;
  phone: string | null;
  source: SourceKey | null;
  referredByUser?: number | null;
  roleApplied: RoleApplied;
  videoUrl: string | null;
  cvUrl: string | null;
  matchBuyer: string | null;
  matchProcess: string | null;
  matchProduct: string | null;
  yearsExperience: number | null;
  ownerId?: number | null;
  notes?: string | null;
  viaPublicForm: boolean;
};

/** Insert an applicant at stage "applied" with its first history line. `userId` is null for the public form. */
export async function insertApplicant(client: PoolClient, a: NewApplicant, userId: number | null): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `insert into applicants (name, email, phone, source, referred_by_user, role_applied, video_url, cv_url, match_buyer, match_process, match_product,
                             years_experience, owner_id, notes, via_public_form)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) returning id`,
    [a.name, a.email, a.phone, a.source, a.referredByUser ?? null, a.roleApplied, a.videoUrl, a.cvUrl, a.matchBuyer, a.matchProcess, a.matchProduct,
      a.yearsExperience, a.ownerId ?? null, a.notes ?? null, a.viaPublicForm],
  );
  await client.query(`insert into applicant_events (applicant_id, kind, to_stage, note, user_id) values ($1, 'created', 'applied', $2, $3)`, [
    rows[0].id,
    a.viaPublicForm ? 'Applied through the public form.' : 'Added by hand.',
    userId,
  ]);
  return rows[0].id;
}

export const PAGE_TEXT_FIELDS = [
  { key: 'hiring.page.vision', field: 'vision', label: 'Sales team vision', outline: 'Sales team vision' },
  { key: 'hiring.page.who_for', field: 'who_for', label: 'Who this is for', outline: 'Who this is for' },
  { key: 'hiring.page.expectations', field: 'expectations', label: 'What we expect from you', outline: 'What we expect from you' },
  { key: 'hiring.page.pay_summary', field: 'pay_summary', label: 'Pay summary', outline: 'Pay and commission structure' },
  { key: 'hiring.page.location', field: 'location', label: 'Location', outline: 'Location' },
] as const;

export type HiringSettings = {
  publicFormEnabled: boolean;
  /** Null until the team sets one: the playbook gives no pass mark. */
  skillsPassMark: number | null;
  /** The source team's figure is one year. Null when cleared. */
  minYearsExperience: number | null;
  page: Record<(typeof PAGE_TEXT_FIELDS)[number]['field'], string>;
};

export async function getHiringSettings(): Promise<HiringSettings> {
  const raw = await getAllSettings();
  return {
    publicFormEnabled: parseBool(raw['hiring.public_form_enabled'], false),
    skillsPassMark: parseOptionalCount(raw['hiring.skills_pass_mark']),
    minYearsExperience: parseOptionalCount(raw['hiring.min_years_experience']),
    page: Object.fromEntries(PAGE_TEXT_FIELDS.map((f) => [f.field, (raw[f.key] ?? '').trim()])) as HiringSettings['page'],
  };
}

export type StageCount = { stage: Stage; n: number };

export async function stageCounts(): Promise<Map<Stage, number>> {
  const { rows } = await query<StageCount>(`select stage, count(*)::int as n from applicants group by stage`);
  return new Map(rows.map((row) => [row.stage, row.n]));
}
