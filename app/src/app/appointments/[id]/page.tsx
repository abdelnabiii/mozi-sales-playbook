import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AuditHistory } from '@/components/AuditHistory';
import { Badge, TestBadge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { CallNoteForm } from '@/components/CallNoteForm';
import { DueMessages } from '@/components/DueMessages';
import { ObjectionPicker } from '@/components/ObjectionPicker';
import { PageHeader } from '@/components/PageHeader';
import { ReferralAskForm, ReferredLeadForm } from '@/components/ReferralForms';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Timeline } from '@/components/Timeline';
import type { AppointmentStatus, Outcome } from '@/lib/appointments';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_TONES,
  BOOKED_BY_LABELS,
  canActOnAppointment,
  KIND_LABELS,
  OUTCOME_TAG_LABELS,
} from '@/lib/appointments';
import { listAudit } from '@/lib/audit';
import { requireUser } from '@/lib/auth';
import { QUALIFICATION_TESTS, TEST_LABELS } from '@/lib/booking';
import { loadLeadSequence, loadTimeline, requireAppointment } from '@/lib/closer-data';
import { canCorrectCall, canReverseOptOut, CORRECTION_WINDOW_HOURS } from '@/lib/corrections';
import { query } from '@/lib/db';
import { getLead, getQualification, listCallNotes } from '@/lib/lead-data';
import { hasRole } from '@/lib/roles';
import { formatDate, formatDateTime, formatTime } from '@/lib/time';
import { CallRecordForm, ConfirmForm, CorrectionForm, OutcomeForm, StatusForms } from './AppointmentForms';

export const metadata = { title: 'Call screen' };

// The five specific objections in chapter 05, each by its section heading. Money has two sections.
const OBJECTIONS = [
  { key: 'time', label: 'Time', headings: ['Time'] },
  { key: 'money', label: 'Money', headings: ['Money: the buyer has the money', 'Money: the buyer truly does not have it'] },
  { key: 'decision_maker', label: 'Decision maker', headings: ['Decision maker'] },
  { key: 'fit', label: 'Fit or preference', headings: ['Fit or preference'] },
  { key: 'stalling', label: 'Stalling', headings: ['Stalling'] },
];

export default async function AppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const appointment = await requireAppointment(user, id);
  const lead = await getLead(appointment.lead_id);
  if (!lead) notFound();

  const canAct = canActOnAppointment(user, appointment);
  const now = new Date();
  const [sequence, qualification, notes, asks, referred, sale, history] = await Promise.all([
    loadLeadSequence(lead, now),
    getQualification(lead.id),
    listCallNotes(lead.id),
    query<{ id: number; on_call: boolean; asked_at: Date; names_received: number }>(
      `select id, on_call, asked_at, names_received from referral_asks where customer_lead_id = $1 order by asked_at desc`,
      [lead.id],
    ),
    query<{ id: number; name: string }>(`select id, name from leads where referred_by_lead_id = $1 order by id desc`, [lead.id]),
    query<{ amount: string | null; self_generated: boolean }>(`select amount, self_generated from sales where appointment_id = $1`, [appointment.id]),
    listAudit('appointment', appointment.id),
  ]);
  const correction = canCorrectCall(user, appointment, now);
  const zone = sequence.zone;
  const timeline = await loadTimeline(lead, zone);

  const optedOut = lead.do_not_contact || lead.status === 'opted_out';
  const scheduled = appointment.status === 'scheduled';
  const held = appointment.status === 'held';
  const dueHere = sequence.appointment?.id === appointment.id;

  // The note for this call if there is one; otherwise the setter's note, which saving here
  // ties to this call; otherwise the last call's note as a starting point for a new one.
  const own = notes.find((note) => note.appointment_id === appointment.id);
  const untied = notes.find((note) => note.appointment_id === null);
  const latest = notes[0];
  const noteForForm = own ?? untied ?? (latest ? { ...latest, id: null } : undefined);
  const noteSaved = Boolean(own);

  const values = {
    BUYER: lead.name,
    'CLOSER NAME': appointment.closer_name ?? user.name,
    'REP NAME': appointment.setter_name ?? undefined,
    TIME: formatTime(appointment.scheduled_at, zone),
    DAY: formatDate(appointment.scheduled_at, zone),
  };
  const firstCallPending = scheduled && appointment.kind === 'first';

  return (
    <>
      <PageHeader
        title={`Call with ${lead.name}`}
        description={[lead.company, lead.phone, lead.email].filter(Boolean).join(' · ') || 'No contact details'}
        actions={
          <>
            {hasRole(user, 'closer', 'manager', 'exec') ? <LinkButton href="/closer">Closer list</LinkButton> : null}
            <LinkButton href={`/leads/${lead.id}`}>Open lead</LinkButton>
          </>
        }
      />

      <dl className="facts" data-testid="appointment-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={APPOINTMENT_STATUS_TONES[appointment.status as AppointmentStatus] ?? 'neutral'}>
              {APPOINTMENT_STATUS_LABELS[appointment.status as AppointmentStatus] ?? appointment.status}
            </Badge>
            {scheduled ? <Badge tone={appointment.confirmed_at ? 'good' : 'neutral'}>{appointment.confirmed_at ? 'Confirmed' : 'Not confirmed'}</Badge> : null}
            {lead.is_test ? <TestBadge /> : null}
          </dd>
        </div>
        <div>
          <dt>Outcome</dt>
          <dd data-testid="outcome">
            {appointment.outcome ? OUTCOME_TAG_LABELS[appointment.outcome as Outcome] : <span className="muted">Not recorded</span>}
          </dd>
        </div>
        <div>
          <dt>{KIND_LABELS[appointment.kind] ?? appointment.kind}</dt>
          <dd>
            {formatDateTime(appointment.scheduled_at, zone)} <span className="muted">({zone})</span>
          </dd>
        </div>
        <div>
          <dt>Booked by</dt>
          <dd>{BOOKED_BY_LABELS[appointment.booked_by] ?? appointment.booked_by}</dd>
        </div>
        <div>
          <dt>Closer</dt>
          <dd>{appointment.closer_name ?? <span className="muted">None</span>}</dd>
        </div>
        <div>
          <dt>Setter</dt>
          <dd>{appointment.setter_name ?? <span className="muted">None</span>}</dd>
        </div>
        <div>
          <dt>Decision makers</dt>
          <dd>{appointment.decision_makers_confirmed ? 'Confirmed to attend' : <span className="muted">Not confirmed</span>}</dd>
        </div>
      </dl>

      {optedOut ? (
        <p className="notice notice-bad" role="status">
          This lead has opted out and must not be contacted.
        </p>
      ) : null}
      {!canAct ? <p className="muted">You can read this call and complete its note. Only the closer, their manager or top management records what happened.</p> : null}

      <div className="split">
        <div className="split-main">
          {dueHere && !optedOut ? (
            <section id="due" aria-labelledby="due-title">
              <h2 id="due-title" className="section-title">
                Due now
              </h2>
              <DueMessages leadId={lead.id} status={sequence.status} values={values} canMark={canAct} />
              {firstCallPending ? (
                <ScriptPanel chapter="06" heading="Wordings for the ask" title="Pull forward: wordings for the ask" values={values} open={sequence.status.callNow} />
              ) : null}
            </section>
          ) : null}

          <section id="note" aria-labelledby="note-title">
            <h2 id="note-title" className="section-title">
              Call note
            </h2>
            <p className="muted" data-testid="note-state">
              {own
                ? `Saved for this call${own.author_name ? `; first written by ${own.author_name}` : ''}. Update it with anything new.`
                : untied
                  ? `Written by ${untied.author_name ?? 'the setter'} on ${formatDateTime(untied.created_at, zone)}. Fill the gaps and save it for this call.`
                  : latest
                    ? 'Carried over from the last call. Update it and save it for this call.'
                    : 'No note yet. Write it straight after the call.'}
            </p>
            <CallNoteForm
              key={noteForForm?.id ?? 'new'}
              leadId={lead.id}
              appointmentId={appointment.id}
              note={noteForForm}
              idPrefix="call-note"
              submitLabel={own ? 'Update call note' : 'Save call note for this call'}
            />
          </section>

          <section id="qualification" aria-labelledby="qualification-title">
            <h2 id="qualification-title" className="section-title">
              Qualification
            </h2>
            <p className="row" data-testid="qualification-summary">
              {QUALIFICATION_TESTS.map((test) => {
                const value = qualification?.[test] ?? 'unknown';
                return (
                  <Badge key={test} tone={value === 'yes' ? 'good' : value === 'no' ? 'bad' : 'neutral'}>
                    {TEST_LABELS[test]}: {value}
                  </Badge>
                );
              })}
            </p>
            {qualification?.deal_breaker ? <p>Deal breaker: {qualification.deal_breaker}</p> : null}
            {qualification?.notes ? <p className="muted">{qualification.notes}</p> : null}
            {!qualification ? <p className="muted">Nothing recorded yet.</p> : null}
          </section>

          {canAct && scheduled && !optedOut ? (
            <section id="actions" aria-labelledby="actions-title">
              <h2 id="actions-title" className="section-title">
                What happened
              </h2>
              {appointment.confirmed_at ? (
                <p className="muted">Confirmed on {formatDateTime(appointment.confirmed_at, zone)}.</p>
              ) : (
                <ConfirmForm appointmentId={appointment.id} />
              )}
              <StatusForms appointmentId={appointment.id} />
            </section>
          ) : null}

          {held ? (
            <section id="outcome" aria-labelledby="outcome-title">
              <h2 id="outcome-title" className="section-title">
                Outcome
              </h2>
              {appointment.outcome ? (
                <>
                  <p className="notice notice-good" role="status">
                    Outcome: {OUTCOME_TAG_LABELS[appointment.outcome as Outcome]}
                    {appointment.outcome_at ? `, recorded ${formatDateTime(appointment.outcome_at, zone)}` : ''}.
                    {sale.rows[0] ? ` Sale: ${sale.rows[0].amount ?? 'amount not recorded'}${sale.rows[0].self_generated ? ', self-generated' : ''}.` : ''}
                  </p>
                  {appointment.recording_url ? (
                    <p>
                      <a href={appointment.recording_url} rel="noreferrer noopener" target="_blank">
                        Call recording
                      </a>
                    </p>
                  ) : null}
                  {canAct ? <CallRecordForm appointmentId={appointment.id} offerMade={Boolean(appointment.offer_made)} recordingUrl={appointment.recording_url} /> : null}
                </>
              ) : canAct && !optedOut ? (
                <OutcomeForm
                  appointmentId={appointment.id}
                  zone={zone}
                  selfGeneratedDefault={appointment.booked_by === 'closer'}
                  noteSaved={noteSaved}
                  nextMeetingScript={
                    <>
                      <ScriptPanel chapter="04" heading="The either/or rule" title="Offer two times: the either/or rule" values={values} open />
                      <ScriptPanel chapter="04" heading="Example exchange" title="Booking the next meeting: example exchange" values={values} />
                    </>
                  }
                />
              ) : (
                <p className="muted">No outcome recorded yet.</p>
              )}
            </section>
          ) : null}

          {appointment.outcome === 'closed' && lead.status === 'won' ? (
            <section id="referral" aria-labelledby="referral-title">
              <h2 id="referral-title" className="section-title">
                Referral ask
              </h2>
              {asks.rows.length === 0 ? (
                <p className="notice notice-warn" role="status" data-testid="referral-prompt">
                  Ask for the referral now, while the buyer is still on the call. Then log it here, even if they gave no name.
                </p>
              ) : (
                <ul data-testid="referral-asks">
                  {asks.rows.map((ask) => (
                    <li key={ask.id}>
                      Asked {ask.on_call ? 'on the call' : 'in follow-up'} on {formatDateTime(ask.asked_at, zone)}: {ask.names_received}{' '}
                      {ask.names_received === 1 ? 'name' : 'names'} received
                    </li>
                  ))}
                </ul>
              )}
              {canAct ? (
                <>
                  <ReferralAskForm leadId={lead.id} appointmentId={appointment.id} onCall />
                  <h3>Add each referred person</h3>
                  <ReferredLeadForm customerLeadId={lead.id} appointmentId={appointment.id} />
                </>
              ) : null}
              {referred.rows.length > 0 ? (
                <ul data-testid="referred-leads">
                  {referred.rows.map((person) => (
                    <li key={person.id}>
                      <Link href={`/leads/${person.id}`}>{person.name}</Link> <span className="muted">referral lead</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {!scheduled && (correction.ok || canAct || history.length > 0) ? (
            <section id="correct" aria-labelledby="correct-title">
              <h2 id="correct-title" className="section-title">
                Correct this outcome
              </h2>
              {correction.ok ? (
                <details className="panel" data-testid="correction-panel">
                  <summary>Correct this outcome</summary>
                  <div className="panel-body">
                    <p className="muted">
                      {correction.role === 'closer'
                        ? `You can correct this call for ${CORRECTION_WINDOW_HOURS} hours after recording it; after that your manager or top management can.`
                        : "As the closer's manager or top management you can correct this call at any time."}{' '}
                      The linked sale, follow-up, opt-out and lead status are kept in step, and the correction is kept in the history.
                    </p>
                    <CorrectionForm
                      appointmentId={appointment.id}
                      zone={zone}
                      current={{ status: appointment.status as AppointmentStatus, outcome: (appointment.outcome as Outcome | null) ?? null }}
                      selfGeneratedDefault={appointment.booked_by === 'closer'}
                      canReverseOptOut={canReverseOptOut(user)}
                    />
                  </div>
                </details>
              ) : canAct ? (
                <p className="muted" data-testid="correction-closed">
                  {correction.reason}
                </p>
              ) : null}
              <h3>Correction history</h3>
              <AuditHistory rows={history} zone={zone} empty="No corrections have been made to this call." />
            </section>
          ) : null}

          <section id="timeline" aria-labelledby="timeline-title">
            <h2 id="timeline-title" className="section-title">
              Contact timeline
            </h2>
            <Timeline items={timeline} zone={zone} />
          </section>
        </div>

        <aside className="split-side" aria-label="Playbook scripts">
          <ScriptPanel chapter="06" heading="The six-line note" values={values} enforceChapterAccess={false} />
          <ScriptPanel chapter="04" heading="Stage 1: introduction" title="1. Introduction" values={values} />
          <ScriptPanel chapter="04" heading="Stage 2: discovery" title="2. Discovery" values={values} />
          <ScriptPanel chapter="04" heading="Stage 3: pitch" title="3. Pitch" values={values} />
          <ScriptPanel chapter="04" heading="Stage 4: the ask" title="4. The ask" values={values} />
          {hasRole(user, 'closer', 'manager', 'exec') ? (
            <details className="script-panel" data-panel="objections">
              <summary>
                <span>Objection library</span>
                <span className="script-panel-source">Playbook 05</span>
              </summary>
              <div className="script-panel-nested">
                <ScriptPanel chapter="05" heading="The first loop: confirm value" values={values} />
                <ScriptPanel chapter="05" heading="The bridge: acknowledge, associate, ask" values={values} />
                <ScriptPanel chapter="05" heading="Universal response library" title="Universal responses" values={values} />
                <ObjectionPicker
                  options={OBJECTIONS.map((objection) => ({
                    key: objection.key,
                    label: objection.label,
                    content: objection.headings.map((heading) => <ScriptPanel key={heading} chapter="05" heading={heading} values={values} open />),
                  }))}
                />
              </div>
            </details>
          ) : null}
          <ScriptPanel chapter="04" heading="After a yes: the referral ask on the call" title="Referral ask" values={values} />
          <ScriptPanel chapter="04" heading="After anything else: booking the next meeting on the call" title="Booking the next meeting" values={values} />
        </aside>
      </div>
    </>
  );
}
