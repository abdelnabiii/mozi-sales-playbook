// Call review scorecard: the three scores and the weakest stage. Pure.
// The criteria themselves are read from chapter 10 by scorecardCriteria() in content-tables.ts.

export const SCORES = ['met', 'partly', 'not_met'] as const;
export type Score = (typeof SCORES)[number];
export const SCORE_LABELS: Record<Score, string> = { met: 'Met', partly: 'Partly met', not_met: 'Not met' };
const POINTS: Record<Score, number> = { met: 2, partly: 1, not_met: 0 };
export const isScore = (value: unknown): value is Score => typeof value === 'string' && (SCORES as readonly string[]).includes(value);

export type StageScore = { stage: string; scored: number; of: number; average: number | null };

/** Each stage's average (met 2, partly met 1, not met 0) over the criteria that were scored. */
export function stageScores(criteria: readonly { key: string; stage: string }[], scores: Record<string, unknown>): StageScore[] {
  const stages: StageScore[] = [];
  for (const criterion of criteria) {
    let entry = stages.find((s) => s.stage === criterion.stage);
    if (!entry) {
      entry = { stage: criterion.stage, scored: 0, of: 0, average: null };
      stages.push(entry);
    }
    entry.of += 1;
    const score = scores[criterion.key];
    if (isScore(score)) {
      entry.average = ((entry.average ?? 0) * entry.scored + POINTS[score]) / (entry.scored + 1);
      entry.scored += 1;
    }
  }
  return stages;
}

/**
 * The stage with the lowest average. A tie goes to the earlier stage of the script, because a
 * failure early in the call is what the later stages rest on. Null when nothing was scored.
 */
export function weakestStage(criteria: readonly { key: string; stage: string }[], scores: Record<string, unknown>): string | null {
  let weakest: StageScore | null = null;
  for (const stage of stageScores(criteria, scores)) {
    if (stage.average === null) continue;
    if (!weakest || stage.average < (weakest.average as number)) weakest = stage;
  }
  return weakest?.stage ?? null;
}

/** Keep only known criteria with a valid score. */
export function cleanScores(criteria: readonly { key: string }[], raw: Record<string, unknown>): Record<string, Score> {
  const out: Record<string, Score> = {};
  for (const { key } of criteria) {
    const value = raw[key];
    if (isScore(value)) out[key] = value;
  }
  return out;
}
