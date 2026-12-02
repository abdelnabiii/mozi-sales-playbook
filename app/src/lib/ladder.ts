// The career ladder as the team reads it. Pure.

/** The most steps the editor takes. The source prefers many small steps and names twelve milestones. */
export const MAX_STEPS = 12;

export type LadderStep = {
  id: number;
  position: number;
  title: string;
  track: 'setter' | 'closer';
  how_reached: string | null;
  threshold: number | null;
  perk: string | null;
  pay_change_note: string | null;
};

/** The columns anyone signed in may read: the pay change note is top management's alone and is never selected for this view. */
export const LADDER_PUBLIC_COLUMNS = 'id, position, title, track, how_reached, threshold, perk';
export type PublicLadderStep = Omit<LadderStep, 'pay_change_note'>;

export type Standing = { reached: boolean | null; remaining: number | null };

/** Where a lifetime count stands against a step's threshold. Null when the step has no threshold. */
export function standingAgainst(threshold: number | null, lifetime: number): Standing {
  if (threshold === null) return { reached: null, remaining: null };
  return { reached: lifetime >= threshold, remaining: Math.max(0, threshold - lifetime) };
}
