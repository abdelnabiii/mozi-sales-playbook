import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { hiringBudgetIllustration } from '@/lib/content-tables';
import { chapterMarkdown } from '@/lib/team-data';
import { CompanyTabs } from '../CompanyTabs';
import { HiringBudgetCalculator } from './HiringBudgetCalculator';

export const metadata = { title: 'Hiring budget' };

export default async function HiringBudgetPage() {
  await requireRole('exec');
  return (
    <>
      <PageHeader title="Hiring budget" description="The most that may be spent to acquire one hire: a 3 to 1 return, a one-year horizon, with the hires who do not work out counted. Top management only." />
      <CompanyTabs current="hiring-budget" />
      <div className="split">
        <div className="split-main">
          <HiringBudgetCalculator illustration={hiringBudgetIllustration(chapterMarkdown('07'))} />
          <p className="notice notice-warn" data-testid="ceiling-note">
            The result is a ceiling, not a target. Most hires will cost far less. Use it to judge how large a referral bonus or a recruiter fee can be while still being a good trade.
          </p>
          <p className="muted">The figures are worked out on this page and are not stored.</p>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="07" heading="Hiring budget" open />
          <ScriptPanel chapter="07" heading="Referral bonuses" />
          <ScriptPanel chapter="07" heading="Recruiters" />
        </aside>
      </div>
    </>
  );
}
