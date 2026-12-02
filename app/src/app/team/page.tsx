import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';
import { MetricTiles } from '@/components/MetricTiles';
import { PageHeader } from '@/components/PageHeader';
import { PeriodSwitch } from '@/components/PeriodSwitch';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireRole } from '@/lib/auth';
import { loadTeamBoard } from '@/lib/dashboard';
import { query } from '@/lib/db';
import type { MetricKey, Segment } from '@/lib/funnel';
import { formatMetric, METRICS, metricValue, REP_TABLE_METRICS, standing } from '@/lib/funnel';
import { isPeriod, PERIOD_LABELS, periodRange } from '@/lib/periods';
import { roleLabels } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { getTargets, listReps, scopeIds, targetFor } from '@/lib/team-data';
import { formatDate } from '@/lib/time';

export const metadata = { title: 'Team' };

const isMetric = (value: string): value is MetricKey => value in METRICS;

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireRole('manager', 'exec');
  const params = await searchParams;
  const periodKey = isPeriod(params.period) ? params.period : 'this_week';
  const now = new Date();
  const [zone, reps, targets] = await Promise.all([getTimezone(), listReps(user), getTargets()]);
  const period = periodRange(periodKey, now, zone);
  const ids = reps.map((rep) => rep.id);
  const [board, focus] = await Promise.all([
    loadTeamBoard(ids, scopeIds(user, reps), period, targets),
    query<{ rep_id: number; focus_metric: string }>(
      `select distinct on (rep_id) rep_id, focus_metric from one_to_ones
        where rep_id = any($1) and focus_metric is not null order by rep_id, meeting_date desc, id desc`,
      [ids],
    ),
  ]);
  const focusOf = new Map(focus.rows.map((row) => [row.rep_id, row.focus_metric]));
  const lastDay = new Date(period.end.getTime() - 1);

  return (
    <>
      <PageHeader
        title="Team"
        description={`${PERIOD_LABELS[periodKey]}: ${formatDate(period.start, zone)} to ${formatDate(lastDay, zone)} (${zone}). Inbound and outbound are shown apart and never blended.`}
      />
      <TeamTabs current="dashboard" />
      <PeriodSwitch base="/team" current={periodKey} />
      <MetricTiles tiles={board.tiles} label="Team figures" />
      <p className="muted counter-note">
        Inbound means opt-in and walk-in leads; outbound means cold list, import and referral leads. That split is this app&apos;s reading of the lead
        source. Show rate counts appointments that fell due in the period; cancelled bookings are left out.
      </p>

      <h2 className="section-title">Reps</h2>
      {reps.length === 0 ? (
        <EmptyState title="No reps to show">No active setter or closer reports to you yet.</EmptyState>
      ) : (
        <Table head={['Rep', '', ...REP_TABLE_METRICS.map((key) => <span key={key} title={METRICS[key].formula}>{METRICS[key].label}</span>)]}>
          {reps.flatMap((rep) => {
            const scope = rep.roles.includes('setter') ? 'setter' : 'closer';
            const focusKey = focusOf.get(rep.id);
            return (['all', 'inbound', 'outbound'] as Segment[]).map((segment) => {
              const counts = board.cube.get(rep.id, 0, segment);
              return (
                <tr key={`${rep.id}-${segment}`} data-rep-id={rep.id} data-segment={segment} className={segment === 'all' ? undefined : 'muted'}>
                  <td>
                    {segment === 'all' ? (
                      <>
                        <Link href={`/team/${rep.id}?period=${periodKey}`}>{rep.name}</Link>
                        <div className="muted">
                          {roleLabels(rep.roles)}
                          {focusKey && isMetric(focusKey) ? ` · focus: ${METRICS[focusKey].label}` : ''}
                        </div>
                      </>
                    ) : null}
                  </td>
                  <td>{segment === 'all' ? 'All' : segment === 'inbound' ? 'Inbound' : 'Outbound'}</td>
                  {REP_TABLE_METRICS.map((key) => {
                    const value = metricValue(key, counts);
                    const mark = segment === 'all' ? standing(key, value, targetFor(targets, key, scope, period.targetPeriod)) : null;
                    return (
                      <td key={key} className={mark === 'alert' ? 'num cell-alert' : mark === 'ok' ? 'num cell-ok' : 'num'} data-metric={key} data-standing={mark ?? 'none'}>
                        {formatMetric(key, value)}
                      </td>
                    );
                  })}
                </tr>
              );
            });
          })}
        </Table>
      )}
      <p className="muted">
        A cell is marked against the team&apos;s own target where one is set (top management sets targets under Company). Red is on the wrong side of
        the target; green is on the right side. No target, no mark.
      </p>
    </>
  );
}
