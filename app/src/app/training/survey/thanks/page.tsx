export const metadata = { title: 'Thank you' };

// Public page shown after the survey is sent through a private link.
export default function SurveyThanksPage() {
  return (
    <>
      <h1>Thank you</h1>
      <p data-testid="survey-thanks">Your answers have been sent to your manager, who will read every one before the next session.</p>
    </>
  );
}
