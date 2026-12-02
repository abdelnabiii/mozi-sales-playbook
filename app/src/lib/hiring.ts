// The recruiting funnel of playbook chapter 07: stages, who may move an applicant, the three
// matches and the skills-call total. Pure.

export const STAGES = ['applied', 'group_call', 'skills_call', 'culture_call', 'offer', 'hired', 'rejected', 'withdrawn'] as const;
export type Stage = (typeof STAGES)[number];
/** The stages an applicant moves through, in order. */
export const PIPELINE: readonly Stage[] = ['applied', 'group_call', 'skills_call', 'culture_call', 'offer', 'hired'];
export const CLOSED: readonly Stage[] = ['rejected', 'withdrawn'];

export const STAGE_LABELS: Record<Stage, string> = {
  applied: 'Applied',
  group_call: 'Group call',
  skills_call: 'Skills call',
  culture_call: 'Culture call',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/** The date column that records when an applicant reached a stage. */
export const STAGE_DATE_COLUMN: Record<Stage, string> = {
  applied: 'applied_at',
  group_call: 'group_call_at',
  skills_call: 'skills_call_at',
  culture_call: 'culture_call_at',
  offer: 'offer_at',
  hired: 'hired_at',
  rejected: 'closed_at',
  withdrawn: 'closed_at',
};

export const isStage = (value: unknown): value is Stage => typeof value === 'string' && (STAGES as readonly string[]).includes(value);
export const isOpen = (stage: Stage): boolean => stage !== 'hired' && !CLOSED.includes(stage);

/** The stage after this one, or null at the end of the funnel and for a closed application. */
export function nextStage(stage: Stage): Stage | null {
  const index = PIPELINE.indexOf(stage);
  return index === -1 || index === PIPELINE.length - 1 ? null : PIPELINE[index + 1];
}

export const ROLES_APPLIED = ['setter', 'closer', 'manager'] as const;
export type RoleApplied = (typeof ROLES_APPLIED)[number];
export const ROLE_APPLIED_LABELS: Record<RoleApplied, string> = { setter: 'Setter', closer: 'Closer', manager: 'Sales manager' };

/** The playbook's candidate sources, in the order of its table (chapter 07, "Candidate sources"). */
export const SOURCE_KEYS = ['employee_referral', 'own_content', 'email_list', 'recruiter', 'paid_advertising', 'community', 'coaching_group', 'direct_outreach'] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number] | 'other';
export const isSource = (value: unknown): value is SourceKey => value === 'other' || (typeof value === 'string' && (SOURCE_KEYS as readonly string[]).includes(value));

export type TransitionState = {
  stage: Stage;
  hasVideo: boolean;
  hasSkillsScorecard: boolean;
  hasCultureForm: boolean;
};
export type Actor = { roles: readonly string[] };
export type TransitionCheck = { ok: true } | { ok: false; reason: string };

const leader = (actor: Actor) => actor.roles.includes('manager') || actor.roles.includes('exec');
const no = (reason: string): TransitionCheck => ({ ok: false, reason });

/**
 * May this person move the applicant to `to`? One stage forward at a time, and each stage's own
 * record must exist before the applicant leaves it: the 60-second video before the group call
 * (the playbook screens videos before inviting anyone), the scorecard before leaving the skills
 * call, the culture form before an offer. Hiring is top management's step and has its own action.
 */
export function canMove(actor: Actor, state: TransitionState, to: Stage): TransitionCheck {
  if (!leader(actor)) return no('Only a manager or top management can move an applicant.');
  if (!isOpen(state.stage)) return no('This application is closed.');
  if (CLOSED.includes(to)) return { ok: true };
  if (to === 'hired') return canHire(actor, state.stage);
  if (nextStage(state.stage) !== to) return no('An applicant moves one stage at a time.');
  if (state.stage === 'applied' && !state.hasVideo) return no('Add the 60-second video link first: videos are screened before anyone is invited to the group call.');
  if (state.stage === 'skills_call' && !state.hasSkillsScorecard) return no('Save the skills-call scorecard first.');
  if (state.stage === 'culture_call' && !state.hasCultureForm) return no('Save the culture-call form first.');
  return { ok: true };
}

/** Only top management hires, and only from the offer stage. */
export function canHire(actor: Actor, stage: Stage): TransitionCheck {
  if (!actor.roles.includes('exec')) return no('Only top management can complete a hire. A manager marks the applicant ready to hire.');
  if (stage !== 'offer') return no('An applicant is hired from the offer stage.');
  return { ok: true };
}

/** The invite link is shown once. Top management can issue a fresh one until the invite has been accepted. */
export function canReissueInvite(actor: Actor, stage: Stage, hasAccount: boolean): TransitionCheck {
  if (!actor.roles.includes('exec')) return no('Only top management can create an invite.');
  if (stage !== 'hired') return no('A new invite link is for an applicant who has been hired.');
  if (hasAccount) return no('This person has already accepted their invite.');
  return { ok: true };
}

/** A manager or top management marks an applicant ready to hire, at the offer stage. */
export function canMarkReady(actor: Actor, stage: Stage): TransitionCheck {
  if (!leader(actor)) return no('Only a manager or top management can do this.');
  if (stage !== 'offer') return no('An applicant is marked ready at the offer stage.');
  return { ok: true };
}

// ---------- the three matches ----------

/** The source team's figure for the "plus one": at least one year of selling experience (chapter 07). The setting's default. */
export const SOURCE_MIN_YEARS = 1;

export type MatchAnswer = 'yes' | 'no' | 'unknown';
export type MatchSummary = {
  /** How many of buyer, process and product are recorded as matched. */
  matched: number;
  unknown: number;
  buyerMatched: boolean;
  /** Null when the years are not given or no minimum is set. */
  yearsMet: boolean | null;
  /** The playbook's rule: at least two of the three matches, plus the year. Null while it cannot be judged. */
  meetsRule: boolean | null;
};

export function matchSummary(m: { buyer: MatchAnswer; process: MatchAnswer; product: MatchAnswer; years: number | null }, minYears: number | null): MatchSummary {
  const answers = [m.buyer, m.process, m.product];
  const matched = answers.filter((a) => a === 'yes').length;
  const unknown = answers.filter((a) => a === 'unknown').length;
  const yearsMet = m.years === null || minYears === null ? null : m.years >= minYears;
  let meetsRule: boolean | null = null;
  if (yearsMet === false || matched + unknown < 2) meetsRule = false;
  else if (yearsMet === true && matched >= 2) meetsRule = true;
  return { matched, unknown, buyerMatched: m.buyer === 'yes', yearsMet, meetsRule };
}

// ---------- the skills-call scorecard ----------

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

/** Keep whole scores from 1 to 5 for known criteria; drop everything else. */
export function cleanSkillScores(keys: readonly string[], raw: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of keys) {
    const n = Number(raw[key]);
    if (raw[key] !== '' && raw[key] != null && Number.isInteger(n) && n >= SCORE_MIN && n <= SCORE_MAX) out[key] = n;
  }
  return out;
}

export type SkillsResult = {
  total: number;
  scored: number;
  of: number;
  max: number;
  /** Null until a pass mark is set: the playbook gives none, so the app gives no verdict without one. */
  verdict: 'pass' | 'fail' | 'incomplete' | null;
};

/**
 * The total, and a verdict only when the team has set a pass mark. With a pass mark: a recorded
 * fail criterion fails the call; otherwise every criterion must be scored before the total is judged.
 */
export function skillsResult(keys: readonly string[], scores: Record<string, number>, fails: readonly string[], passMark: number | null): SkillsResult {
  const given = keys.filter((key) => key in scores);
  const total = given.reduce((sum, key) => sum + scores[key], 0);
  let verdict: SkillsResult['verdict'] = null;
  if (passMark !== null) {
    if (fails.length > 0) verdict = 'fail';
    else if (given.length < keys.length) verdict = 'incomplete';
    else verdict = total >= passMark ? 'pass' : 'fail';
  }
  return { total, scored: given.length, of: keys.length, max: keys.length * SCORE_MAX, verdict };
}

// ---------- the funnel ----------

/** Share of those who reached `from` who went on to reach `to`; null when nobody reached `from`. */
export function conversion(reachedFrom: number, reachedTo: number): number | null {
  return reachedFrom > 0 ? reachedTo / reachedFrom : null;
}

// ---------- the public form ----------

export const APPLY_LIMITS = { perEmailHours: 24, perEmail: 1, perIpMinutes: 60, perIp: 5 } as const;
export const SURVEY_LIMITS = { perIpMinutes: 60, perIp: 20 } as const;

/** Is another attempt allowed, given how many were made in each window? */
export function withinApplyLimits(counts: { fromEmail: number; fromIp: number }): boolean {
  return counts.fromEmail < APPLY_LIMITS.perEmail && counts.fromIp < APPLY_LIMITS.perIp;
}

export const isHttpUrl = (value: string): boolean => /^https?:\/\/[^\s<>"']{4,}$/i.test(value) && value.length <= 2000;
