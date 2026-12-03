// The team dashboard tiles (chapter 11, "Team view"), used by /team and /company. Server-only.
import type { FunnelCounts, MetricKey, Standing } from './funnel.ts';
import { formatMetric, METRICS, metricValue, standing } from './funnel.ts';
import { tierLabel } from './leads.ts';
import type { PeriodRange } from './periods.ts';
import type { Targets } from './team-data.ts';
import { targetFor, targetKey } from './team-data.ts';
import type { CountsCube } from './team-metrics.ts';
import { bookingWindow, bucketedCounts, formatDays, formatMinutes, speedToLead, TEAM } from './team-metrics.ts';

export type Tile = {
  key: string;
  label: string;
  formula: string;
  value: string;
  /** Inbound and outbound, never blended. Null where the tile has no such split. */
  split: string | null;
  previousLabel: string;
  previous: string;
  target: string | null;
  standing: Standing | null;
  alertText: string;
};

const TILE_METRICS: readonly MetricKey[] = ['sets', 'show_rate', 'close_rate', 'sets_per_close', 'referral_share'];

export type TeamBoard = { tiles: Tile[]; cube: CountsCube; team: FunnelCounts };

/**
 * The seven tiles for a set of people and a period: sets, booking window, show rate, close rate,
 * sets per close, speed to lead and referral share of sales. Bucket 0 of the returned cube is the period and
 * bucket 1 the period before it, so the caller can build the rep table from the same query.
 */
export async function loadTeamBoard(userIds: readonly number[], speedScope: readonly number[] | null, period: PeriodRange, targets: Targets): Promise<TeamBoard> {
  const [cube, speedNow, speedBefore, windowNow, windowBefore] = await Promise.all([
    bucketedCounts(userIds, [period, period.previous]),
    speedToLead(speedScope, period),
    speedToLead(speedScope, period.previous),
    bookingWindow(speedScope, period),
    bookingWindow(speedScope, period.previous),
  ]);
  const team = cube.get(TEAM, 0);
  const before = cube.get(TEAM, 1);
  const tiles: Tile[] = TILE_METRICS.map((key) => {
    const value = metricValue(key, team);
    const target = targetFor(targets, key, 'team', period.targetPeriod);
    const result = standing(key, value, target);
    const lower = METRICS[key].lowerIsBetter;
    return {
      key,
      label: METRICS[key].label,
      formula: METRICS[key].formula,
      value: formatMetric(key, value),
      split: `Inbound ${formatMetric(key, metricValue(key, cube.get(TEAM, 0, 'inbound')))} · Outbound ${formatMetric(key, metricValue(key, cube.get(TEAM, 0, 'outbound')))}`,
      previousLabel: `Against ${period.previousLabel}`,
      previous: formatMetric(key, metricValue(key, before)),
      target: target === null ? null : formatMetric(key, target),
      standing: result,
      alertText: lower ? 'above target' : METRICS[key].kind === 'count' && period.running ? 'below target so far' : 'below target',
    };
  });
  const speedTarget = targets.get(targetKey('speed_to_lead_minutes', 'team', 'any')) ?? null;
  const median = speedNow.overall.medianMinutes;
  const speedTile: Tile = {
    key: 'speed_to_lead',
    label: 'Speed to lead',
    formula: 'Median time from opt-in to the first call, for leads that opted in during the period and have been called',
    value: formatMinutes(median),
    split:
      speedNow.tiers.length === 0
        ? 'No opted-in lead has been called in this period.'
        : speedNow.tiers.map((tier) => `${tierLabel(tier.tier)} ${formatMinutes(tier.medianMinutes)}`).join(' · '),
    previousLabel: `Against ${period.previousLabel}`,
    previous: formatMinutes(speedBefore.overall.medianMinutes),
    target: speedTarget === null ? null : formatMinutes(speedTarget),
    standing: median === null || speedTarget === null ? null : median > speedTarget ? 'alert' : 'ok',
    alertText: 'above target',
  };
  tiles.splice(4, 0, speedTile);
  // The booking window: the stored target is "days at most", so a figure above it is the alert.
  const windowTarget = targets.get(targetKey('booking_window_days', 'team', 'any')) ?? null;
  const average = windowNow.all.averageDays;
  const windowTile: Tile = {
    key: 'booking_window',
    label: 'Booking window',
    formula: 'Average days between booking and the scheduled time, for first appointments booked in the period',
    value: formatDays(average),
    split:
      windowNow.all.appointments === 0
        ? 'No first appointment was booked in this period.'
        : `Inbound ${formatDays(windowNow.inbound.averageDays)} · Outbound ${formatDays(windowNow.outbound.averageDays)}`,
    previousLabel: `Against ${period.previousLabel}`,
    previous: formatDays(windowBefore.all.averageDays),
    target: windowTarget === null ? null : formatDays(windowTarget),
    standing: average === null || windowTarget === null ? null : average > windowTarget ? 'alert' : 'ok',
    alertText: 'above target',
  };
  tiles.splice(1, 0, windowTile);
  return { tiles, cube, team };
}
