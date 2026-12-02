// The targets a team can set (migration 005, table `targets`). Pure.
// The first group follows the rows of the funnel targets worksheet in chapter 01, in order;
// the second holds the dashboard figures chapter 11 marks [TARGET] that the worksheet does not list.
// No target has a default: the playbook leaves every one for the team to set.

export type TargetDef = {
  metric: string;
  scope: 'team' | 'setter' | 'closer';
  period: 'any' | 'day' | 'week' | 'month';
  /** What the number is, shown beside the input. */
  unit: string;
  /** Index of the worksheet row this target belongs to, when it is on the worksheet. */
  worksheetRow?: number;
  /** For targets outside the worksheet: the app's own label. */
  label?: string;
  /** True when a figure above the target is the alert (chapter 11's "Above [TARGET]"). */
  alertAbove?: boolean;
};

export const TARGET_DEFS: readonly TargetDef[] = [
  { metric: 'connect_rate', scope: 'team', period: 'any', unit: '%', worksheetRow: 0 },
  { metric: 'conversation_rate', scope: 'team', period: 'any', unit: '%', worksheetRow: 1 },
  { metric: 'set_rate', scope: 'team', period: 'any', unit: '%', worksheetRow: 2 },
  { metric: 'booking_window_days', scope: 'team', period: 'any', unit: 'days at most', worksheetRow: 3, alertAbove: true },
  { metric: 'show_rate', scope: 'team', period: 'any', unit: '%', worksheetRow: 4 },
  { metric: 'close_rate', scope: 'team', period: 'any', unit: '%', worksheetRow: 5 },
  { metric: 'sets_per_close', scope: 'team', period: 'any', unit: 'sets for one sale, at most', worksheetRow: 6, alertAbove: true },
  { metric: 'sets', scope: 'setter', period: 'month', unit: 'sets a month, each setter', worksheetRow: 7 },
  { metric: 'set_closes', scope: 'setter', period: 'month', unit: 'resulting sales a month, each setter', worksheetRow: 7 },
  { metric: 'scheduled', scope: 'closer', period: 'day', unit: 'scheduled calls a day at most, each closer', worksheetRow: 8, alertAbove: true },
  { metric: 'referral_share', scope: 'team', period: 'any', unit: '%', worksheetRow: 9 },
  { metric: 'sets', scope: 'team', period: 'day', unit: 'sets a day', label: 'Team sets, per day' },
  { metric: 'sets', scope: 'team', period: 'week', unit: 'sets a week', label: 'Team sets, per week' },
  { metric: 'sets', scope: 'team', period: 'month', unit: 'sets a month', label: 'Team sets, per month' },
  { metric: 'sets', scope: 'setter', period: 'week', unit: 'sets a week, each setter', label: 'Sets, each setter, per week' },
  { metric: 'dials', scope: 'setter', period: 'day', unit: 'dials a day, each setter', label: 'Dials made, each setter, per day' },
  { metric: 'dials', scope: 'setter', period: 'week', unit: 'dials a week, each setter', label: 'Dials made, each setter, per week' },
  { metric: 'held_rate', scope: 'team', period: 'any', unit: '%', label: 'Calls held against scheduled' },
  { metric: 'offer_rate', scope: 'team', period: 'any', unit: '%', label: 'Offer rate' },
  { metric: 'referrals_per_close', scope: 'team', period: 'any', unit: 'asks for each sale', label: 'Referrals asked per close' },
  { metric: 'speed_to_lead_minutes', scope: 'team', period: 'any', unit: 'minutes at most', label: 'Speed to lead (median, opt-in to first call)', alertAbove: true },
];

/** '' is "no target"; otherwise a number of zero or more with up to two decimals. Returns undefined when malformed. */
export function parseTargetInput(text: string): number | null | undefined {
  const value = text.trim();
  if (value === '') return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return undefined;
  return Number(value);
}
