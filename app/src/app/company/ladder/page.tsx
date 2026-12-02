import { ActionForm } from '@/components/ActionForm';
import { LinkButton } from '@/components/Button';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import type { LadderStep } from '@/lib/ladder';
import { MAX_STEPS } from '@/lib/ladder';
import { ladderChecks, ladderRows } from '@/lib/pay-content';
import { getAllSettings } from '@/lib/settings';
import { chapterMarkdown } from '@/lib/team-data';
import { CompanyTabs } from '../CompanyTabs';
import { saveLadderAction } from './actions';

export const metadata = { title: 'Career ladder' };

const plain = (text: string) => text.replace(/`/g, '');
/** A playbook cell that is only a blank to set ("[TARGET] or none") starts empty in the editor. */
const startText = (text: string) => (/\[TARGET\]/.test(text) && text.replace(/`?\[TARGET\]`?( or none)?/, '').trim() === '' ? '' : plain(text));

export default async function LadderEditorPage() {
  await requireRole('exec');
  const chapter08 = chapterMarkdown('08');
  const [saved, raw] = await Promise.all([query<LadderStep>(`select id, position, title, track, how_reached, threshold, perk, pay_change_note from ladder_steps order by position`), getAllSettings()]);
  const fromPlaybook = saved.rows.length === 0;
  // Until a ladder is saved, the editor starts from the playbook's six titles, with every threshold empty.
  const steps = fromPlaybook
    ? ladderRows(chapter08).map((row) => ({ title: row.title, track: /closer/i.test(row.title) ? 'closer' : 'setter', how_reached: startText(row.howReached), threshold: '', perk: startText(row.perk), pay_change_note: startText(row.payChange) }))
    : saved.rows.map((row) => ({ title: row.title, track: row.track, how_reached: row.how_reached ?? '', threshold: row.threshold === null ? '' : String(row.threshold), perk: row.perk ?? '', pay_change_note: row.pay_change_note ?? '' }));
  const rows = [...steps, ...Array.from({ length: Math.min(2, MAX_STEPS - steps.length) }, () => ({ title: '', track: 'setter', how_reached: '', threshold: '', perk: '', pay_change_note: '' }))];
  const checks = ladderChecks(chapter08);
  let answers: string[] = [];
  try {
    const parsed: unknown = JSON.parse(raw['ladder.checks'] || '[]');
    if (Array.isArray(parsed)) answers = parsed.map(String);
  } catch {
    answers = [];
  }

  return (
    <>
      <PageHeader
        title="Career ladder"
        description="The steps, what reaches each one, the lifetime-volume threshold, the perk and the pay change. Everyone signed in can read the ladder at /ladder, without the pay notes."
        actions={<LinkButton href="/ladder">See the ladder as the team sees it</LinkButton>}
      />
      <CompanyTabs current="ladder" />
      <div className="split">
        <div className="split-main">
          {fromPlaybook ? <p className="notice" data-testid="ladder-unsaved">Nothing is saved yet. The rows below start from the playbook&apos;s six titles; every threshold is empty for you to set. The team sees no ladder until you save.</p> : null}
          <ActionForm action={saveLadderAction} submitLabel="Save ladder" name="ladder">
            {rows.map((step, i) => (
              <fieldset className="fieldset" key={i} data-step={i + 1}>
                <legend>Step {i + 1}{step.title === '' ? ' (new: leave the title empty to skip)' : ''}</legend>
                <div className="form-grid">
                  <div className="field"><label htmlFor={`title_${i}`}>Title</label><input id={`title_${i}`} name={`title_${i}`} maxLength={120} defaultValue={step.title} /></div>
                  <div className="field">
                    <label htmlFor={`track_${i}`}>Threshold counts</label>
                    <select id={`track_${i}`} name={`track_${i}`} defaultValue={step.track}>
                      <option value="setter">Lifetime closed sales from own appointments (setter)</option>
                      <option value="closer">Lifetime closed sales (closer)</option>
                    </select>
                  </div>
                  <div className="field"><label htmlFor={`how_reached_${i}`}>How reached</label><input id={`how_reached_${i}`} name={`how_reached_${i}`} maxLength={600} defaultValue={step.how_reached} /></div>
                  <div className="field"><label htmlFor={`threshold_${i}`}>Lifetime-volume threshold</label><input id={`threshold_${i}`} name={`threshold_${i}`} inputMode="numeric" className="small-input" maxLength={7} defaultValue={step.threshold} /><p className="field-hint">Empty until you set it. A cumulative number of closed sales, not a length of service.</p></div>
                  <div className="field"><label htmlFor={`perk_${i}`}>Perk</label><input id={`perk_${i}`} name={`perk_${i}`} maxLength={600} defaultValue={step.perk} /></div>
                  <div className="field"><label htmlFor={`pay_change_note_${i}`}>Pay change note (top management only)</label><input id={`pay_change_note_${i}`} name={`pay_change_note_${i}`} maxLength={600} defaultValue={step.pay_change_note} /></div>
                </div>
              </fieldset>
            ))}
            <h2 className="section-title">Checks</h2>
            <p className="muted">The checks from the playbook&apos;s ladder design worksheet. Answer each yes or no.</p>
            <ul className="checklist">
              {checks.map((check, i) => (
                <li key={i} data-check={i}>
                  <div className="field">
                    <label htmlFor={`check_${i}`}><Md text={check} /></label>
                    <select id={`check_${i}`} name={`check_${i}`} className="small-input" defaultValue={answers[i] ?? ''}>
                      <option value="">Not answered</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  </div>
                </li>
              ))}
            </ul>
          </ActionForm>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="08" heading="Career ladder" open />
          <ScriptPanel chapter="08" heading="Ladder design worksheet" />
          <ScriptPanel chapter="08" heading="Perks" />
          <ScriptPanel chapter="08" heading="Paths after the top step" />
        </aside>
      </div>
    </>
  );
}
