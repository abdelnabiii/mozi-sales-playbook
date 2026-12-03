import { notFound } from 'next/navigation';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';
import { bootcampOneToOnes, graduationTest } from '@/lib/content-tables';
import { getTimezone, placeholders } from '@/lib/settings';
import { dayKey, formatDate } from '@/lib/time';
import { MEMBER_STATUS_LABELS } from '@/lib/training';
import { chapter09, dailyReadingsMinimum, dayRecords, listMembers, requireCohort, testRecords } from '@/lib/training-data';
import { createSurveyLinkAction, saveGraduationTestAction, setMemberStatusAction } from '../../../actions';

export const metadata = { title: 'Bootcamp member' };

export default async function MemberPage({ params }: { params: Promise<{ id: string; memberId: string }> }) {
  const user = await requireUser();
  const { id, memberId } = await params;
  const cohort = await requireCohort(user, id);
  const member = (await listMembers(cohort.id)).find((m) => String(m.id) === memberId);
  if (!member) notFound();
  const [zone, team, records, tests, minimum] = await Promise.all([getTimezone(), placeholders(), dayRecords([member.id]), testRecords([member.id]), dailyReadingsMinimum()]);
  const test = graduationTest(chapter09());
  const meetings = bootcampOneToOnes(chapter09());
  const today = dayKey(new Date(), zone);
  const values = { ...team, 'REP NAME': member.name };

  return (
    <>
      <PageHeader
        title={member.name}
        description={`${cohort.name}. ${MEMBER_STATUS_LABELS[member.status] ?? member.status}.`}
        actions={<><LinkButton href={`/team/${member.user_id}`}>Rep page</LinkButton><LinkButton href={`/training/${cohort.id}`}>Back to the cohort</LinkButton></>}
      />
      <div className="split">
        <div className="split-main">
          <section aria-labelledby="test-title" data-section="graduation-test">
            <h2 id="test-title" className="section-title">Script graduation test</h2>
            {tests.length === 0 ? (
              <EmptyState title="No attempt recorded yet" />
            ) : (
              <Table head={['Attempt', 'Date', 'Result', 'Lines passed', 'One item to practise', 'Retest', 'Assessor']}>
                {tests.map((t) => (
                  <tr key={t.id} data-attempt={t.attempt}>
                    <td>{t.attempt}</td>
                    <td>{formatDate(`${t.test_date}T12:00:00Z`, 'UTC')}</td>
                    <td>{t.passed ? <Badge tone="good">PASS</Badge> : <Badge tone="bad">FAIL</Badge>}</td>
                    <td className="num">{test.lineKeys.filter((key) => t.results.lines?.[key] === 'pass').length} of {test.lineKeys.length}</td>
                    <td>{t.practise_item}</td>
                    <td>{t.retest_date ? formatDate(`${t.retest_date}T12:00:00Z`, 'UTC') : ''}</td>
                    <td>{t.assessor_name}</td>
                  </tr>
                ))}
              </Table>
            )}
            <h3>Record attempt {tests.length + 1}</h3>
            <ActionForm action={saveGraduationTestAction} submitLabel="Save attempt" name="graduation-test">
              <input type="hidden" name="member_id" value={member.id} />
              <Table head={['Criterion', 'Pass', 'Fail']}>
                {test.criteria.flatMap((criterion) => {
                  const heading = (
                    <>
                      <strong>{criterion.no}. {criterion.title}</strong>
                      {criterion.detail ? <><br /><span className="muted"><Md text={criterion.detail} values={values} /></span></> : null}
                    </>
                  );
                  const radios = (key: string, label: string) =>
                    ['pass', 'fail'].map((value) => (
                      <td key={value}><input type="radio" name={`line_${key}`} value={value} aria-label={`${label}: ${value}`} /></td>
                    ));
                  if (criterion.lines.length === 1) {
                    return [<tr key={criterion.lines[0].key} data-line={criterion.lines[0].key}><td>{heading}</td>{radios(criterion.lines[0].key, criterion.title)}</tr>];
                  }
                  return [
                    <tr key={`head-${criterion.no}`}><td colSpan={3}>{heading}</td></tr>,
                    ...criterion.lines.map((line) => (
                      <tr key={line.key} data-line={line.key}>
                        <td><label htmlFor={`name_${line.key}`}>{line.label}</label> <input id={`name_${line.key}`} name={`name_${line.key}`} maxLength={200} placeholder="Which objection" /></td>
                        {radios(line.key, line.label)}
                      </tr>
                    )),
                  ];
                })}
              </Table>
              <p className="muted">Result: <Md text={test.rule} /> The app works the result out from the lines.</p>
              <div className="form-grid">
                <div className="field"><label htmlFor="test-date">Date</label><input id="test-date" name="test_date" type="date" required defaultValue={today} /></div>
                <div className="field"><label htmlFor="practise-item">If fail, the one item to practise before the retest</label><input id="practise-item" name="practise_item" maxLength={500} /></div>
                <div className="field"><label htmlFor="retest-date">Retest date</label><input id="retest-date" name="retest_date" type="date" /></div>
              </div>
            </ActionForm>
          </section>

          <section aria-labelledby="days-title">
            <h2 id="days-title" className="section-title">Days recorded</h2>
            {records.length === 0 ? (
              <EmptyState title="No days recorded yet">Record a day from the cohort page.</EmptyState>
            ) : (
              <Table head={['Day', 'Attended', 'Script readings', ...meetings.map((m) => m.meeting), 'Exit check', 'Notes']}>
                {records.map((r) => (
                  <tr key={r.day_number} data-day={r.day_number}>
                    <td>{r.day_number}</td>
                    <td>{r.attended === null ? '' : r.attended ? 'Yes' : 'No'}</td>
                    <td className={r.day_number > 0 && minimum !== null && r.script_readings < minimum ? 'num cell-alert' : 'num'}>{r.script_readings}{minimum === null ? '' : ` of ${minimum}`}</td>
                    <td>{r.one_to_one_start ? 'Yes' : 'No'}</td><td>{r.one_to_one_middle ? 'Yes' : 'No'}</td><td>{r.one_to_one_end ? 'Yes' : 'No'}</td>
                    <td>{r.exit_check_passed === null ? '' : r.exit_check_passed ? 'Passed' : 'Not passed'}</td>
                    <td>{r.notes}</td>
                  </tr>
                ))}
              </Table>
            )}
          </section>

          <section aria-labelledby="survey-title" data-section="survey-link">
            <h2 id="survey-title" className="section-title">Day-8 survey</h2>
            {member.survey_submitted_at ? (
              <p className="notice notice-good">Answered on {formatDate(member.survey_submitted_at, zone)}. Read the answers on the cohort&apos;s survey page.</p>
            ) : (
              <>
                <p className="muted">{member.name} can answer on their own bootcamp page once signed in, or through a private link that needs no sign-in.{member.has_survey_link ? ' A link has been created; creating another replaces it.' : ''}</p>
                <ActionForm action={createSurveyLinkAction} submitLabel="Create a private survey link" className="inline-form" name="survey-link">
                  <input type="hidden" name="member_id" value={member.id} />
                  <div className="check">
                    <input type="checkbox" id="email_link" name="email_link" defaultChecked={emailConfigured()} />
                    <label htmlFor="email_link">Email the link to {member.name}</label>
                    <span className="field-hint">{emailConfigured() ? 'The link is also shown here to copy.' : 'Email sending is not configured: nothing will be sent, and the link is shown here to copy.'}</span>
                  </div>
                </ActionForm>
              </>
            )}
          </section>

          <section aria-labelledby="status-title">
            <h2 id="status-title" className="section-title">Status</h2>
            <ActionForm action={setMemberStatusAction} submitLabel="Save status" className="inline-form" name="member-status">
              <input type="hidden" name="member_id" value={member.id} />
              <div className="field">
                <label htmlFor="member-status">Where this member stands</label>
                <select id="member-status" name="status" defaultValue={member.status}>
                  {Object.entries(MEMBER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <p className="field-hint">Day 14: confirm the rep is ready to enter setter gate 1, or extend the bootcamp into a third week. The bootcamp page and its nav link stay while the status is in bootcamp or extended.</p>
              </div>
            </ActionForm>
          </section>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Script graduation test" values={values} open />
          <ScriptPanel chapter="09" heading="Daily script reading" />
          <ScriptPanel chapter="09" heading="Day-8 cohort survey" />
        </aside>
      </div>
    </>
  );
}
