import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { groupCallBenchmark } from '@/lib/content-tables';
import { query } from '@/lib/db';
import type { Stage } from '@/lib/hiring';
import { conversion, PIPELINE, STAGE_LABELS, STAGES } from '@/lib/hiring';
import { chapter07, stageCounts } from '@/lib/hiring-data';
import { lastMonths } from '@/lib/periods';
import { isExec } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { HiringTabs } from '../HiringTabs';

export const metadata = { title: 'Hiring funnel' };

type MonthRow = { month: string; applied: number; group_call: number; skills_call: number; culture_call: number; offer: number; hired: number; rejected: number; withdrawn: number };

const share = (value: number | null) => (value === null ? '–' : `${Math.round(value * 100)}%`);

export default async function HiringFunnelPage() {
  const user = await requireRole('manager', 'exec');
  const zone = await getTimezone();
  const months = lastMonths(new Date(), zone, 6);
  const [now, byMonth] = await Promise.all([
    stageCounts(),
    // An applicant counts as having reached a stage when that stage's date is recorded, grouped by the month they applied.
    query<MonthRow>(
      `select to_char(applied_at at time zone $1, 'YYYY-MM') as month, count(*)::int as applied,
              count(group_call_at)::int as group_call, count(skills_call_at)::int as skills_call, count(culture_call_at)::int as culture_call,
              count(offer_at)::int as offer, count(hired_at)::int as hired,
              count(*) filter (where stage = 'rejected')::int as rejected, count(*) filter (where stage = 'withdrawn')::int as withdrawn
         from applicants where applied_at >= $2 group by 1`,
      [zone, months[0].start],
    ),
  ]);
  const rows = new Map(byMonth.rows.map((row) => [row.month, row]));
  const label = (key: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${key}-15T00:00:00Z`));
  const reached = (month: string, stage: Stage) => (rows.get(month)?.[stage as keyof MonthRow] as number | undefined) ?? 0;
  const benchmark = groupCallBenchmark(chapter07());

  return (
    <>
      <PageHeader title="Hiring funnel" description={`Applicants at each stage now, and how each month's applicants moved through the stages (${zone}).`} />
      <HiringTabs current="funnel" exec={isExec(user)} />

      <h2 className="section-title">Applicants at each stage now</h2>
      <dl className="tiles" aria-label="Applicants at each stage now">
        {STAGES.map((stage) => (
          <div className="tile" key={stage} data-funnel-now={stage}><dt>{STAGE_LABELS[stage]}</dt><dd className="tile-value">{now.get(stage) ?? 0}</dd></div>
        ))}
      </dl>

      <h2 className="section-title">Reached each stage, by the month of application</h2>
      <Table caption="An applicant is counted in the month they applied. The last column is the month in progress, so its later stages are still filling." head={['', ...months.map((month) => label(month.key))]}>
        {PIPELINE.map((stage) => (
          <tr key={stage} data-funnel-stage={stage}>
            <td>{stage === 'applied' ? 'Applied' : `Reached ${STAGE_LABELS[stage].toLowerCase()}`}</td>
            {months.map((month) => <td key={month.key} className="num">{reached(month.key, stage)}</td>)}
          </tr>
        ))}
        {(['rejected', 'withdrawn'] as const).map((stage) => (
          <tr key={stage} data-funnel-stage={stage}>
            <td>{STAGE_LABELS[stage]}</td>
            {months.map((month) => <td key={month.key} className="num">{reached(month.key, stage)}</td>)}
          </tr>
        ))}
      </Table>

      <h2 className="section-title">Conversion between stages</h2>
      <Table caption="The share of those who reached one stage who went on to reach the next." head={['', ...months.map((month) => label(month.key))]}>
        {PIPELINE.slice(1).map((stage, index) => (
          <tr key={stage} data-funnel-conversion={stage}>
            <td>{STAGE_LABELS[PIPELINE[index]]} to {STAGE_LABELS[stage].toLowerCase()}</td>
            {months.map((month) => <td key={month.key} className="num">{share(conversion(reached(month.key, PIPELINE[index]), reached(month.key, stage)))}</td>)}
          </tr>
        ))}
      </Table>

      <h2 className="section-title">The group call</h2>
      {benchmark ? <div data-testid="group-call-benchmark"><Md text={benchmark} inline={false} /></div> : null}
      <p className="muted">This is the playbook's benchmark for one group call, shown as written. The app does not record who leaves a call, so it is not worked out from the figures above.</p>
      <ScriptPanel chapter="07" heading="When hiring falls behind: inspect the funnel" />
      <ScriptPanel chapter="07" heading="The recruiting funnel" />
    </>
  );
}
