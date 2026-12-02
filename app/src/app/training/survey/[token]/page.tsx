import { ActionForm } from '@/components/ActionForm';
import { hashToken } from '@/lib/auth';
import { surveyQuestions } from '@/lib/content-tables';
import { queryOne } from '@/lib/db';
import { chapter09 } from '@/lib/training-data';
import { submitSurveyByTokenAction } from '../../actions';
import { SurveyFields } from '../../SurveyFields';

export const metadata = { title: 'Week-one survey' };
export const dynamic = 'force-dynamic';

// Public page: the token in the address is the credential. It shows the five questions and nothing
// about the cohort, the member or anyone else.
export default async function SurveyTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid =
    token.length >= 20 && token.length <= 200
      ? await queryOne(
          `select 1 from cohort_members cm where cm.survey_token_hash = $1 and not exists (select 1 from cohort_surveys s where s.member_id = cm.id)`,
          [hashToken(token)],
        )
      : null;
  if (!valid) {
    return (
      <>
        <h1>This survey link is not valid</h1>
        <p className="muted">It may have been used already or replaced. Ask your manager for a new one.</p>
      </>
    );
  }
  return (
    <>
      <h1>Week-one survey</h1>
      <p className="muted">Five questions about your first week. Your answers go to your manager only and are not shown to the rest of your cohort. Short answers are fine. Please do not compare answers with the others first.</p>
      <ActionForm action={submitSurveyByTokenAction} submitLabel="Send my answers" className="form" name="survey">
        <input type="hidden" name="token" value={token} />
        <SurveyFields questions={surveyQuestions(chapter09())} />
      </ActionForm>
    </>
  );
}
