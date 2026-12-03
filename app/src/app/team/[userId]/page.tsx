import Link from 'next/link';
import { AuditHistory } from '@/components/AuditHistory';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { GateList } from '@/components/GateList';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { PeriodSwitch } from '@/components/PeriodSwitch';
import { Sparkline } from '@/components/Sparkline';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { listAudit } from '@/lib/audit';
import { requireUser } from '@/lib/auth';
import { rampGateRows } from '@/lib/content-tables';
import type { ChecklistValues } from '@/lib/daily';
import { CHECKLIST_COLUMNS, checklistProgress } from '@/lib/daily';
import { query } from '@/lib/db';
import { averageDialMinutes, formatDialTime } from '@/lib/dial-time';
import { diagnose } from '@/lib/diagnosis';
import type { FunnelCounts, MetricKey } from '@/lib/funnel';
import { CLOSER_FUNNEL, formatMetric, METRICS, metricValue, reportDifference, SETTER_FUNNEL, teamAverage } from '@/lib/funnel';
import { addMonthsToKey, isPeriod, lastDays, lastMonths, lastWeeks, PERIOD_LABELS, periodRange } from '@/lib/periods';
import { getCapOverride, loadCapState } from '@/lib/ramp-caps';
import { canSee, isLeader, roleLabels } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, getTargets, loadRamp, repTargets, requireRep, tracksOf } from '@/lib/team-data';
import { bucketedCounts, reportedDialMinutes } from '@/lib/team-metrics';
import { dayKey, formatDate, formatTime } from '@/lib/time';
import { reopenGateAction, startGateAction } from '../actions';
import { CapOverrideForm, ClearGateForm } from '../TeamForms';

export const metadata = { title: 'Rep' };

const WEEK_METRICS: Record<'setter' | 'closer', readonly MetricKey[]> = {
  setter: [...SETTER_FUNNEL, 'sets', 'closes', 'sets_per_close'],
  closer: [...CLOSER_FUNNEL, 'closes', 'self_closes', 'referrals_per_close'],
};
const REPORT_FIELDS = [
  ['calls_scheduled', 'scheduled', 'Scheduled'],
  ['calls_held', 'held', 'Held'],
  ['sets_made', 'sets', 'Sets'],
  ['shows', 'shows', 'Shows'],
  ['closes', 'closes', 'Closes'],
  ['referrals_asked', 'referrals_asked', 'Referrals asked'],
  ['referrals_received', 'referrals_received', 'Referrals received'],
] as const;

type ReportRow = { day: string; hardest_call_url: string | null; blockers: string | null; dial_minutes: number | null } & Record<(typeof REPORT_FIELDS)[number][0], number>;
type ChecklistRow = ChecklistValues & { day: string };

export default async function RepPage({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ period?: string }> }) {
  const user = await requireUser();
  const { rep, canManage } = await requireRep(user, (await params).userId);
  const query_ = await searchParams;
  const periodKey = isPeriod(query_.period) ? query_.period : 'last_week';
  const now = new Date();
  const zone = await getTimezone();
  const period = periodRange(periodKey, now, zone);
  const weeks = lastWeeks(now, zone, 8);
  const days = lastDays(now, zone, 14);
  const tracks = tracksOf(rep);

  // The team the rep is compared with: active reps under the same manager.
  const peers = await query<{ id: number; roles: string[] }>(
    `select id, roles from users where active and roles && array['setter', 'closer']::text[] and manager_id is not distinct from $1`,
    [rep.manager_id],
  );
  const peerIds = [...new Set([rep.id, ...peers.rows.map((row) => row.id)])];
  const dialMonths = lastMonths(now, zone, 2);
  const today = dayKey(now, zone);
  const [periodCube, weekCube, dayCube, targets, ramps, team, scorecards, meetings, reports, checklists, dial, caps, override, capHistory] = await Promise.all([
    bucketedCounts(peerIds, [period]),
    bucketedCounts([rep.id], weeks),
    bucketedCounts([rep.id], days),
    getTargets(),
    loadRamp([rep], zone, now),
    placeholders(),
    query<{ id: number; weakest_stage: string | null; behaviour: string | null; created_at: Date; reviewer_name: string | null }>(
      `select s.id, s.weakest_stage, s.behaviour, s.created_at, u.name as reviewer_name
         from scorecards s left join users u on u.id = s.reviewer_id where s.rep_id = $1 order by s.created_at desc limit 5`,
      [rep.id],
    ),
    query<{ id: number; meeting_date: string; status: string; focus_metric: string | null; focus_behaviour: string | null }>(
      `select id, meeting_date::text as meeting_date, status, focus_metric, focus_behaviour from one_to_ones where rep_id = $1 order by meeting_date desc, id desc limit 5`,
      [rep.id],
    ),
    query<ReportRow>(
      `select day::text as day, calls_scheduled, calls_held, sets_made, shows, closes, referrals_asked, referrals_received, hardest_call_url, blockers, dial_minutes
         from eod_reports where user_id = $1 and day >= $2 order by day desc`,
      [rep.id, days[0].key],
    ),
    query<ChecklistRow>(
      `select day::text as day, study, role_play, call_review, exercise, dial_block from daily_checklists where user_id = $1 and day >= $2`,
      [rep.id, days[0].key],
    ),
    reportedDialMinutes(rep.id, dialMonths.map((month) => ({ fromDay: `${month.key}-01`, toDay: addMonthsToKey(`${month.key}-01`, 1) }))),
    loadCapState(rep.id, zone, now),
    getCapOverride(rep.id, today),
    listAudit('user', rep.id, 10),
  ]);
  // Dial time is what the rep typed on their end-of-day reports, averaged over the days that carry a figure.
  const dialAverages = dial.map(averageDialMinutes);
  const counts = periodCube.get(rep.id, 0);
  const chapter11 = chapterMarkdown('11');
  const chapter09 = chapterMarkdown('09');
  const showPlaybook = canSee(user, '11');
  const weakest = scorecards.rows[0]?.weakest_stage ?? null;
  const diagnoses = tracks.map((track) => {
    const order = track === 'setter' ? SETTER_FUNNEL : CLOSER_FUNNEL;
    const peerCounts: FunnelCounts[] = peers.rows.filter((row) => row.roles.includes(track)).map((row) => periodCube.get(row.id, 0));
    return diagnose({
      track,
      rep: counts,
      teamAverages: Object.fromEntries(order.map((key) => [key, teamAverage(key, peerCounts)])),
      targets: repTargets(targets, order, track, period.targetPeriod),
      chapter11,
      weakestStage: weakest,
    });
  });
  const dayIndex = new Map(days.map((day, i) => [day.key, i]));
  const checklistByDay = new Map(checklists.rows.map((row) => [row.day, row]));
  const own = user.id === rep.id;

  return (
    <>
      <PageHeader
        title={rep.name}
        description={`${roleLabels(rep.roles)}. ${own && !canManage ? 'Your own page, read-only.' : 'Results, diagnosis, ramp gates and records.'}`}
        actions={
          <>
            <LinkButton href="/team/one-to-ones">One-to-ones</LinkButton>
            <LinkButton href="/team/coaching">Coaching plans</LinkButton>
            {canManage && rep.roles.includes('setter') ? <LinkButton href={`/team/promotions/${rep.id}`}>Promotion checklist</LinkButton> : null}
            <LinkButton href="/leaderboard">Leaderboard</LinkButton>
          </>
        }
      />
      {isLeader(user) ? <TeamTabs /> : null}
      <PeriodSwitch base={`/team/${rep.id}`} current={periodKey} />

      <section aria-labelledby="period-title">
        <h2 id="period-title" className="section-title">
          {PERIOD_LABELS[periodKey]}
        </h2>
        {diagnoses.map((diagnosis) => (
          <div key={diagnosis.track} className="panel" data-diagnosis={diagnosis.track}>
            <div className="panel-body">
              <h3>Diagnosis: {diagnosis.track}</h3>
              <Table head={['Metric', 'Value', 'Target', 'Team average', 'Judged against', '']}>
                {diagnosis.rows.map((row) => (
                  <tr key={row.key} data-metric={row.key} data-first={row.first ? 'yes' : 'no'}>
                    <td title={METRICS[row.key].formula}>{row.label}</td>
                    <td className={row.below ? 'num cell-alert' : 'num'}>{formatMetric(row.key, row.value)}</td>
                    <td className="num">{row.target === null ? <span className="muted">not set</span> : formatMetric(row.key, row.target)}</td>
                    <td className="num">{formatMetric(row.key, row.teamAverage)}</td>
                    <td>{row.basis === 'target' ? 'Target' : row.basis === 'team_average' ? 'Team average (no target set)' : 'Nothing to compare'}</td>
                    <td>{row.first ? <Badge tone="bad">First low metric</Badge> : row.below ? <Badge tone="warn">Below</Badge> : row.below === false ? <Badge tone="good">On or above</Badge> : null}</td>
                  </tr>
                ))}
              </Table>
              {diagnosis.focus ? (
                <div data-testid="diagnosis-focus">
                  <p className="notice notice-warn">
                    The first metric in funnel order that is low: <strong data-testid="focus-metric">{diagnosis.focus.label}</strong>. Fix this one first.
                  </p>
                  {showPlaybook && diagnosis.track === 'setter' ? (
                    <>
                      {diagnosis.focus.rootCauses ? (
                        <>
                          <h4>Root causes (playbook chapter 11)</h4>
                          <Md text={diagnosis.focus.rootCauses} values={team} inline={false} />
                        </>
                      ) : null}
                      {diagnosis.focus.fixes ? (
                        <>
                          <h4>Fixes, in the source&apos;s order</h4>
                          <Md text={diagnosis.focus.fixes} values={team} inline={false} />
                        </>
                      ) : null}
                      <details className="script-panel" data-testid="diagnosis-section">
                        <summary>
                          <span>{diagnosis.focus.heading}: the whole section</span>
                          <span className="script-panel-source">Playbook 11</span>
                        </summary>
                        <Md text={diagnosis.focus.section ?? ''} values={team} inline={false} className="prose script-panel-body" />
                      </details>
                    </>
                  ) : null}
                  {showPlaybook && diagnosis.track === 'closer' ? (
                    <>
                      <h4>Three causes, checked in this order (playbook chapter 11)</h4>
                      <Table head={['Order', 'Cause', 'Signs', 'Fix']}>
                        {diagnosis.focus.cases.map((row) => (
                          <tr key={row.order}>
                            <td>{row.order}</td>
                            <td><Md text={row.cause} values={team} /></td>
                            <td><Md text={row.signs} values={team} /></td>
                            <td><Md text={row.fix} values={team} /></td>
                          </tr>
                        ))}
                      </Table>
                      <h4>Rep skill by script stage{weakest ? `: ${weakest} (weakest stage on the latest scorecard)` : ''}</h4>
                      <Table head={['Stage', 'Symptom on the recording', 'Cause', 'Correction']}>
                        {diagnosis.focus.stageSymptoms.map((row, i) => (
                          <tr key={i}>
                            <td>{row.stage}</td>
                            <td><Md text={row.symptom} values={team} /></td>
                            <td><Md text={row.cause} values={team} /></td>
                            <td><Md text={row.correction} values={team} /></td>
                          </tr>
                        ))}
                      </Table>
                    </>
                  ) : null}
                </div>
              ) : (
                <p className="muted" data-testid="diagnosis-none">
                  No metric is below its target or the team average for this period, or there is not enough data to compare.
                </p>
              )}
            </div>
          </div>
        ))}
      </section>

      <section aria-labelledby="weeks-title">
        <h2 id="weeks-title" className="section-title">Week by week, last 8 weeks</h2>
        {tracks.map((track) => (
          <Table key={track} caption={`${track === 'setter' ? 'Setter' : 'Closer'} metrics. Weeks start on Monday; the last column is the week in progress.`} head={['Metric', ...weeks.map((week) => formatDate(week.start, zone).replace(/ \d{4}$/, '')), 'Trend']}>
            {WEEK_METRICS[track].map((key) => {
              const values = weeks.map((_, i) => metricValue(key, weekCube.get(rep.id, i)));
              return (
                <tr key={key} data-week-metric={key}>
                  <td title={METRICS[key].formula}>{METRICS[key].label}</td>
                  {values.map((value, i) => (
                    <td key={i} className="num">{formatMetric(key, value)}</td>
                  ))}
                  <td><Sparkline values={values} label={`${METRICS[key].label}, last 8 weeks`} /></td>
                </tr>
              );
            })}
          </Table>
        ))}
      </section>

      <section aria-labelledby="ramp-title" id="ramp">
        <h2 id="ramp-title" className="section-title">Ramp gates</h2>
        <p className="muted">Figures are from the last completed week (closer gate 1 looks at consecutive weeks). A gate is cleared only when the manager marks it. A cap is enforced only while the rep has an active ramp record at its gate; a rep with no ramp record is never capped.</p>
        {(ramps.get(rep.id) ?? []).some((ramp) => ramp.behind) ? (
          <p className="notice notice-warn" data-testid="behind-gate">
            Behind the current gate on the last completed week. The playbook&apos;s next step is a two-week coaching plan with clear targets.{' '}
            {canManage ? <Link href={`/team/coaching/new?rep=${rep.id}`}>Start a two-week coaching plan</Link> : <Link href="/team/coaching">See your coaching plans</Link>}
          </p>
        ) : canManage ? (
          <p className="muted"><Link href={`/team/coaching/new?rep=${rep.id}`}>Start a two-week coaching plan</Link> if this rep falls a week behind a gate or a target.</p>
        ) : null}
        {caps.lines.length > 0 ? (
          <div className="panel" data-testid="ramp-caps">
            <div className="panel-body">
              <h3>Caps today</h3>
              <ul>
                {caps.lines.map((line) => (
                  <li key={line.kind} data-cap={line.kind} data-cap-blocked={line.blocked ? 'yes' : 'no'}>
                    {line.message}
                  </li>
                ))}
              </ul>
              {!caps.enforce ? <p className="muted">Enforcement is switched off for the whole team (Company, Targets).</p> : null}
              {override ? (
                <p className="notice notice-warn" data-testid="cap-override">
                  The caps are lifted for today{override.granted_by_name ? ` by ${override.granted_by_name}` : ''} at {formatTime(override.created_at, zone)}
                  {override.reason ? `: ${override.reason}` : '.'}
                </p>
              ) : canManage && caps.enforce ? (
                <CapOverrideForm repId={rep.id} />
              ) : null}
            </div>
          </div>
        ) : null}
        {(ramps.get(rep.id) ?? []).map((ramp) => (
          <div key={ramp.track}>
            <h3>{ramp.track === 'setter' ? 'Setter' : 'Closer'} ramp</h3>
            <GateList
              ramp={ramp}
              rows={rampGateRows(chapter09, ramp.track)}
              zone={zone}
              action={(gate, cleared, record) =>
                !canManage ? null : cleared ? (
                  <form action={reopenGateAction}>
                    <input type="hidden" name="rep_id" value={rep.id} />
                    <input type="hidden" name="track" value={ramp.track} />
                    <input type="hidden" name="gate" value={gate} />
                    <button type="submit" className="link-button">Undo: mark not cleared</button>
                  </form>
                ) : (
                  <>
                    {record.capped ? (
                      <form action={record.active ? reopenGateAction : startGateAction} data-form={`${record.active ? 'end' : 'start'}-${ramp.track}-${gate}`}>
                        <input type="hidden" name="rep_id" value={rep.id} />
                        <input type="hidden" name="track" value={ramp.track} />
                        <input type="hidden" name="gate" value={gate} />
                        <button type="submit" className="link-button">
                          {record.active ? 'End the ramp record at this gate (the cap stops)' : 'Start the ramp record at this gate (the cap is enforced)'}
                        </button>
                      </form>
                    ) : null}
                    <ClearGateForm repId={rep.id} track={ramp.track} gate={gate} />
                  </>
                )
              }
            />
          </div>
        ))}
        {capHistory.length > 0 ? (
          <>
            <h3>Cap overrides</h3>
            <AuditHistory rows={capHistory} zone={zone} />
          </>
        ) : null}
      </section>

      <section aria-labelledby="scorecards-title">
        <h2 id="scorecards-title" className="section-title">Recent scorecards</h2>
        {scorecards.rows.length === 0 ? (
          <EmptyState title="No scorecards yet" />
        ) : (
          <Table head={['Date', 'Weakest stage', 'One behaviour to change', 'Reviewer', '']}>
            {scorecards.rows.map((row) => (
              <tr key={row.id}>
                <td>{formatDate(row.created_at, zone)}</td>
                <td>{row.weakest_stage}</td>
                <td>{row.behaviour}</td>
                <td>{row.reviewer_name}</td>
                <td className="cell-actions"><Link href={`/team/reviews/${row.id}`}>Open</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="meetings-title">
        <h2 id="meetings-title" className="section-title">Recent one-to-ones</h2>
        {meetings.rows.length === 0 ? (
          <EmptyState title="No one-to-ones yet" />
        ) : (
          <Table head={['Date', 'Status', 'One metric', 'One behaviour', '']}>
            {meetings.rows.map((row) => (
              <tr key={row.id}>
                <td>{formatDate(`${row.meeting_date}T12:00:00Z`, 'UTC')}</td>
                <td>{row.status === 'completed' ? <Badge tone="good">Completed</Badge> : <Badge tone="accent">Scheduled</Badge>}</td>
                <td>{row.focus_metric && row.focus_metric in METRICS ? METRICS[row.focus_metric as MetricKey].label : ''}</td>
                <td>{row.focus_behaviour}</td>
                <td className="cell-actions"><Link href={`/team/one-to-ones/${row.id}`}>Open</Link></td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      <section aria-labelledby="reports-title">
        <h2 id="reports-title" className="section-title">End-of-day reports, last 14 days</h2>
        <dl className="tiles" aria-label="Reported dial time" data-testid="dial-time">
          {dialMonths.map((month, i) => (
            <div className="tile" key={month.key} data-dial-month={month.key}>
              <dt>Dial time a day, {i === dialMonths.length - 1 ? 'this month' : 'last month'}</dt>
              <dd className="tile-value">{formatDialTime(dialAverages[i].minutes)}</dd>
              <dd className="tile-line">
                {dialAverages[i].days === 0 ? 'No report carries a dial-time figure.' : `Average over ${dialAverages[i].days} reported ${dialAverages[i].days === 1 ? 'day' : 'days'}.`}
              </dd>
            </div>
          ))}
        </dl>
        <p className="muted">
          Dial time is the figure the rep types on the end-of-day report. The app cannot measure it, because the time between calls is not logged; it is
          averaged over the working days that reported one.
        </p>
        <p className="muted">Each cell shows the number the rep reported, then the number counted from the records. A highlighted cell is one where the two differ.</p>
        {reports.rows.length === 0 ? (
          <EmptyState title="No reports in the last 14 days" />
        ) : (
          <Table head={['Day', ...REPORT_FIELDS.map(([, , label]) => label), 'Dial minutes (reported)', 'Hardest call', 'Blockers']}>
            {reports.rows.map((row) => {
              const counted = dayCube.get(rep.id, dayIndex.get(row.day) ?? -1);
              return (
                <tr key={row.day} data-report-day={row.day}>
                  <td>{formatDate(`${row.day}T12:00:00Z`, 'UTC')}</td>
                  {REPORT_FIELDS.map(([reported, key]) => {
                    const diff = reportDifference(row[reported], counted[key]);
                    return (
                      <td key={reported} className={diff === null ? 'num' : 'num cell-diff'} data-differs={diff === null ? 'no' : 'yes'} title={diff === null ? 'Matches the records' : `Reported ${row[reported]}, counted ${counted[key]}`}>
                        {row[reported]} / {counted[key]}
                      </td>
                    );
                  })}
                  <td className="num" data-dial-minutes>{row.dial_minutes ?? ''}</td>
                  <td>{row.hardest_call_url ? <a href={row.hardest_call_url} rel="noreferrer noopener" target="_blank">Open</a> : null}</td>
                  <td>{row.blockers}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </section>

      <section aria-labelledby="checklist-title">
        <h2 id="checklist-title" className="section-title">Daily checklist, last 14 days</h2>
        <Table head={['Day', 'Completed', ...CHECKLIST_COLUMNS.map((column) => column.replace('_', ' '))]}>
          {[...days].reverse().map((day) => {
            const row = checklistByDay.get(day.key);
            const progress = row ? checklistProgress(row) : null;
            return (
              <tr key={day.key}>
                <td>{formatDate(day.start, zone)}</td>
                <td>{progress ? `${progress.done} of ${progress.of}` : <span className="muted">Not started</span>}</td>
                {CHECKLIST_COLUMNS.map((column) => (
                  <td key={column}>{row ? (row[column] ? 'Yes' : 'No') : ''}</td>
                ))}
              </tr>
            );
          })}
        </Table>
      </section>
    </>
  );
}
