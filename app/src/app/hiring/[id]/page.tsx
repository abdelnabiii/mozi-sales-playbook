import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';
import { cultureQuestions, matchRows, offerChecklist, skillsFailCriteria, skillsScorecard } from '@/lib/content-tables';
import { query, queryOne } from '@/lib/db';
import type { Stage } from '@/lib/hiring';
import { isOpen, matchSummary, SOURCE_MIN_YEARS, nextStage, PIPELINE, ROLE_APPLIED_LABELS, SCORE_MAX, SCORE_MIN, skillsResult, STAGE_LABELS } from '@/lib/hiring';
import { chapter07, getHiringSettings, requireApplicant, sourceOptions } from '@/lib/hiring-data';
import { isExec, ROLE_LABELS } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { formatDate, formatDateTime } from '@/lib/time';
import { addApplicantNoteAction, closeApplicationAction, hireAction, markReadyAction, moveStageAction, saveCultureFormAction, saveOfferAction, saveSkillsScorecardAction, updateApplicantAction } from '../actions';
import { ApplicantFields } from '../ApplicantFields';
import { HiringTabs } from '../HiringTabs';

export const metadata = { title: 'Applicant' };

type Scorecard = { kind: 'skills' | 'culture'; scores: Record<string, unknown>; total: number | null; recommendation: string | null; notes: string | null; reviewer_name: string | null; updated_at: Date };
type EventRow = { id: number; kind: string; from_stage: Stage | null; to_stage: Stage | null; note: string | null; at: Date; user_name: string | null };
type Offer = { items: Record<string, boolean>; start_date: string | null; status: string };

const STAGE_TONE: Partial<Record<Stage, 'good' | 'bad' | 'neutral' | 'accent'>> = { hired: 'good', rejected: 'bad', withdrawn: 'neutral' };
const RECOMMENDATIONS = [['', 'No recommendation yet'], ['advance', 'Take forward'], ['hold', 'Undecided'], ['reject', 'Do not take forward']] as const;
const MET_LABEL = { yes: 'Yes', no: 'No', unknown: 'Not checked yet' } as const;

export default async function ApplicantPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole('manager', 'exec');
  const applicant = await requireApplicant((await params).id);
  const exec = isExec(user);
  const [zone, team, settings, scorecards, events, offer, people, managers, referrer] = await Promise.all([
    getTimezone(),
    placeholders(),
    getHiringSettings(),
    query<Scorecard>(
      `select s.kind, s.scores, s.total, s.recommendation, s.notes, u.name as reviewer_name, s.updated_at
         from applicant_scorecards s left join users u on u.id = s.reviewer_id where s.applicant_id = $1`,
      [applicant.id],
    ),
    query<EventRow>(
      `select e.id, e.kind, e.from_stage, e.to_stage, e.note, e.at, u.name as user_name
         from applicant_events e left join users u on u.id = e.user_id where e.applicant_id = $1 order by e.at, e.id`,
      [applicant.id],
    ),
    queryOne<Offer>(`select items, start_date::text as start_date, status from offers where applicant_id = $1`, [applicant.id]),
    query<{ id: number; name: string }>(`select id, name from users where active order by lower(name)`),
    query<{ id: number; name: string }>(`select id, name from users where active and roles && array['manager', 'exec']::text[] order by lower(name)`),
    applicant.referred_by_user ? queryOne<{ name: string }>(`select name from users where id = $1`, [applicant.referred_by_user]) : null,
  ]);
  const md = chapter07();
  const matches = matchRows(md);
  const sources = sourceOptions();
  const open = isOpen(applicant.stage);
  // The furthest stage reached, so a closed application still shows the forms that were filled.
  const reached = PIPELINE.indexOf(open || applicant.stage === 'hired' ? applicant.stage : (applicant.closed_from ?? 'applied'));
  const at = (stage: Stage) => reached >= PIPELINE.indexOf(stage);
  const next = nextStage(applicant.stage);
  const years = applicant.years_experience === null ? null : Number(applicant.years_experience);
  const summary = matchSummary({ buyer: applicant.buyer_met, process: applicant.process_met, product: applicant.product_met, years }, settings.minYearsExperience);
  const values = { ...team, 'CANDIDATE NAME': applicant.name, 'MANAGER NAME': user.name };

  const skills = scorecards.rows.find((row) => row.kind === 'skills');
  const culture = scorecards.rows.find((row) => row.kind === 'culture');
  const criteria = skillsScorecard(md);
  const failCriteria = skillsFailCriteria(md);
  const saved = (skills?.scores ?? {}) as { scores?: Record<string, number>; fails?: string[]; notes?: Record<string, string> };
  const result = skills ? skillsResult(criteria.map((c) => c.key), saved.scores ?? {}, saved.fails ?? [], settings.skillsPassMark) : null;
  const questions = cultureQuestions(md);
  const cultureSaved = (culture?.scores ?? {}) as { answers?: Record<string, string>; feedback?: string; reaction?: string };
  const offerItems = offerChecklist(md);
  const stageDates: [Stage, Date | null][] = [['applied', applicant.applied_at], ['group_call', applicant.group_call_at], ['skills_call', applicant.skills_call_at], ['culture_call', applicant.culture_call_at], ['offer', applicant.offer_at], ['hired', applicant.hired_at]];

  return (
    <>
      <PageHeader
        title={applicant.name}
        description={`Applied for ${ROLE_APPLIED_LABELS[applicant.role_applied].toLowerCase()} on ${formatDate(applicant.applied_at, zone)}${applicant.via_public_form ? ', through the public form' : ''}.`}
        actions={<LinkButton href="/hiring">Back to the pipeline</LinkButton>}
      />
      <HiringTabs exec={exec} />

      <dl className="facts" aria-label="Applicant">
        <div><dt>Stage</dt><dd><Badge tone={STAGE_TONE[applicant.stage] ?? 'accent'}><span data-testid="applicant-stage">{STAGE_LABELS[applicant.stage]}</span></Badge>{applicant.closed_from ? <span className="muted">from {STAGE_LABELS[applicant.closed_from].toLowerCase()}</span> : null}</dd></div>
        <div><dt>Email</dt><dd>{applicant.email}</dd></div>
        <div><dt>Phone</dt><dd>{applicant.phone ?? <span className="muted">Not given</span>}</dd></div>
        <div><dt>Source</dt><dd>{applicant.source ? sources.find((s) => s.key === applicant.source)?.label : <span className="muted">Not recorded</span>}{referrer ? <span className="muted">referred by {referrer.name}</span> : null}</dd></div>
        <div><dt>60-second video</dt><dd>{applicant.video_url ? <a href={applicant.video_url} rel="noreferrer noopener" target="_blank">Open the video</a> : <Badge tone="warn">Not submitted</Badge>}</dd></div>
        <div><dt>CV</dt><dd>{applicant.cv_url ? <a href={applicant.cv_url} rel="noreferrer noopener" target="_blank">Open the CV</a> : <span className="muted">Not given</span>}</dd></div>
        {applicant.closed_reason ? <div><dt>Reason</dt><dd>{applicant.closed_reason}</dd></div> : null}
        {applicant.stage === 'hired' ? <div><dt>Account</dt><dd>{applicant.user_id ? <Badge tone="good">Invite accepted: account created</Badge> : <Badge tone="accent">Invite not yet accepted</Badge>}</dd></div> : null}
      </dl>

      <div className="split">
        <div className="split-main">
          <section aria-labelledby="matches-title">
            <h2 id="matches-title" className="section-title">Three matches and experience</h2>
            <Table head={['Match', 'Question', "Applicant's answer", 'Found']}>
              {(['buyer', 'process', 'product'] as const).map((key, index) => (
                <tr key={key} data-match={key}>
                  <td>{matches[index]?.match}</td>
                  <td><Md text={matches[index]?.question ?? ''} values={team} /></td>
                  <td>{applicant[`match_${key}`] ?? <span className="muted">No answer</span>}</td>
                  <td>{MET_LABEL[applicant[`${key}_met`]]}</td>
                </tr>
              ))}
              <tr data-match="years">
                <td>{matches[3]?.match}</td>
                <td><Md text={matches[3]?.question ?? ''} values={team} /></td>
                <td>{years === null ? <span className="muted">Not given</span> : `${years} ${years === 1 ? 'year' : 'years'}`}</td>
                <td>{summary.yearsMet === null ? 'Not checked yet' : summary.yearsMet ? 'Yes' : 'No'}</td>
              </tr>
            </Table>
            <p className={summary.meetsRule === false ? 'notice notice-warn' : 'muted'} data-testid="match-summary">
              {summary.matched} of 3 matches found{summary.unknown > 0 ? `, ${summary.unknown} not checked yet` : ''}.{' '}
              {summary.meetsRule === true ? 'Meets the rule: at least two of the three matches, plus the experience.' : summary.meetsRule === false ? 'Does not meet the rule: at least two of the three matches, plus the experience.' : 'The rule is at least two of the three matches, plus the experience.'}
              {summary.meetsRule === true && !summary.buyerMatched ? ' Reached without the buyer match, which the playbook calls the weaker position.' : ''}
              {settings.minYearsExperience === null ? '' : ` Minimum experience: ${settings.minYearsExperience} ${settings.minYearsExperience === 1 ? 'year' : 'years'}${settings.minYearsExperience === SOURCE_MIN_YEARS ? " (source team's figure)" : ''}.`}
            </p>
          </section>

          {open ? (
            <section aria-labelledby="move-title">
              <h2 id="move-title" className="section-title">Move this applicant</h2>
              {next && next !== 'hired' ? (
                <ActionForm action={moveStageAction} submitLabel={`Move to ${STAGE_LABELS[next].toLowerCase()}`} className="inline-form" name="move-stage">
                  <input type="hidden" name="id" value={applicant.id} />
                  <div className="field"><label htmlFor="move-note">Note (optional)</label><input id="move-note" name="note" maxLength={1000} /></div>
                </ActionForm>
              ) : (
                <p className="muted">The offer is the last stage before hiring. Use the offer checklist and the hire step below.</p>
              )}
              <ActionForm action={closeApplicationAction} submitLabel="Close this application" className="inline-form" name="close-application">
                <input type="hidden" name="id" value={applicant.id} />
                <div className="field">
                  <label htmlFor="close-to">Reject or withdraw</label>
                  <select id="close-to" name="to" defaultValue="rejected">
                    <option value="rejected">Rejected by us</option>
                    <option value="withdrawn">Withdrawn by the applicant</option>
                  </select>
                </div>
                <div className="field"><label htmlFor="close-reason">Reason</label><input id="close-reason" name="reason" required maxLength={1000} /></div>
              </ActionForm>
            </section>
          ) : null}

          {at('skills_call') ? (
            <section aria-labelledby="skills-title" data-section="skills">
              <h2 id="skills-title" className="section-title">Skills-call scorecard</h2>
              {result ? (
                <p className="notice" data-testid="skills-total">
                  Total <strong>{result.total}</strong> of {result.max} ({result.scored} of {result.of} criteria scored).{' '}
                  {result.verdict === null ? 'No pass mark is set, so no verdict is given: the playbook says to set the pass mark from your own hires’ results.' : null}
                  {result.verdict === 'pass' ? `At or above the pass mark of ${settings.skillsPassMark}.` : null}
                  {result.verdict === 'fail' ? ((saved.fails ?? []).length > 0 ? 'A fail criterion was recorded.' : `Below the pass mark of ${settings.skillsPassMark}.`) : null}
                  {result.verdict === 'incomplete' ? `Pass mark ${settings.skillsPassMark}: score every criterion before the total is judged.` : null}
                  {skills?.reviewer_name ? ` Saved by ${skills.reviewer_name}, ${formatDateTime(skills.updated_at, zone)}.` : ''}
                </p>
              ) : (
                <p className="muted">Score each criterion from {SCORE_MIN} to {SCORE_MAX}. {settings.skillsPassMark === null ? 'No pass mark is set, so the form shows the total without a verdict.' : `Pass mark: ${settings.skillsPassMark}.`}</p>
              )}
              <ActionForm action={saveSkillsScorecardAction} submitLabel="Save scorecard" name="skills-scorecard">
                <input type="hidden" name="id" value={applicant.id} />
                <Table head={['Criterion', 'What to observe', `Score ${SCORE_MIN} to ${SCORE_MAX}`, 'Notes']}>
                  {criteria.map((c) => (
                    <tr key={c.key} data-criterion={c.key}>
                      <td><label htmlFor={`score_${c.key}`}>{c.criterion}</label></td>
                      <td><Md text={c.observe} values={team} /></td>
                      <td>
                        <select id={`score_${c.key}`} name={`score_${c.key}`} defaultValue={saved.scores?.[c.key] ?? ''} aria-label={`${c.criterion} score`}>
                          <option value="">Not scored</option>
                          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </td>
                      <td><input name={`note_${c.key}`} maxLength={500} defaultValue={saved.notes?.[c.key] ?? ''} aria-label={`${c.criterion} notes`} /></td>
                    </tr>
                  ))}
                </Table>
                <fieldset className="fieldset">
                  <legend>Fail criteria (playbook chapter 07)</legend>
                  {failCriteria.map((f) => (
                    <div className="check" key={f.key}>
                      <input type="checkbox" id={`fail_${f.key}`} name={`fail_${f.key}`} defaultChecked={(saved.fails ?? []).includes(f.key)} />
                      <label htmlFor={`fail_${f.key}`}>{f.title}</label>
                      <span className="field-hint"><Md text={f.text} values={team} /></span>
                    </div>
                  ))}
                </fieldset>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="skills-recommendation">Recommendation</label>
                    <select id="skills-recommendation" name="recommendation" defaultValue={skills?.recommendation ?? ''}>
                      {RECOMMENDATIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                  <div className="field"><label htmlFor="skills-notes">Overall notes</label><textarea id="skills-notes" name="notes" rows={2} maxLength={4000} defaultValue={skills?.notes ?? ''} /></div>
                </div>
              </ActionForm>
            </section>
          ) : null}

          {at('culture_call') ? (
            <section aria-labelledby="culture-title" data-section="culture">
              <h2 id="culture-title" className="section-title">Culture-call form</h2>
              {culture ? <p className="muted" data-testid="culture-saved">Saved by {culture.reviewer_name ?? 'someone who has left'}, {formatDateTime(culture.updated_at, zone)}.</p> : null}
              <ActionForm action={saveCultureFormAction} submitLabel="Save culture-call form" name="culture-form">
                <input type="hidden" name="id" value={applicant.id} />
                {questions.map((q) => (
                  <div className="field" key={q.no}>
                    <label htmlFor={`answer_${q.no}`}>{q.no}. <Md text={q.question} values={team} /></label>
                    <textarea id={`answer_${q.no}`} name={`answer_${q.no}`} rows={2} maxLength={2000} defaultValue={cultureSaved.answers?.[q.no] ?? ''} />
                  </div>
                ))}
                <div className="field"><label htmlFor="culture-feedback">The candid feedback given</label><textarea id="culture-feedback" name="feedback" rows={2} maxLength={2000} defaultValue={cultureSaved.feedback ?? ''} /></div>
                <div className="field"><label htmlFor="culture-reaction">How the candidate reacted</label><textarea id="culture-reaction" name="reaction" rows={2} maxLength={2000} defaultValue={cultureSaved.reaction ?? ''} /></div>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="culture-recommendation">Recommendation</label>
                    <select id="culture-recommendation" name="recommendation" defaultValue={culture?.recommendation ?? ''}>
                      {RECOMMENDATIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
                  <div className="field"><label htmlFor="culture-notes">Other notes</label><textarea id="culture-notes" name="notes" rows={2} maxLength={4000} defaultValue={culture?.notes ?? ''} /></div>
                </div>
              </ActionForm>
            </section>
          ) : null}

          {at('offer') ? (
            <section aria-labelledby="offer-title" data-section="offer">
              <h2 id="offer-title" className="section-title">Offer checklist</h2>
              <ActionForm action={saveOfferAction} submitLabel="Save offer checklist" name="offer-checklist">
                <input type="hidden" name="id" value={applicant.id} />
                <ul className="checklist">
                  {offerItems.map((item) => (
                    <li key={item.key}>
                      <div className="check">
                        <input type="checkbox" id={`item_${item.key}`} name={`item_${item.key}`} defaultChecked={offer?.items?.[item.key] === true} />
                        <label htmlFor={`item_${item.key}`}>{item.item}</label>
                      </div>
                      <p className="checklist-detail muted"><Md text={item.detail} values={team} /></p>
                    </li>
                  ))}
                </ul>
                <div className="form-grid">
                  <div className="field"><label htmlFor="offer-start">Start date</label><input id="offer-start" name="start_date" type="date" defaultValue={offer?.start_date ?? ''} /></div>
                  <div className="field">
                    <label htmlFor="offer-status">Offer status</label>
                    <select id="offer-status" name="status" defaultValue={offer?.status ?? 'draft'}>
                      <option value="draft">Being prepared</option>
                      <option value="made">Made</option>
                      <option value="accepted">Accepted</option>
                      <option value="declined">Declined</option>
                    </select>
                  </div>
                </div>
              </ActionForm>

              <h2 className="section-title">Hire</h2>
              {applicant.stage === 'offer' ? (
                applicant.ready_to_hire_at ? (
                  <p className="notice notice-good" data-testid="ready-to-hire">Marked ready to hire on {formatDate(applicant.ready_to_hire_at, zone)}.</p>
                ) : (
                  <ActionForm action={markReadyAction} submitLabel="Mark ready to hire" className="inline-form" name="mark-ready">
                    <input type="hidden" name="id" value={applicant.id} />
                  </ActionForm>
                )
              ) : (
                <p className="muted">{applicant.stage === 'hired' ? `Hired on ${applicant.hired_at ? formatDate(applicant.hired_at, zone) : ''}.` : 'This application is closed.'}</p>
              )}
              {/* One form for hiring and for a fresh link, kept in the same place so the link it returns stays on screen after the page refreshes. */}
              {exec && (applicant.stage === 'offer' || (applicant.stage === 'hired' && applicant.user_id === null)) ? (
                <ActionForm action={hireAction} submitLabel={applicant.stage === 'offer' ? 'Hire and create the invite' : 'Create a new invite link'} name="hire">
                  <input type="hidden" name="id" value={applicant.id} />
                  <p className="muted">
                    {applicant.stage === 'offer'
                      ? `This creates an invite for ${applicant.email}, exactly as Admin, Users does. ${emailConfigured() ? 'The link is emailed to them, and shown once here to copy.' : 'Email sending is not configured, so no email is sent: copy the link and pass it on.'}`
                      : 'The invite has not been accepted yet. The link is shown only once; creating a new one replaces it.'}
                  </p>
                  <div className="form-grid">
                    <div className="field">
                      <label htmlFor="hire-role">Role</label>
                      <select id="hire-role" name="role" defaultValue={applicant.role_applied}>
                        {(['setter', 'closer', 'manager'] as const).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="hire-manager">Reports to</label>
                      <select id="hire-manager" name="managerId" defaultValue="">
                        <option value="">No manager</option>
                        {managers.rows.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
                      </select>
                    </div>
                  </div>
                </ActionForm>
              ) : applicant.stage === 'offer' ? (
                <p className="muted">Top management completes the hire and creates the invite.</p>
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="history-title">
            <h2 id="history-title" className="section-title">Stage history</h2>
            <Table head={['Stage', 'Reached']}>
              {stageDates.map(([stage, date]) => (
                <tr key={stage}><td>{STAGE_LABELS[stage]}</td><td>{date ? formatDateTime(date, zone) : <span className="muted">Not reached</span>}</td></tr>
              ))}
              {applicant.closed_at ? <tr><td>{STAGE_LABELS[applicant.stage]}</td><td>{formatDateTime(applicant.closed_at, zone)}</td></tr> : null}
            </Table>
            <ol className="timeline" data-testid="applicant-events">
              {events.rows.map((event) => (
                <li key={event.id}>
                  <span className="timeline-when">{formatDateTime(event.at, zone)}</span>{' '}
                  <strong>
                    {event.kind === 'stage' && event.to_stage ? `Moved to ${STAGE_LABELS[event.to_stage].toLowerCase()}` : null}
                    {event.kind === 'created' ? 'Application received' : null}
                    {event.kind === 'note' ? 'Note' : null}
                    {event.kind === 'ready' ? 'Ready to hire' : null}
                    {event.kind === 'hired' ? 'Hired' : null}
                    {event.kind === 'linked' ? 'Account created' : null}
                  </strong>
                  {event.user_name ? <span className="muted"> by {event.user_name}</span> : null}
                  {event.note ? <span className="timeline-detail"> {event.note}</span> : null}
                </li>
              ))}
            </ol>
            <ActionForm action={addApplicantNoteAction} submitLabel="Add note" className="inline-form" name="add-note" small>
              <input type="hidden" name="id" value={applicant.id} />
              <div className="field"><label htmlFor="event-note">Add a note to the history</label><input id="event-note" name="note" maxLength={2000} required /></div>
            </ActionForm>
          </section>

          <details className="panel">
            <summary>Edit details and record the three matches</summary>
            <div className="panel-body">
              <ActionForm action={updateApplicantAction} submitLabel="Save details" name="edit-applicant">
                <input type="hidden" name="id" value={applicant.id} />
                <ApplicantFields applicant={applicant} sources={sources} people={people.rows} matches={matches} values={team} assess />
              </ActionForm>
            </div>
          </details>
        </div>

        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="07" heading="Three matches plus one year" title="Three matches: how to weigh them" open={applicant.stage === 'applied'} />
          {applicant.stage === 'applied' ? <ScriptPanel chapter="07" heading="The 60-second video" /> : null}
          {applicant.stage === 'group_call' ? (
            <>
              <ScriptPanel chapter="07" heading="Agenda" title="Group call: agenda" values={values} open />
              <ScriptPanel chapter="07" heading="Facilitator script skeleton" title="Group call: facilitator script" values={values} open />
              <ScriptPanel chapter="07" heading="The round-robin with interruptions" values={values} />
            </>
          ) : null}
          {applicant.stage === 'skills_call' ? (
            <>
              <ScriptPanel chapter="07" heading="Procedure" title="Skills call: procedure" values={values} open />
              <ScriptPanel chapter="07" heading="Preparation message" values={values} />
              <ScriptPanel chapter="07" heading="Fail criteria" values={values} />
            </>
          ) : null}
          {applicant.stage === 'culture_call' ? (
            <>
              <ScriptPanel chapter="07" heading="The six questions" values={values} open />
              <ScriptPanel chapter="07" heading="The candid feedback moment" values={values} />
              <ScriptPanel chapter="07" heading="Restating the hours" values={values} />
            </>
          ) : null}
          {applicant.stage === 'offer' ? <ScriptPanel chapter="07" heading="Stage 6: offer" values={values} open /> : null}
          <ScriptPanel chapter="07" heading="Three traits, observed during recruitment" />
        </aside>
      </div>
    </>
  );
}
