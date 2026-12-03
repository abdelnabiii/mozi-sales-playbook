import { ActionForm } from '@/components/ActionForm';
import { getFormTokenKey } from '@/lib/form-key';
import { signFormToken } from '@/lib/form-token';
import { ROLE_APPLIED_LABELS, ROLES_APPLIED } from '@/lib/hiring';
import { getHiringSettings, PAGE_TEXT_FIELDS, sourceOptions } from '@/lib/hiring-data';
import { getAllSettings } from '@/lib/settings';
import { applyAction } from './actions';

export const metadata = { title: 'Apply' };
export const dynamic = 'force-dynamic';

// Public page: no session. It shows only the text top management wrote for it and the form.
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const [settings, raw, params] = await Promise.all([getHiringSettings(), getAllSettings(), searchParams]);
  if (!settings.publicFormEnabled) {
    return (
      <>
        <h1>Applications are not open</h1>
        <p className="muted">This form is switched off at the moment.</p>
      </>
    );
  }
  if (params.sent === '1') {
    return (
      <>
        <h1>Thank you</h1>
        <p data-testid="apply-thanks">Your application has been received. We watch every video before inviting anyone to the next step, and we will be in touch by message.</p>
      </>
    );
  }
  const company = (raw['placeholder.COMPANY'] ?? '').trim();
  // Signed with a key that never leaves the server; the token itself carries only the time this page was rendered.
  const formToken = signFormToken(await getFormTokenKey(), 'apply');
  const sections = PAGE_TEXT_FIELDS.map((f) => ({ ...f, text: settings.page[f.field] })).filter((s) => s.text !== '');
  return (
    <>
      <h1>{company ? `Apply to join the sales team at ${company}` : 'Apply to join the sales team'}</h1>
      {sections.map((section) => (
        <section key={section.field} data-page-section={section.field}>
          <h2>{section.label}</h2>
          {section.text.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </section>
      ))}
      <ActionForm action={applyAction} submitLabel="Send application" className="form" name="apply">
        <input type="hidden" name="form_token" value={formToken} />
        <div className="field"><label htmlFor="name">Your name</label><input id="name" name="name" required maxLength={120} autoComplete="name" /></div>
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required maxLength={254} autoComplete="email" /></div>
        <div className="field"><label htmlFor="phone">Phone</label><input id="phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" /></div>
        <div className="field">
          <label htmlFor="role_applied">Role you are applying for</label>
          <select id="role_applied" name="role_applied" defaultValue="setter" required>
            {ROLES_APPLIED.map((role) => <option key={role} value={role}>{ROLE_APPLIED_LABELS[role]}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="years_experience">Years of selling experience</label><input id="years_experience" name="years_experience" inputMode="decimal" required maxLength={4} /></div>
        <div className="field"><label htmlFor="match_buyer">Buyers: who have you sold to?</label><textarea id="match_buyer" name="match_buyer" rows={3} required maxLength={2000} /></div>
        <div className="field"><label htmlFor="match_process">Sales process: how did you sell? Say how many deals you closed in a typical week or month, and whether the leads were warm or cold.</label><textarea id="match_process" name="match_process" rows={3} required maxLength={2000} /></div>
        <div className="field"><label htmlFor="match_product">Products: what have you sold?</label><textarea id="match_product" name="match_product" rows={3} required maxLength={2000} /></div>
        <div className="field">
          <label htmlFor="video_url">Link to a 60-second video of yourself (required)</label>
          <input id="video_url" name="video_url" type="url" required maxLength={2000} placeholder="https://" />
          <p className="field-hint">Record 60 seconds on who you are and why you want this job, upload it anywhere that gives you a link, and paste the link here. Applications without a video are not considered.</p>
        </div>
        <div className="field"><label htmlFor="cv_url">Link to your CV</label><input id="cv_url" name="cv_url" type="url" maxLength={2000} placeholder="https://" /></div>
        <div className="field">
          <label htmlFor="source">How did you hear about this role?</label>
          <select id="source" name="source" defaultValue="">
            <option value="">Choose</option>
            {sourceOptions().map((source) => <option key={source.key} value={source.key}>{source.label}</option>)}
          </select>
        </div>
        {/* Honeypot: hidden from people and from assistive technology; a bot that fills it is ignored. */}
        <div className="hp" aria-hidden="true">
          <label htmlFor="website">Leave this field empty</label>
          <input id="website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
      </ActionForm>
    </>
  );
}
