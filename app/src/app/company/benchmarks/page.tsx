import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import { benchmarkGroups } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { formatMetric, metricValue } from '@/lib/funnel';
import { getAllSettings, getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, listReps, rampWeeks } from '@/lib/team-data';
import { bucketedCounts, TEAM } from '@/lib/team-metrics';
import { formatDate } from '@/lib/time';
import { CompanyTabs } from '../CompanyTabs';
import { BenchmarkGroupForm } from '../CompanyForms';

export const metadata = { title: 'Benchmarks' };

export default async function BenchmarksPage() {
  const user = await requireRole('exec');
  const now = new Date();
  const [zone, reps, team, settings, own] = await Promise.all([
    getTimezone(),
    listReps(user),
    placeholders(),
    getAllSettings(),
    query<{ row_key: string; value: string }>(`select row_key, value from benchmarks_own`),
  ]);
  // The current figure is counted over the last four completed weeks, whole team.
  const weeks = rampWeeks(now, zone);
  const span = { start: weeks[0].start, end: weeks[weeks.length - 1].end };
  const cube = await bucketedCounts(reps.map((rep) => rep.id), [span]);
  const totals = cube.get(TEAM, 0);
  const setters = reps.filter((rep) => rep.roles.includes('setter')).length;
  // Matched by the row's key (group and measure as the playbook words them). A row the app cannot compute stays empty.
  const current: Record<string, string | null> = {
    'setter-output.show-rate': formatMetric('show_rate', metricValue('show_rate', totals)),
    'setter-output.sets-per-close': formatMetric('sets_per_close', metricValue('sets_per_close', totals)),
    'setter-output.sets-per-week-fully-ramped': setters > 0 ? `${Math.round((totals.sets / setters / weeks.length) * 10) / 10} a week for each setter` : null,
    'closer-output.referral-share-of-sales': formatMetric('referral_share', metricValue('referral_share', totals)),
    'activity-and-contact.true-conversation': settings.conversation_min_seconds ? `Setting: ${settings.conversation_min_seconds} seconds` : null,
    'activity-and-contact.booking-window': settings.booking_max_days ? `Setting: ${settings.booking_max_days} days at most` : null,
    'activity-and-contact.contact-attempts-per-new-lead': settings['cadence.calls_per_day'] ? `Setting: ${settings['cadence.calls_per_day']}` : null,
    'closer-output.scheduled-calls-per-day': settings.closer_max_scheduled_per_day ? `Setting: ${settings.closer_max_scheduled_per_day} at most` : null,
    'closer-output.pipeline-look-back': settings.pipeline_days ? `Setting: ${settings.pipeline_days} days` : null,
  };
  const saved = new Map(own.rows.map((row) => [row.row_key, row.value]));
  const inline = (text: string) => renderMarkdown(text, team).trim().replace(/^<p>/, '').replace(/<\/p>$/, '');
  const groups = benchmarkGroups(chapterMarkdown('11'));

  return (
    <>
      <PageHeader
        title="Benchmarks"
        description="The master benchmark table from playbook chapter 11. Every figure in the second column is the source team's own, from its own operation; none is a universal standard. Record your own figure beside each one and manage to that."
      />
      <CompanyTabs current="benchmarks" />
      <p className="muted">
        &quot;Now in the app&quot; is counted from the records for {formatDate(span.start, zone)} to {formatDate(new Date(span.end.getTime() - 1), zone)} (the last four completed weeks), or is the current setting where the row is a rule. It is empty where the app does not hold the data.
      </p>
      {groups.map((group) => (
        <section key={group.group} aria-label={group.group}>
          <h2 className="section-title">{group.group}</h2>
          <BenchmarkGroupForm
            group={group.group}
            rows={group.rows.map((row) => ({
              key: row.key,
              measureHtml: inline(row.measure),
              figureHtml: `${inline(row.figure)} <span class="source-figure">source team's figure</span>`,
              contextHtml: inline(row.context),
              current: current[row.key] === '–' ? null : (current[row.key] ?? null),
              value: saved.get(row.key) ?? '',
            }))}
          />
        </section>
      ))}
      <ScriptPanel chapter="11" heading="Inconsistencies in the source" />
      <ScriptPanel chapter="11" heading="Metrics with no benchmark in the source" />
    </>
  );
}
