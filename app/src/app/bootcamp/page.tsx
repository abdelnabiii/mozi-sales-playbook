import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { listChapters } from '@/lib/content';
import { bootcampAgenda, bootcampOneToOnes, closerBootcampPeriods, graduationTest, surveyQuestions } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { canSee, isLeader } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { dayKey, formatDate } from '@/lib/time';
import { bootcampDay, SURVEY_DAY } from '@/lib/training';
import { activeMembership, chapter09, dailyReadingsMinimum, dayRecords, testRecords } from '@/lib/training-data';
import { addReadingAction, submitOwnSurveyAction } from '../training/actions';
import { SurveyFields } from '../training/SurveyFields';

export const metadata = { title: 'Bootcamp' };

// A new starter's own page. It reads only the signed-in person's own membership and records:
// there is no id in the address, so nobody can open someone else's.
export default async function BootcampPage() {
  const user = await requireUser();
  const membership = await activeMembership(user.id);
  if (!membership) {
    return (
      <>
        <PageHeader title="Bootcamp" description="Your own bootcamp page." />
        <EmptyState title="You are not in a bootcamp cohort at the moment">
          {isLeader(user) ? <Link href="/training">Open Training to run a cohort</Link> : 'Your manager adds you to a cohort when your bootcamp starts.'}
        </EmptyState>
      </>
    );
  }
  const [zone, team, records, tests, minimum, survey] = await Promise.all([
    getTimezone(),
    placeholders(),
    dayRecords([membership.member_id]),
    testRecords([membership.member_id]),
    dailyReadingsMinimum(),
    queryOne<{ submitted_at: Date }>(`select submitted_at from cohort_surveys where member_id = $1`, [membership.member_id]),
  ]);
  const md = chapter09();
  const setterTrack = membership.track === 'setter';
  const today = dayKey(new Date(), zone);
  const day = bootcampDay(membership.start_date, today);
  const agenda = setterTrack ? bootcampAgenda(md) : [];
  const row = day === null ? undefined : agenda.find((a) => a.day === day);
  const meetings = bootcampOneToOnes(md);
  const todays = day === null ? undefined : records.find((r) => r.day_number === day);
  const readings = todays?.script_readings ?? 0;
  const test = graduationTest(md);
  const values = { ...team, 'REP NAME': user.name };
  const surveyOpen = setterTrack && !survey && (day === null ? membership.start_date <= today : day >= SURVEY_DAY);
  // Only chapters this person's roles allow: ScriptPanel checks again for each panel.
  const chapters = listChapters().filter((chapter) => canSee(user, chapter.num));

  return (
    <>
      <PageHeader
        title="Bootcamp"
        description={`${membership.cohort_name}, started ${formatDate(`${membership.start_date}T12:00:00Z`, 'UTC')}${membership.manager_name ? `, run by ${membership.manager_name}` : ''}. ${day === null ? (membership.start_date > today ? 'Your bootcamp has not started yet.' : 'The 14 days have passed.') : `Today is day ${day}.`}`}
      />

      <section aria-labelledby="today-title" data-section="today">
        <h2 id="today-title" className="section-title">Today</h2>
        {row ? (
          <div className="panel" data-agenda-day={row.day}>
            <div className="panel-body">
              <h3>Day {row.day}: <Md text={row.focus} values={values} /></h3>
              <dl className="facts">
                <div><dt>Activities</dt><dd><Md text={row.activities} values={values} /></dd></div>
                <div><dt>With your manager</dt><dd><Md text={row.touchpoints} values={values} /></dd></div>
                <div><dt>Exit check</dt><dd><Md text={row.exitCheck} values={values} /></dd></div>
              </dl>
              {row.constructed ? <p className="muted">The plan for days 8 to 14 was built for this playbook; it is not the source&apos;s own day-by-day detail.</p> : null}
            </div>
          </div>
        ) : setterTrack ? (
          <p className="muted">There is no bootcamp agenda for today.</p>
        ) : (
          <Table head={['Period', 'What happens']}>
            {closerBootcampPeriods(md).map((p) => <tr key={p.period}><td>{p.period}</td><td><Md text={p.what} values={values} /></td></tr>)}
          </Table>
        )}
        <h3>Your three one-to-ones today</h3>
        <Table head={['Meeting', 'Agenda', 'Done']}>
          {meetings.map((m, i) => {
            const done = todays ? [todays.one_to_one_start, todays.one_to_one_middle, todays.one_to_one_end][i] : false;
            return <tr key={m.meeting}><td>{m.meeting}</td><td><Md text={m.agenda} values={values} /></td><td>{done ? <Badge tone="good">Done</Badge> : <span className="muted">Not yet recorded</span>}</td></tr>;
          })}
        </Table>
      </section>

      <section aria-labelledby="readings-title" data-section="readings">
        <h2 id="readings-title" className="section-title">Script readings today</h2>
        <dl className="tiles" aria-label="Script readings today">
          <div className="tile">
            <dt>Readings today{minimum === null ? '' : `, of a daily minimum of ${minimum}`}</dt>
            <dd className="tile-value" data-testid="readings-count">{readings}</dd>
            {minimum !== null ? <dd className="tile-line">{readings >= minimum ? 'At or above the daily minimum. The minimum is a floor.' : `${minimum - readings} to go to reach the daily minimum.`}</dd> : null}
          </div>
        </dl>
        {day === null ? (
          <p className="muted">Readings are counted on bootcamp days only.</p>
        ) : (
          <form action={addReadingAction}>
            <button type="submit" className="button button-primary">Add one reading</button>
          </form>
        )}
        <p className="muted">Read the full script aloud. Add one each time you finish a reading.</p>
      </section>

      <section aria-labelledby="checks-title" data-section="checks">
        <h2 id="checks-title" className="section-title">Your checks</h2>
        {records.length === 0 ? (
          <EmptyState title="Nothing recorded yet">Your manager records each day; your readings appear as you add them.</EmptyState>
        ) : (
          <Table head={['Day', 'Attended', 'Script readings', 'One-to-ones', 'Exit check']}>
            {records.map((r) => (
              <tr key={r.day_number} data-day={r.day_number}>
                <td>{r.day_number}</td>
                <td>{r.attended === null ? <span className="muted">Not recorded</span> : r.attended ? 'Yes' : 'No'}</td>
                <td className="num">{r.script_readings}{minimum === null ? '' : ` of ${minimum}`}</td>
                <td className="num">{[r.one_to_one_start, r.one_to_one_middle, r.one_to_one_end].filter(Boolean).length} of 3</td>
                <td>{r.exit_check_passed === null ? <span className="muted">Not checked</span> : r.exit_check_passed ? <Badge tone="good">Passed</Badge> : <Badge tone="warn">Not passed</Badge>}</td>
              </tr>
            ))}
          </Table>
        )}
        <h3>Script graduation test</h3>
        <p className="muted">Four criteria: {test.criteria.map((c) => c.title.toLowerCase()).join(', ')}. <Md text={test.rule} /></p>
        {tests.length === 0 ? (
          <p className="muted">No attempt recorded yet.</p>
        ) : (
          <Table head={['Attempt', 'Date', 'Result', 'One item to practise', 'Retest']}>
            {tests.map((t) => (
              <tr key={t.id}>
                <td>{t.attempt}</td>
                <td>{formatDate(`${t.test_date}T12:00:00Z`, 'UTC')}</td>
                <td>{t.passed ? <Badge tone="good">PASS</Badge> : <Badge tone="bad">FAIL</Badge>}</td>
                <td>{t.practise_item}</td>
                <td>{t.retest_date ? formatDate(`${t.retest_date}T12:00:00Z`, 'UTC') : ''}</td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      {setterTrack ? (
        <section aria-labelledby="survey-title" data-section="survey">
          <h2 id="survey-title" className="section-title">Week-one survey</h2>
          {survey ? (
            <p className="notice notice-good" data-testid="survey-done">You answered on {formatDate(survey.submitted_at, zone)}. Your answers went to your manager only.</p>
          ) : surveyOpen ? (
            <>
              <p className="muted">Five questions about week one. Your answers go to your manager only. Please do not compare answers with the others first. Short answers are fine.</p>
              <ActionForm action={submitOwnSurveyAction} submitLabel="Send my answers" name="own-survey">
                <SurveyFields questions={surveyQuestions(md)} />
              </ActionForm>
            </>
          ) : (
            <p className="muted">The survey opens on day {SURVEY_DAY}.</p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="playbook-title">
        <h2 id="playbook-title" className="section-title">Your playbook</h2>
        <p className="muted">The chapters for your role:</p>
        <ul>
          {chapters.map((chapter) => (
            <li key={chapter.num}><Link href={`/playbook/${chapter.num}`}>{chapter.num}. {chapter.title}</Link></li>
          ))}
        </ul>
        <ScriptPanel chapter="03" heading="The setter's call" values={values} />
        <ScriptPanel chapter="03" heading="The booking script" values={values} />
        <ScriptPanel chapter="04" heading="One-page call checklist" values={values} />
        <ScriptPanel chapter="05" heading="Objection drill sheet" values={values} />
      </section>
    </>
  );
}
