import { ActionForm } from '@/components/ActionForm';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { surveyBucketRows, surveyQuestions } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { getTimezone } from '@/lib/settings';
import { formatDate } from '@/lib/time';
import { SURVEY_BUCKETS } from '@/lib/training';
import { chapter09, listMembers, requireCohort } from '@/lib/training-data';
import { saveSurveyBucketsAction } from '../../actions';

export const metadata = { title: 'Day-8 survey' };

type Response = { member_id: number; name: string; submitted_at: Date; answer_1: string; answer_2: string; answer_3: string; answer_4: string; answer_5: string };

export default async function CohortSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  // Answers are private: only the cohort's manager (and top management) can open this page.
  const cohort = await requireCohort(user, (await params).id);
  const [zone, members, responses] = await Promise.all([
    getTimezone(),
    listMembers(cohort.id),
    query<Response>(
      `select s.member_id, u.name, s.submitted_at, s.answer_1, s.answer_2, s.answer_3, s.answer_4, s.answer_5
         from cohort_surveys s join cohort_members cm on cm.id = s.member_id join users u on u.id = cm.user_id
        where cm.cohort_id = $1 order by s.submitted_at`,
      [cohort.id],
    ),
  ]);
  const questions = surveyQuestions(chapter09());
  const groups = surveyBucketRows(chapter09());
  const saved = cohort.survey_buckets ?? [];
  const rows = [...saved, ...Array.from({ length: 4 }, () => ({ bucket: '', point: '', action: '' }))].slice(0, 40);
  const answers = (r: Response) => [r.answer_1, r.answer_2, r.answer_3, r.answer_4, r.answer_5];

  return (
    <>
      <PageHeader
        title={`${cohort.name}: day-8 survey`}
        description={`${responses.rows.length} of ${members.length} members have answered. Each answered privately; the answers are shown only here.`}
        actions={<LinkButton href={`/training/${cohort.id}`}>Back to the cohort</LinkButton>}
      />
      <div className="split">
        <div className="split-main">
          <section aria-labelledby="responses-title" data-section="survey-responses">
            <h2 id="responses-title" className="section-title">Responses</h2>
            {responses.rows.length === 0 ? (
              <EmptyState title="No answers yet">Each member answers on their own bootcamp page, or through the private link created on their page here.</EmptyState>
            ) : (
              questions.map((q, i) => (
                <div key={i} data-question={i + 1}>
                  <h3>{i + 1}. {q.group}: <Md text={q.question} /></h3>
                  <Table head={['Member', 'Answer']}>
                    {responses.rows.map((r) => (
                      <tr key={r.member_id}><td>{r.name}</td><td>{answers(r)[i] || <span className="muted">No answer</span>}</td></tr>
                    ))}
                  </Table>
                </div>
              ))
            )}
            {responses.rows.length > 0 ? <p className="muted">Last answer received {formatDate(responses.rows[responses.rows.length - 1].submitted_at, zone)}.</p> : null}
          </section>

          <section aria-labelledby="process-title" data-section="survey-buckets">
            <h2 id="process-title" className="section-title">Processing the answers</h2>
            <Table head={['Group', 'Test', 'Action']}>
              {groups.map((g) => (
                <tr key={g.group}><td>{g.group}</td><td><Md text={g.test} /></td><td><Md text={g.action} /></td></tr>
              ))}
            </Table>
            <p className="muted">Sort each point into one of the three groups by hand. The source gives no rule for a point two or three reps raise: set your own.</p>
            <ActionForm action={saveSurveyBucketsAction} submitLabel="Save the sorting" name="survey-buckets">
              <input type="hidden" name="cohort_id" value={cohort.id} />
              <Table head={['Point raised', 'Group', 'What will be done']}>
                {rows.map((row, i) => (
                  <tr key={i} data-bucket-row={i}>
                    <td><input name={`point_${i}`} maxLength={1000} defaultValue={row.point} aria-label={`Point ${i + 1}`} /></td>
                    <td>
                      <select name={`bucket_${i}`} defaultValue={row.bucket} aria-label={`Group for point ${i + 1}`}>
                        <option value="">Choose</option>
                        {SURVEY_BUCKETS.map((bucket, b) => <option key={bucket} value={bucket}>{groups[b]?.group ?? bucket}</option>)}
                      </select>
                    </td>
                    <td><input name={`action_${i}`} maxLength={1000} defaultValue={row.action} aria-label={`Action for point ${i + 1}`} /></td>
                  </tr>
                ))}
              </Table>
            </ActionForm>
          </section>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="Processing the answers" open />
          <ScriptPanel chapter="09" heading="The message" title="The survey message" />
          <ScriptPanel chapter="09" heading="Why day 8, and why private" />
        </aside>
      </div>
    </>
  );
}
