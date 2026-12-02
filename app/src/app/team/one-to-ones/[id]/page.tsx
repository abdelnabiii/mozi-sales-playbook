import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge } from '@/components/Badge';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { TeamTabs } from '@/components/TeamTabs';
import { requireUser } from '@/lib/auth';
import { oneToOneAgenda } from '@/lib/content-tables';
import { query, queryOne } from '@/lib/db';
import type { MetricKey } from '@/lib/funnel';
import { CLOSER_FUNNEL, formatMetric, METRICS, metricValue, SETTER_FUNNEL, teamAverage } from '@/lib/funnel';
import { lastWeeks } from '@/lib/periods';
import { isLeader } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, requireRep, tracksOf } from '@/lib/team-data';
import { bucketedCounts } from '@/lib/team-metrics';
import { formatDate } from '@/lib/time';
import type { ActionItem } from './OneToOneForms';
import { ManagerForm, PrepForm } from './OneToOneForms';

export const metadata = { title: 'One-to-one' };

type Record_ = {
  id: number; rep_id: number; manager_name: string | null; meeting_date: string; status: string;
  personal_note: string | null; last_focus_result: string | null; rep_calls: string | null; rep_prepared_at: Date | null;
  data_notes: string | null; focus_metric: string | null; focus_behaviour: string | null; done_looks_like: string | null;
  expected_result: string | null; action_items: ActionItem[];
};

const metricLabel = (key: string | null) => (key && key in METRICS ? METRICS[key as MetricKey].label : null);
const Answer = ({ label, value }: { label: string; value: string | null }) => (
  <div>
    <dt>{label}</dt>
    <dd className="lead-notes">{value ?? <span className="muted">Not filled in</span>}</dd>
  </div>
);

export default async function OneToOnePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const record = await queryOne<Record_>(
    `select o.id, o.rep_id, m.name as manager_name, o.meeting_date::text as meeting_date, o.status, o.personal_note, o.last_focus_result,
            o.rep_calls, o.rep_prepared_at, o.data_notes, o.focus_metric, o.focus_behaviour, o.done_looks_like, o.expected_result, o.action_items
       from one_to_ones o left join users m on m.id = o.manager_id where o.id = $1`,
    [Number(id)],
  );
  if (!record) {
    if (!isLeader(user)) await requireRep(user, '0');
    notFound();
  }
  // The rep opens their own record; their manager and top management open it too.
  const { rep, canManage } = await requireRep(user, String(record.rep_id));
  const zone = await getTimezone();
  const anchor = new Date(`${record.meeting_date}T12:00:00Z`);
  const weeks = lastWeeks(anchor, zone, 2);
  const tracks = tracksOf(rep);
  const keys = [...new Set(tracks.flatMap((track) => (track === 'setter' ? [...SETTER_FUNNEL, 'sets' as const] : [...CLOSER_FUNNEL, 'closes' as const])))];
  const [peers, previous, team] = await Promise.all([
    query<{ id: number; roles: string[] }>(
      `select id, roles from users where active and roles && $2::text[] and manager_id is not distinct from $1`,
      [rep.manager_id, tracks],
    ),
    // Last week's focus is carried over from the record before this one.
    queryOne<{ focus_metric: string | null; focus_behaviour: string | null; expected_result: string | null; meeting_date: string }>(
      `select focus_metric, focus_behaviour, expected_result, meeting_date::text as meeting_date from one_to_ones
        where rep_id = $1 and id <> $2 and focus_metric is not null and (meeting_date, id) < ($3::date, $2)
        order by meeting_date desc, id desc limit 1`,
      [rep.id, record.id, record.meeting_date],
    ),
    placeholders(),
  ]);
  const peerIds = [...new Set([rep.id, ...peers.rows.map((row) => row.id)])];
  const cube = await bucketedCounts(peerIds, weeks);
  const agenda = oneToOneAgenda(chapterMarkdown('10'));
  const part = (n: number, fallback: string) => (
    <>
      <h3>
        {n}. {agenda[n - 1]?.title ?? fallback}
      </h3>
      {agenda[n - 1]?.text ? <p className="muted"><Md text={agenda[n - 1].text} values={team} /></p> : null}
    </>
  );
  const ownRecord = user.id === rep.id;
  const open = record.status === 'scheduled';

  return (
    <>
      <PageHeader
        title={`One-to-one: ${rep.name}`}
        description={
          <>
            {formatDate(anchor, 'UTC')}
            {record.manager_name ? ` with ${record.manager_name}` : ''}. {open ? <Badge tone="accent">Scheduled</Badge> : <Badge tone="good">Completed</Badge>}{' '}
            <Link href="/team/one-to-ones">All one-to-ones</Link>
          </>
        }
      />
      {isLeader(user) ? <TeamTabs current="one-to-ones" /> : null}
      <div className="split">
        <div className="split-main">
          <section className="agenda-part" data-part="preparation">
            <h2 className="section-title">Rep preparation</h2>
            <p className="muted">
              {record.rep_prepared_at ? `Saved by ${rep.name} ${formatDate(record.rep_prepared_at, zone)}.` : `${rep.name} has not filled this in yet.`}
            </p>
            {ownRecord && open ? (
              <PrepForm id={record.id} values={{ personal_note: record.personal_note, last_focus_result: record.last_focus_result, rep_calls: record.rep_calls }} />
            ) : null}
          </section>

          <section className="agenda-part" data-part="1">
            {part(1, 'Personal check-in')}
            {ownRecord && open ? null : (
              <dl className="note" data-testid="prep-answers">
                <Answer label="From the rep's preparation" value={record.personal_note} />
              </dl>
            )}
          </section>

          <section className="agenda-part" data-part="2">
            {part(2, "Last week's focus")}
            {previous ? (
              <p data-testid="carried-focus">
                Carried over from {formatDate(`${previous.meeting_date}T12:00:00Z`, 'UTC')}: metric <strong>{metricLabel(previous.focus_metric)}</strong>, behaviour{' '}
                <strong>{previous.focus_behaviour}</strong>
                {previous.expected_result ? `; result expected: ${previous.expected_result}` : ''}.
              </p>
            ) : (
              <p className="muted" data-testid="carried-focus">No earlier one-to-one with a focus is on record.</p>
            )}
            {ownRecord && open ? null : (
              <dl className="note">
                <Answer label="What the rep did, and whether the number moved" value={record.last_focus_result} />
                <Answer label="Calls the rep wants help with" value={record.rep_calls} />
              </dl>
            )}
          </section>

          <section className="agenda-part" data-part="3">
            {part(3, 'Data')}
            <Table caption="Counted from the records. Weeks start on Monday; the team average is for the same week as the meeting." head={['Metric', `Last week (from ${formatDate(weeks[0].start, zone)})`, `This week (from ${formatDate(weeks[1].start, zone)})`, 'Team average, this week']}>
              {keys.map((key) => {
                const track = (SETTER_FUNNEL as readonly string[]).includes(key) || key === 'sets' ? 'setter' : 'closer';
                const peerCounts = peers.rows.filter((row) => row.roles.includes(track)).map((row) => cube.get(row.id, 1));
                return (
                  <tr key={key} data-metric={key}>
                    <td title={METRICS[key].formula}>{METRICS[key].label}</td>
                    <td className="num">{formatMetric(key, metricValue(key, cube.get(rep.id, 0)))}</td>
                    <td className="num">{formatMetric(key, metricValue(key, cube.get(rep.id, 1)))}</td>
                    <td className="num">{formatMetric(key, teamAverage(key, peerCounts))}</td>
                  </tr>
                );
              })}
            </Table>
            {canManage ? null : (
              <dl className="note">
                <Answer label="Manager's notes on the data" value={record.data_notes} />
              </dl>
            )}
          </section>

          {canManage ? (
            <section className="agenda-part" data-part="4-5">
              {part(4, "This week's one focus")}
              {part(5, 'Action items')}
              <ManagerForm
                id={record.id}
                repName={rep.name}
                metrics={keys.map((key) => ({ key, label: METRICS[key].label }))}
                values={{
                  meeting_date: record.meeting_date,
                  data_notes: record.data_notes,
                  focus_metric: record.focus_metric,
                  focus_behaviour: record.focus_behaviour,
                  done_looks_like: record.done_looks_like,
                  expected_result: record.expected_result,
                  action_items: record.action_items ?? [],
                  status: record.status,
                }}
              />
            </section>
          ) : (
            <>
              <section className="agenda-part" data-part="4">
                {part(4, "This week's one focus")}
                <dl className="note">
                  <Answer label="The one metric" value={metricLabel(record.focus_metric)} />
                  <Answer label="The one behaviour" value={record.focus_behaviour} />
                  <Answer label={'What "done" looks like'} value={record.done_looks_like} />
                  <Answer label="Result expected by next meeting" value={record.expected_result} />
                </dl>
              </section>
              <section className="agenda-part" data-part="5">
                {part(5, 'Action items')}
                {(record.action_items ?? []).length === 0 ? (
                  <p className="muted">None recorded yet.</p>
                ) : (
                  <Table head={['Owner', 'Action', 'Due']}>
                    {record.action_items.map((item, i) => (
                      <tr key={i}>
                        <td>{item.owner === 'rep' ? rep.name : 'Manager'}</td>
                        <td>{item.action}</td>
                        <td>{item.due ? formatDate(`${item.due}T12:00:00Z`, 'UTC') : ''}</td>
                      </tr>
                    ))}
                  </Table>
                )}
              </section>
            </>
          )}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="One-to-one template" enforceChapterAccess={false} open />
          <ScriptPanel chapter="10" heading="The weekly one-to-one" />
          <ScriptPanel chapter="11" heading="Weekly review procedure" />
        </aside>
      </div>
    </>
  );
}
