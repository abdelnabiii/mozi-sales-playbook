// Funnel counts and the metrics built from them (playbook chapter 11, "Metric definitions").
// Pure: no database. team-metrics.ts fills FunnelCounts; pages and diagnosis.ts read metrics from them.

export type FunnelCounts = {
  /** Call attempts, calls answered, and answered calls long enough to be a conversation. */
  dials: number;
  connects: number;
  conversations: number;
  /** First appointments booked by the person (as setter, or as closer from their own outbound). */
  sets: number;
  /** As closer: calls on the calendar (cancelled ones left out), calls held, held calls with an offer. */
  scheduled: number;
  held: number;
  offers: number;
  /** Appointments that fell due: attended, and not attended. The person is the setter or the closer. */
  shows: number;
  no_shows: number;
  /** Sales where the person is the closer or the setter. */
  closes: number;
  /** Sales the closer set for themselves. */
  self_closes: number;
  /** Sales from an appointment a setter booked, counted for that setter. */
  set_closes: number;
  /** Sales to a lead whose source is a referral. */
  referral_closes: number;
  referrals_asked: number;
  referrals_received: number;
  revenue: number;
};

export const COUNT_KEYS = [
  'dials', 'connects', 'conversations', 'sets', 'scheduled', 'held', 'offers', 'shows', 'no_shows',
  'closes', 'self_closes', 'set_closes', 'referral_closes', 'referrals_asked', 'referrals_received', 'revenue',
] as const satisfies readonly (keyof FunnelCounts)[];

export function zeroCounts(): FunnelCounts {
  return Object.fromEntries(COUNT_KEYS.map((key) => [key, 0])) as FunnelCounts;
}

export function addCounts(a: FunnelCounts, b: FunnelCounts): FunnelCounts {
  const out = zeroCounts();
  for (const key of COUNT_KEYS) out[key] = a[key] + b[key];
  return out;
}

export function sumCounts(list: readonly FunnelCounts[]): FunnelCounts {
  return list.reduce(addCounts, zeroCounts());
}

export const METRIC_KEYS = [
  'dials', 'connect_rate', 'conversation_rate', 'set_rate', 'sets', 'show_rate', 'closes', 'sets_per_close',
  'held_rate', 'offer_rate', 'close_rate', 'self_closes', 'referral_share', 'referrals_per_close',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export type MetricKind = 'count' | 'rate' | 'ratio';
export type MetricDef = {
  label: string;
  kind: MetricKind;
  /** True where a higher figure is worse (sets per close). */
  lowerIsBetter?: boolean;
  /** The formula as chapter 11 states it, shown as a tooltip. */
  formula: string;
  value: (c: FunnelCounts) => number | null;
};

const ratio = (top: number, bottom: number) => (bottom > 0 ? top / bottom : null);

/**
 * The names follow chapter 11. One reading is the app's own: show rate counts appointments that
 * fell due in the period (attended over attended plus not attended), so cancelled bookings are left
 * out and a week's rate is not skewed by sets booked for the following week.
 */
export const METRICS: Record<MetricKey, MetricDef> = {
  dials: { label: 'Dials made', kind: 'count', formula: 'Call attempts', value: (c) => c.dials },
  connect_rate: { label: 'Connect rate', kind: 'rate', formula: 'Connects / dials', value: (c) => ratio(c.connects, c.dials) },
  conversation_rate: { label: 'Connect to conversation', kind: 'rate', formula: 'Conversations / connects', value: (c) => ratio(c.conversations, c.connects) },
  set_rate: { label: 'Conversation to appointment', kind: 'rate', formula: 'Sets / conversations', value: (c) => ratio(c.sets, c.conversations) },
  sets: { label: 'Sets', kind: 'count', formula: 'First appointments booked', value: (c) => c.sets },
  show_rate: { label: 'Show rate', kind: 'rate', formula: 'Shows / (shows + no-shows) for appointments due in the period', value: (c) => ratio(c.shows, c.shows + c.no_shows) },
  closes: { label: 'Closes', kind: 'count', formula: 'Sales', value: (c) => c.closes },
  sets_per_close: { label: 'Sets per close', kind: 'ratio', lowerIsBetter: true, formula: 'Sets / closes', value: (c) => ratio(c.sets, c.closes) },
  held_rate: { label: 'Calls held against scheduled', kind: 'rate', formula: 'Calls held / calls scheduled', value: (c) => ratio(c.held, c.scheduled) },
  offer_rate: { label: 'Offer rate', kind: 'rate', formula: 'Offers made / calls held', value: (c) => ratio(c.offers, c.held) },
  close_rate: { label: 'Close rate', kind: 'rate', formula: 'Closes / shows', value: (c) => ratio(c.closes, c.shows) },
  self_closes: { label: 'Self-generated closes', kind: 'count', formula: 'Sales the closer set for themselves', value: (c) => c.self_closes },
  referral_share: { label: 'Referral share of sales', kind: 'rate', formula: 'Referral closes / closes', value: (c) => ratio(c.referral_closes, c.closes) },
  referrals_per_close: { label: 'Referrals asked per close', kind: 'ratio', formula: 'Referrals asked / closes', value: (c) => ratio(c.referrals_asked, c.closes) },
};

/** The five setter metrics in funnel order (chapter 11, "Setter diagnosis"). */
export const SETTER_FUNNEL: readonly MetricKey[] = ['dials', 'connect_rate', 'conversation_rate', 'set_rate', 'show_rate'];
/** The closer's metrics in the order a call runs. */
export const CLOSER_FUNNEL: readonly MetricKey[] = ['held_rate', 'offer_rate', 'close_rate'];
/** The columns of the rep table on the team dashboard. */
export const REP_TABLE_METRICS: readonly MetricKey[] = [
  'dials', 'connect_rate', 'conversation_rate', 'set_rate', 'sets', 'show_rate', 'offer_rate', 'close_rate', 'closes', 'sets_per_close',
];

export function metricValue(key: MetricKey, counts: FunnelCounts): number | null {
  return METRICS[key].value(counts);
}

/** "42", "63%", "4.5" or a dash when there is nothing to divide by. */
export function formatMetric(key: MetricKey, value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const kind = METRICS[key].kind;
  if (kind === 'rate') return `${Math.round(value * 100)}%`;
  if (kind === 'ratio') return String(Math.round(value * 10) / 10);
  return String(Math.round(value));
}

/** A stored target as the metric's own unit: rates are stored as a percentage (70) and compared as 0.7. */
export function targetValue(key: MetricKey, stored: number | null | undefined): number | null {
  if (stored === null || stored === undefined || !Number.isFinite(stored)) return null;
  return METRICS[key].kind === 'rate' ? stored / 100 : stored;
}

export type Standing = 'ok' | 'alert';

/** Is the value on the wrong side of the reference? Null when either is missing. */
export function standing(key: MetricKey, value: number | null, reference: number | null): Standing | null {
  if (value === null || reference === null) return null;
  const wrong = METRICS[key].lowerIsBetter ? value > reference : value < reference;
  return wrong ? 'alert' : 'ok';
}

/**
 * The team average for a metric. A rate or ratio is pooled (the team's counts added, then divided);
 * a count is the mean per rep. Null when there are no reps or nothing to divide by.
 */
export function teamAverage(key: MetricKey, reps: readonly FunnelCounts[]): number | null {
  if (reps.length === 0) return null;
  const pooled = metricValue(key, sumCounts(reps));
  if (pooled === null) return null;
  return METRICS[key].kind === 'count' ? pooled / reps.length : pooled;
}

/** Inbound and outbound are never blended (chapter 11). This split of lead sources is the app's own reading. */
export const INBOUND_SOURCES: readonly string[] = ['opt_in', 'walk_in'];
export const OUTBOUND_SOURCES: readonly string[] = ['cold_list', 'import', 'referral'];
export type Segment = 'all' | 'inbound' | 'outbound';
export const SEGMENT_LABELS: Record<Segment, string> = { all: 'All', inbound: 'Inbound', outbound: 'Outbound' };
export const segmentOf = (source: string): 'inbound' | 'outbound' => (INBOUND_SOURCES.includes(source) ? 'inbound' : 'outbound');

/** Compare an end-of-day report with the counted figure: the difference, or null when they agree. */
export function reportDifference(reported: number, counted: number): number | null {
  return reported === counted ? null : reported - counted;
}
