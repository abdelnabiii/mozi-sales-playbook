import { ActionForm } from '@/components/ActionForm';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { applicationPageOutline, skillsScorecard } from '@/lib/content-tables';
import { SOURCE_MIN_YEARS } from '@/lib/hiring';
import { chapter07, PAGE_TEXT_FIELDS } from '@/lib/hiring-data';
import { getOrigin } from '@/lib/request';
import { getAllSettings, placeholders } from '@/lib/settings';
import { saveHiringSettingsAction } from '../actions';
import { HiringTabs } from '../HiringTabs';

export const metadata = { title: 'Application page and settings' };

export default async function HiringSettingsPage() {
  await requireRole('exec');
  const [raw, team, origin] = await Promise.all([getAllSettings(), placeholders(), getOrigin()]);
  const outline = applicationPageOutline(chapter07());
  const max = skillsScorecard(chapter07()).length * 5;
  return (
    <>
      <PageHeader title="Application page and settings" description="The text above the public application form, and the figures the hiring pages use. Every text field starts empty: while they are empty the public page shows only the form." />
      <HiringTabs current="settings" exec />
      <div className="split">
        <div className="split-main">
          <ActionForm action={saveHiringSettingsAction} submitLabel="Save hiring settings" name="hiring-settings">
            <div className="check">
              <input type="checkbox" id="public_form_enabled" name="public_form_enabled" defaultChecked={raw['hiring.public_form_enabled'] === 'true'} />
              <label htmlFor="public_form_enabled">Public application form is on</label>
              <span className="field-hint">Off by default. When on, anyone with the address {origin}/apply can apply.</span>
            </div>
            <h2 className="section-title">Text above the form</h2>
            <p className="muted">State facts only, and include the hard parts plainly. The guidance beside each field is the playbook&apos;s outline; it is not shown to applicants.</p>
            {PAGE_TEXT_FIELDS.map((f) => {
              const guide = outline.find((row) => row.section === f.outline);
              return (
                <div className="field" key={f.field}>
                  <label htmlFor={f.field}>{f.label}</label>
                  <textarea id={f.field} name={f.field} rows={4} maxLength={4000} defaultValue={raw[f.key] ?? ''} />
                  {guide ? <p className="field-hint">Playbook outline: <Md text={guide.what} values={team} /> <em><Md text={guide.prompt} values={team} /></em></p> : null}
                </div>
              );
            })}
            <h2 className="section-title">Figures</h2>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="skills_pass_mark">Skills-call pass mark (out of {max})</label>
                <input id="skills_pass_mark" name="skills_pass_mark" inputMode="numeric" className="small-input" maxLength={3} defaultValue={raw['hiring.skills_pass_mark'] ?? ''} />
                <p className="field-hint">Empty by default: the playbook gives no pass mark and says to set it from your own hires&apos; results. While empty, the scorecard shows the total with no verdict.</p>
              </div>
              <div className="field">
                <label htmlFor="min_years_experience">Minimum years of selling experience</label>
                <input id="min_years_experience" name="min_years_experience" inputMode="numeric" className="small-input" maxLength={2} defaultValue={raw['hiring.min_years_experience'] ?? ''} />
                <p className="field-hint"><span className="source-figure">Source team&apos;s figure</span> The default of {SOURCE_MIN_YEARS} is the source team&apos;s. Change it, or clear it to leave experience unjudged.</p>
              </div>
            </div>
          </ActionForm>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="07" heading="Stage 2: application page" title="Application page: the playbook's outline" open />
          <ScriptPanel chapter="07" heading="Scorecard" title="Skills-call scorecard" />
        </aside>
      </div>
    </>
  );
}
