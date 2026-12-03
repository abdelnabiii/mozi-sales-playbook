import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireUser } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import type { ChecklistValues } from '@/lib/daily';
import { checklistItems, checklistProgress, EMPTY_CHECKLIST } from '@/lib/daily';
import { queryOne } from '@/lib/db';
import { dialSuggestionMinutes } from '@/lib/dial-time';
import { dayRange, userDayExtras, userDayMetrics } from '@/lib/metrics';
import { isLeader, isRep } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { dayKey, formatDate, formatDateTime } from '@/lib/time';
import type { ReportValues } from './DailyForms';
import { ChecklistForm, ReportForm } from './DailyForms';

export const metadata = { title: 'Daily' };

type ReportRow = ReportValues & { submitted_at: Date };

/** One table cell of playbook Markdown as inline HTML. */
const inline = (markdown: string, values: Record<string, string>) =>
  markdown ? renderMarkdown(markdown, values).replace(/^<p>/, '').replace(/<\/p>\s*$/, '') : '';

export default async function DailyPage() {
  const user = await requireUser();
  const now = new Date();
  const zone = await getTimezone();
  const day = dayKey(now, zone);

  const today = dayRange(day, zone);
  const [checklist, report, counted, team, extras] = await Promise.all([
    queryOne<ChecklistValues>(`select study, role_play, call_review, exercise, dial_block from daily_checklists where user_id = $1 and day = $2`, [user.id, day]),
    queryOne<ReportRow>(
      `select calls_scheduled, calls_held, sets_made, shows, closes, referrals_asked, referrals_received,
              notes_updated, messages_cleared, hardest_call_url, blockers, submitted_at,
              dial_minutes, outcome_closed, outcome_next_meeting, outcome_pipeline, outcome_opted_out
         from eod_reports where user_id = $1 and day = $2`,
      [user.id, day],
    ),
    userDayMetrics(user.id, zone, now),
    placeholders(),
    userDayExtras(user.id, today.start, today.end),
  ]);
  // A suggestion only: the summed length of the calls logged today. The time between calls is not logged.
  const dialSuggestion = dialSuggestionMinutes(extras.callSeconds);
  const ticks = checklist ?? EMPTY_CHECKLIST;
  const progress = checklistProgress(ticks);
  const items = checklistItems().map((item) => ({
    column: item.column,
    label: item.label,
    standardHtml: inline(item.standard, team),
    notesHtml: inline(item.notes, team),
    optional: item.optional,
    checked: ticks[item.column],
  }));
  const values: ReportValues = report
    ? {
        ...report,
        // A report saved before the outcome tags were on the form has none: offer the counted ones.
        outcome_closed: report.outcome_closed ?? extras.outcomes.closed,
        outcome_next_meeting: report.outcome_next_meeting ?? extras.outcomes.next_meeting,
        outcome_pipeline: report.outcome_pipeline ?? extras.outcomes.pipeline,
        outcome_opted_out: report.outcome_opted_out ?? extras.outcomes.opted_out,
      }
    : {
    calls_scheduled: counted.calls_scheduled,
    calls_held: counted.calls_held,
    sets_made: counted.sets_made,
    shows: counted.shows,
    closes: counted.closes,
    referrals_asked: counted.referrals_asked,
    referrals_received: counted.referrals_received,
    notes_updated: null,
    messages_cleared: null,
    hardest_call_url: null,
    blockers: null,
    dial_minutes: dialSuggestion > 0 ? dialSuggestion : null,
    outcome_closed: extras.outcomes.closed,
    outcome_next_meeting: extras.outcomes.next_meeting,
    outcome_pipeline: extras.outcomes.pipeline,
    outcome_opted_out: extras.outcomes.opted_out,
  };

  return (
    <>
      <PageHeader
        title="Daily"
        description={`${formatDate(now, zone)} in the team time zone (${zone}). The checklist and the report are saved for this day.`}
        actions={
          <>
            {isLeader(user) ? <LinkButton href="/daily/team">Who has submitted today</LinkButton> : null}
            {isRep(user) ? (
              <>
                <LinkButton href={`/team/${user.id}`}>My results</LinkButton>
                <LinkButton href="/team/huddles">Today&apos;s huddle</LinkButton>
                <LinkButton href="/team/one-to-ones">My one-to-ones</LinkButton>
              </>
            ) : null}
          </>
        }
      />
      <div className="split">
        <div className="split-main">
          <section id="checklist" aria-labelledby="checklist-title">
            <h2 id="checklist-title" className="section-title">
              Today&apos;s checklist{' '}
              <span className="count" data-testid="checklist-progress">
                {progress.done} of {progress.of}
              </span>
            </h2>
            <ChecklistForm day={day} items={items} />
          </section>

          <section id="report" aria-labelledby="report-title">
            <h2 id="report-title" className="section-title">
              End-of-day report
            </h2>
            {report ? (
              <p className="notice notice-good" role="status" data-testid="report-state">
                Submitted {formatDateTime(report.submitted_at, zone)}. You can correct it until midnight in the team time zone.
              </p>
            ) : (
              <p className="muted" data-testid="report-state">
                Not submitted yet. The numbers are counted from what you logged today, test leads left out; correct any that are wrong.
              </p>
            )}
            <ReportForm day={day} values={values} submitted={Boolean(report)} dialSuggestion={dialSuggestion} />
          </section>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="06" heading="End-of-day checklist" enforceChapterAccess={false} open />
          <ScriptPanel chapter="10" heading="The rep's daily checklist" enforceChapterAccess={false} />
          <ScriptPanel chapter="10" heading="End-of-day report form" enforceChapterAccess={false} />
        </aside>
      </div>
    </>
  );
}
