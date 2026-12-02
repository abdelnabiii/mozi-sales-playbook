// Bootcamp, the script graduation test, coaching plans and the promotion checklist (playbook
// chapter 09). Pure.
import { addDaysToKey } from './time.ts';

export const BOOTCAMP_LAST_DAY = 14;
export const SURVEY_DAY = 8;

/**
 * The bootcamp day for a calendar day. The cohort's start date is day 1; day 0 is the weekend
 * before it (the day or two before the start); anything earlier, or after day 14, is null.
 */
export function bootcampDay(startKey: string, todayKey: string): number | null {
  for (let day = 1; day <= BOOTCAMP_LAST_DAY; day += 1) if (addDaysToKey(startKey, day - 1) === todayKey) return day;
  if (addDaysToKey(startKey, -1) === todayKey || addDaysToKey(startKey, -2) === todayKey) return 0;
  return null;
}

/** The test is passed only if every line is marked pass. */
export function graduationPassed(lineKeys: readonly string[], lines: Record<string, unknown>): boolean {
  return lineKeys.length > 0 && lineKeys.every((key) => lines[key] === 'pass');
}

export const SURVEY_BUCKETS = ['pattern', 'single', 'praise'] as const;
export type SurveyBucket = (typeof SURVEY_BUCKETS)[number];
export const isSurveyBucket = (value: unknown): value is SurveyBucket => typeof value === 'string' && (SURVEY_BUCKETS as readonly string[]).includes(value);

export const COACHING_OUTCOMES = ['met', 'extended', 'not_met'] as const;
export type CoachingOutcome = (typeof COACHING_OUTCOMES)[number];
export const TARGET_CELLS = ['w1_target', 'w1_actual', 'w2_target', 'w2_actual'] as const;

// ---------- promotion ----------

export type PromotionResults = {
  criteria: Record<string, { m1: string; m2: string; m3: string; met: boolean }>;
  values: { name: string; example: string; met: boolean }[];
};

/** Eligible only if every box is ticked: each criterion's "met all 3" and each of the three values. */
export function promotionEligible(criterionKeys: readonly string[], results: PromotionResults, valueCount = 3): boolean {
  if (criterionKeys.length === 0) return false;
  if (!criterionKeys.every((key) => results.criteria[key]?.met === true)) return false;
  return results.values.length >= valueCount && results.values.slice(0, valueCount).every((value) => value.met === true);
}

/** '2026-Q4' for a day key. */
export function quarterOf(dayKey: string): string {
  const [year, month] = dayKey.split('-').map(Number);
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
}

/** The three months of a quarter as 'YYYY-MM', or null when the text is not a quarter. */
export function quarterMonths(quarter: string): string[] | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!match) return null;
  const first = (Number(match[2]) - 1) * 3 + 1;
  return [0, 1, 2].map((i) => `${match[1]}-${String(first + i).padStart(2, '0')}`);
}

/** The current quarter and the `n - 1` before it, newest first. */
export function recentQuarters(todayKey: string, n: number): string[] {
  let [year, q] = quarterOf(todayKey).split('-Q').map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push(`${year}-Q${q}`);
    q -= 1;
    if (q === 0) {
      q = 4;
      year -= 1;
    }
  }
  return out;
}

/** Is a typed figure at or above a threshold? Null when either is missing or not a number. '72%' reads as 72. */
export function meetsThreshold(value: string, threshold: number | null): boolean | null {
  const n = Number(value.replace(/[%,\s]/g, ''));
  if (threshold === null || value.trim() === '' || !Number.isFinite(n)) return null;
  return n >= threshold;
}

/** The day numbers a cohort's grid records: 0 to 14 for the setter bootcamp; 1 to 7 for the closer bootcamp (the source gives it 7 days). */
export function cohortDays(track: 'setter' | 'closer'): number[] {
  return track === 'setter' ? Array.from({ length: BOOTCAMP_LAST_DAY + 1 }, (_, i) => i) : [1, 2, 3, 4, 5, 6, 7];
}

export const MEMBER_STATUS_LABELS: Record<string, string> = { active: 'In bootcamp', graduated: 'Ready for the ramp', extended: 'Extended', left: 'Left' };
