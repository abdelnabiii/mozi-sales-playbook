import { Md } from '@/components/Md';
import type { MatchRow } from '@/lib/content-tables';
import { ROLE_APPLIED_LABELS, ROLES_APPLIED } from '@/lib/hiring';
import type { Applicant } from '@/lib/hiring-data';

const MATCH_FIELDS = ['buyer', 'process', 'product'] as const;

/**
 * The fields for an applicant, used to add one by hand and to edit one. The three match questions
 * are the playbook's own (chapter 07). With `assess`, each match also takes the reviewer's finding.
 */
export function ApplicantFields({
  applicant,
  sources,
  people,
  matches,
  values,
  assess = false,
}: {
  applicant?: Applicant;
  sources: { key: string; label: string }[];
  people: { id: number; name: string }[];
  matches: MatchRow[];
  values: Record<string, string>;
  assess?: boolean;
}) {
  const a = applicant;
  return (
    <>
      <div className="form-grid">
        <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" required maxLength={120} defaultValue={a?.name ?? ''} /></div>
        <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" required maxLength={254} defaultValue={a?.email ?? ''} /></div>
        <div className="field"><label htmlFor="phone">Phone</label><input id="phone" name="phone" maxLength={40} defaultValue={a?.phone ?? ''} /></div>
        <div className="field">
          <label htmlFor="role_applied">Role applied for</label>
          <select id="role_applied" name="role_applied" defaultValue={a?.role_applied ?? 'setter'}>
            {ROLES_APPLIED.map((role) => <option key={role} value={role}>{ROLE_APPLIED_LABELS[role]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="source">Source</label>
          <select id="source" name="source" defaultValue={a?.source ?? ''}>
            <option value="">Not recorded</option>
            {sources.map((source) => <option key={source.key} value={source.key}>{source.label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="referred_by_user">Referred by (team member)</label>
          <select id="referred_by_user" name="referred_by_user" defaultValue={a?.referred_by_user ?? ''}>
            <option value="">Nobody</option>
            {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="video_url">60-second video link</label><input id="video_url" name="video_url" type="url" maxLength={2000} defaultValue={a?.video_url ?? ''} /><p className="field-hint">Needed before the group call: videos are screened first.</p></div>
        <div className="field"><label htmlFor="cv_url">CV link</label><input id="cv_url" name="cv_url" type="url" maxLength={2000} defaultValue={a?.cv_url ?? ''} /></div>
        <div className="field"><label htmlFor="years_experience">Years of selling experience</label><input id="years_experience" name="years_experience" inputMode="decimal" className="small-input" maxLength={4} defaultValue={a?.years_experience == null ? '' : String(Number(a.years_experience))} /></div>
      </div>
      {MATCH_FIELDS.map((key, index) => (
        <div className="form-grid" key={key}>
          <div className="field">
            <label htmlFor={`match_${key}`}>{matches[index]?.match ?? key} match: <Md text={matches[index]?.question ?? ''} values={values} /></label>
            <textarea id={`match_${key}`} name={`match_${key}`} rows={2} maxLength={2000} defaultValue={a?.[`match_${key}`] ?? ''} />
          </div>
          {assess ? (
            <div className="field">
              <label htmlFor={`${key}_met`}>{matches[index]?.match ?? key} match found?</label>
              <select id={`${key}_met`} name={`${key}_met`} defaultValue={a?.[`${key}_met`] ?? 'unknown'}>
                <option value="unknown">Not checked yet</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
          ) : null}
        </div>
      ))}
      <div className="field"><label htmlFor="notes">Notes</label><textarea id="notes" name="notes" rows={3} maxLength={4000} defaultValue={a?.notes ?? ''} /></div>
    </>
  );
}
