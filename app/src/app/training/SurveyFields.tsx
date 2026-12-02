import { Md } from '@/components/Md';

/** The five survey questions as text areas. The wording is the playbook's (chapter 09, "The five questions"). */
export function SurveyFields({ questions }: { questions: { group: string; question: string }[] }) {
  return (
    <>
      {questions.map((q, i) => (
        <div className="field" key={i}>
          <label htmlFor={`answer_${i + 1}`}>{i + 1}. {q.group}: <Md text={q.question} /></label>
          <textarea id={`answer_${i + 1}`} name={`answer_${i + 1}`} rows={3} maxLength={2000} />
        </div>
      ))}
    </>
  );
}
