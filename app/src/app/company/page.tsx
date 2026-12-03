import { MetricTiles } from '@/components/MetricTiles';
import { PageHeader } from '@/components/PageHeader';
import { PeriodSwitch } from '@/components/PeriodSwitch';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { loadTeamBoard } from '@/lib/dashboard';
import { query } from '@/lib/db';
import type { MetricKey } from '@/lib/funnel';
import { formatMetric, METRICS, metricValue } from '@/lib/funnel';
import { CLOSED, isOpen, PIPELINE, STAGE_LABELS, STAGES } from '@/lib/hiring';
import { stageCounts } from '@/lib/hiring-data';
import { isPeriod, lastMonths, PERIOD_LABELS, periodRange } from '@/lib/periods';
import { getTimezone } from '@/lib/settings';
import { getTargets, listReps, loadRamp } from '@/lib/team-data';
import { bucketedCounts, TEAM } from '@/lib/team-metrics';
import { CompanyTabs } from './CompanyTabs';

export const metadata = { title: 'Company' };

const MONTH_ROWS: readonly MetricKey[] = ['dials', 'connect_rate', 'conversation_rate', 'set_rate', 'sets', 'show_rate', 'offer_rate', 'close_rate', 'closes', 'sets_per_close', 'referral_share'];

export default async function CompanyPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireRole('exec');
  const params = await searchParams;
  const periodKey = isPeriod(params.period) ? params.period : 'this_month';
  const now = new Date();
  const [zone, reps, targets] = await Promise.all([getTimezone(), listReps(user), getTargets()]);
  const ids = reps.map((rep) => rep.id);
  const months = lastMonths(now, zone, 6);
  const [board, monthCube, ramps, starters, invites, applicants, training] = await Promise.all([
    loadTeamBoard(ids, null, periodRange(periodKey, now, zone), targets),
    bucketedCounts(ids, months),
    loadRamp(reps, zone, now),
    query<{ month: string; n: number }>(
      `select to_char(created_at at time zone $1, 'YYYY-MM') as month, count(*)::int as n from users
        where roles && array['setter', 'closer']::text[] and created_at >= $2 group by 1`,
      [zone, months[0].start],
    ),
    query<{ n: number }>(`select count(*)::int as n from invites where accepted_at is null and expires_at > now()`),
    stageCounts(),
    query<{ cohorts: number; members: number }>(
      `select count(distinct cohort_id)::int as cohorts, count(*)::int as members from cohort_members where status in ('active', 'extended')`,
    ),
  ]);
  const startersBy = new Map(starters.rows.map((row) => [row.month, row.n]));
  const total = STAGES.reduce((sum, stage) => sum + (applicants.get(stage) ?? 0), 0);
  const open = STAGES.filter(isOpen).reduce((sum, stage) => sum + (applicants.get(stage) ?? 0), 0);
  const all = reps.flatMap((rep) => ramps.get(rep.id) ?? []);
  const monthLabel = (key: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-15T00:00:00Z`));

  return (
    <>
      <PageHeader title="Company" description={`Every team together. Tiles for ${PERIOD_LABELS[periodKey].toLowerCase()}; the funnel by month below (${zone}). Test leads are left out of every figure.`} />
      <CompanyTabs current="dashboard" />
      <PeriodSwitch base="/company" current={periodKey} />
      <MetricTiles tiles={board.tiles} label="Company figures" />

      <h2 className="section-title">Funnel totals by month, last 6 months</h2>
      <Table caption="Each appointment and each sale is counted once. The last column is the month in progress." head={['', ...months.map((month) => monthLabel(month.key))]}>
        {MONTH_ROWS.map((key) => (
          <tr key={key} data-month-metric={key}>
            <td title={METRICS[key].formula}>{METRICS[key].label}</td>
            {months.map((month, i) => (
              <td key={month.key} className="num">{formatMetric(key, metricValue(key, monthCube.get(TEAM, i)))}</td>
            ))}
          </tr>
        ))}
        <tr data-month-metric="revenue">
          <td>Revenue recorded on sales</td>
          {months.map((month, i) => (
            <td key={month.key} className="num">{Math.round(monthCube.get(TEAM, i).revenue).toLocaleString('en-GB')}</td>
          ))}
        </tr>
        <tr data-month-metric="starters">
          <td>Setters and closers who joined</td>
          {months.map((month) => (
            <td key={month.key} className="num">{startersBy.get(month.key) ?? 0}</td>
          ))}
        </tr>
      </Table>

      <h2 className="section-title">People and ramp</h2>
      <dl className="tiles" aria-label="People and ramp">
        <div className="tile"><dt>Active setters</dt><dd className="tile-value">{reps.filter((rep) => rep.roles.includes('setter')).length}</dd></div>
        <div className="tile"><dt>Active closers</dt><dd className="tile-value">{reps.filter((rep) => rep.roles.includes('closer')).length}</dd></div>
        <div className="tile"><dt>Open invites</dt><dd className="tile-value">{invites.rows[0]?.n ?? 0}</dd></div>
        <div className="tile" data-ramp-count="in-ramp"><dt>Tracks still in ramp</dt><dd className="tile-value">{all.filter((ramp) => ramp.current !== null).length}</dd><dd className="tile-line"><a href="/team/ramp">Open the ramp list</a></dd></div>
        <div className="tile"><dt>Through every gate</dt><dd className="tile-value">{all.filter((ramp) => ramp.current === null).length}</dd></div>
        <div className="tile"><dt>Behind the current gate</dt><dd className="tile-value">{all.filter((ramp) => ramp.behind).length}</dd></div>
      </dl>

      <h2 className="section-title">Hiring: applicants by the stage they are at now</h2>
      <dl className="tiles" aria-label="Applicants by stage">
        {PIPELINE.filter((stage) => stage !== 'hired').map((stage) => (
          <div className="tile" key={stage} data-applicants={stage}><dt>{STAGE_LABELS[stage]}</dt><dd className="tile-value">{applicants.get(stage) ?? 0}</dd></div>
        ))}
        <div className="tile" data-applicants="hired"><dt>Hired</dt><dd className="tile-value">{applicants.get('hired') ?? 0}</dd><dd className="tile-line"><a href="/hiring/funnel">Open the hiring funnel</a></dd></div>
        <div className="tile" data-applicants="closed"><dt>Rejected or withdrawn</dt><dd className="tile-value">{CLOSED.reduce((sum, stage) => sum + (applicants.get(stage) ?? 0), 0)}</dd></div>
      </dl>
      <p className="muted" data-testid="applicant-total">
        {total} {total === 1 ? 'applicant' : 'applicants'} on record. Each is counted once, at the stage they are at now, so the tiles add up to that total: {open} still in the
        pipeline, {applicants.get('hired') ?? 0} hired and the rest closed.
      </p>

      <h2 className="section-title">Training</h2>
      <dl className="tiles" aria-label="Training">
        <div className="tile" data-cohorts="running"><dt>Cohorts in bootcamp</dt><dd className="tile-value">{training.rows[0]?.cohorts ?? 0}</dd><dd className="tile-line"><a href="/training">Open training</a></dd></div>
        <div className="tile" data-cohorts="members"><dt>People in bootcamp</dt><dd className="tile-value">{training.rows[0]?.members ?? 0}</dd></div>
      </dl>
      <p className="muted">A cohort counts as in bootcamp while it has a member whose status is in bootcamp or extended.</p>
    </>
  );
}
