import Link from 'next/link';
import { AuditHistory } from '@/components/AuditHistory';
import { Badge, TestBadge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { CallNoteForm } from '@/components/CallNoteForm';
import { DueMessages } from '@/components/DueMessages';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ReferralAskForm, ReferredLeadForm } from '@/components/ReferralForms';
import { ScriptPanel } from '@/components/ScriptPanel';
import { listAudit } from '@/lib/audit';
import { requireUser } from '@/lib/auth';
import { TEST_LABELS, QUALIFICATION_TESTS } from '@/lib/booking';
import { cadenceStatus } from '@/lib/cadence';
import { CALL_NOTE_LINES } from '@/lib/call-notes';
import { loadLeadSequence } from '@/lib/closer-data';
import { query } from '@/lib/db';
import { getQualification, listAppointments, listCallNotes, listPeople, requireLead, testsOf } from '@/lib/lead-data';
import type { AttemptChannel, AttemptOutcome, LeadSource, LeadStatus } from '@/lib/leads';
import { CHANNEL_LABELS, MANUAL_STATUSES, OUTCOME_LABELS, SOURCE_LABELS, STATUS_LABELS, STATUS_TONES, TIER_FIELD_LABEL, tierLabel } from '@/lib/leads';
import { blockingCap } from '@/lib/ramp';
import { loadCapState } from '@/lib/ramp-caps';
import { canSee, hasRole, isLeader, isRep } from '@/lib/roles';
import { getCadence, getNumber, getTimezone } from '@/lib/settings';
import { getMessageTemplate, HANDOVER_KEY, templateTitle } from '@/lib/templates';
import { formatDate, formatDateTime, formatTime } from '@/lib/time';
import { AttemptForm, BookingForm, DetailsForm, MarkSentForm, OptOutForm, QualificationForm, ReverseOptOutForm, TestLeadForm } from './LeadForms';

export const metadata = { title: 'Lead' };

type AttemptRow = {
  id: number;
  channel: string;
  outcome: string;
  duration_seconds: number | null;
  note: string | null;
  at: Date;
  user_name: string | null;
};
type MessageRow = { id: number; template_key: string; appointment_id: number | null; sent_at: Date; user_name: string | null };
type TimelineItem = { key: string; at: Date; title: string; detail?: string | null; by?: string | null };

function duration(seconds: number | null): string {
  if (!seconds) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m} min ${String(s).padStart(2, '0')} s` : `${s} s`;
}

const STATE_LABELS = {
  inactive: { label: 'Not in the cadence', tone: 'neutral' },
  due: { label: 'Due now', tone: 'accent' },
  overdue: { label: 'Overdue', tone: 'warn' },
  waiting: { label: 'Nothing more due today', tone: 'good' },
  finished: { label: 'Cadence finished', tone: 'neutral' },
} as const;

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const lead = await requireLead(user, id);

  const leader = isLeader(user);
  const [zone, cadence, minSeconds, maxDays, attempts, messages, appointments, qualification, notes, closers, setters] =
    await Promise.all([
      getTimezone(),
      getCadence(),
      getNumber('conversation_min_seconds'),
      getNumber('booking_max_days'),
      query<AttemptRow>(
        `select a.id, a.channel, a.outcome, a.duration_seconds, a.note, a.at, u.name as user_name
           from contact_attempts a left join users u on u.id = a.user_id
          where a.lead_id = $1 order by a.at desc, a.id desc`,
        [lead.id],
      ),
      query<MessageRow>(
        `select m.id, m.template_key, m.appointment_id, m.sent_at, u.name as user_name
           from message_log m left join users u on u.id = m.user_id
          where m.lead_id = $1 order by m.sent_at desc`,
        [lead.id],
      ),
      listAppointments(lead.id),
      getQualification(lead.id),
      listCallNotes(lead.id),
      listPeople('closer'),
      leader ? listPeople('setter') : Promise.resolve([]),
    ]);

  const now = new Date();
  const optedOut = lead.do_not_contact || lead.status === 'opted_out';

  // Ramp caps: the signed-in rep's own, and the cap of the setter a booking here is credited to.
  const creditedSetter = lead.setter_id ?? (hasRole(user, 'setter') ? user.id : null);
  const [ownCaps, setterCaps, history] = await Promise.all([
    isRep(user) ? loadCapState(user.id, zone, now) : Promise.resolve(null),
    creditedSetter !== null && creditedSetter !== user.id ? loadCapState(creditedSetter, zone, now) : Promise.resolve(null),
    listAudit('lead', lead.id),
  ]);
  const connectCap = ownCaps ? blockingCap(ownCaps.lines, 'connects') : null;
  const setCap = blockingCap((creditedSetter === user.id ? ownCaps : setterCaps)?.lines ?? [], 'sets');
  const selfSetCap = ownCaps && hasRole(user, 'closer') ? blockingCap(ownCaps.lines, 'self_sets') : null;
  const status = cadenceStatus({
    lead,
    attempts: attempts.rows,
    sentKeys: messages.rows.map((m) => m.template_key),
    cadence,
    zone,
    now,
  });
  const stateInfo = STATE_LABELS[status.state];
  const seesSetterScripts = canSee(user, '03');
  const repValues = { BUYER: lead.name, 'REP NAME': user.name };

  // The appointment still in the calendar, if any, and whether its handover message has gone.
  const upcoming = appointments.filter((a) => a.status === 'scheduled').sort((a, b) => a.scheduled_at.getTime() - b.scheduled_at.getTime())[0] ?? null;
  const handoverSent = upcoming ? messages.rows.find((m) => m.template_key === HANDOVER_KEY && m.appointment_id === upcoming.id) : undefined;
  const handoverDue = Boolean(upcoming && upcoming.booked_by === 'setter' && !handoverSent && !optedOut);
  const scriptValues = { ...repValues, ...(upcoming?.closer_name ? { 'CLOSER NAME': upcoming.closer_name } : {}) };

  const [dueTemplates, handoverTemplate] = await Promise.all([
    Promise.all(
      status.messagesDue.map(async (message) => ({
        message,
        template: seesSetterScripts ? await getMessageTemplate(message.key, repValues) : null,
      })),
    ),
    handoverDue && upcoming
      ? getMessageTemplate(HANDOVER_KEY, {
          ...repValues,
          'CLOSER NAME': upcoming.closer_name ?? undefined,
          TIME: formatTime(upcoming.scheduled_at, zone),
          DAY: formatDate(upcoming.scheduled_at, zone),
        })
      : Promise.resolve(null),
  ]);

  const timeline: TimelineItem[] = [
    ...attempts.rows.map((a) => ({
      key: `a${a.id}`,
      at: a.at,
      title: [
        CHANNEL_LABELS[a.channel as AttemptChannel] ?? a.channel,
        OUTCOME_LABELS[a.outcome as AttemptOutcome] ?? a.outcome,
        duration(a.duration_seconds),
      ]
        .filter(Boolean)
        .join(' · '),
      detail: a.note,
      by: a.user_name,
    })),
    ...messages.rows.map((m) => ({
      key: `m${m.id}`,
      at: m.sent_at,
      title: `Message marked as sent · ${templateTitle(m.template_key)}`,
      by: m.user_name,
    })),
    ...appointments.map((a) => ({
      key: `p${a.id}`,
      at: a.booked_at,
      title: `Appointment booked for ${formatDateTime(a.scheduled_at, zone)}${a.closer_name ? ` with ${a.closer_name}` : ''}`,
      detail: `Booked by the ${a.booked_by}${a.status !== 'scheduled' ? `; now ${a.status.replace('_', ' ')}` : ''}`,
    })),
    ...(lead.opted_in_at ? [{ key: 'optin', at: lead.opted_in_at, title: 'Opted in' }] : []),
    { key: 'created', at: lead.created_at, title: `Lead added (${SOURCE_LABELS[lead.source as LeadSource] ?? lead.source})` },
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  // The closer's side: due sequence messages, the current appointment and referral asks.
  const seesCloserSide = hasRole(user, 'closer', 'manager', 'exec');
  const [sequence, referralAsks, referredLeads] = seesCloserSide
    ? await Promise.all([
        loadLeadSequence(lead, now),
        query<{ id: number; on_call: boolean; asked_at: Date; names_received: number }>(
          `select id, on_call, asked_at, names_received from referral_asks where customer_lead_id = $1 order by asked_at desc`,
          [lead.id],
        ),
        query<{ id: number; name: string }>(`select id, name from leads where referred_by_lead_id = $1 order by id desc`, [lead.id]),
      ])
    : [null, null, null];
  const currentAppointment = sequence?.appointment ?? null;
  const closerValues = {
    BUYER: lead.name,
    'CLOSER NAME': currentAppointment?.closer_name ?? lead.closer_name ?? user.name,
    'REP NAME': currentAppointment?.setter_name ?? lead.setter_name ?? undefined,
    ...(currentAppointment && currentAppointment.status === 'scheduled'
      ? { TIME: formatTime(currentAppointment.scheduled_at, zone), DAY: formatDate(currentAppointment.scheduled_at, zone) }
      : {}),
  };
  const showCloserSection = Boolean(sequence && !optedOut && (sequence.status.sequence !== null || lead.status === 'won'));

  const statuses = [...new Set([lead.status, ...(lead.status === 'opted_out' ? [] : MANUAL_STATUSES)])];
  const tests = testsOf(qualification);

  return (
    <>
      <PageHeader
        title={lead.name}
        description={[lead.company, lead.email, lead.phone].filter(Boolean).join(' · ') || 'No contact details yet'}
        actions={
          <>
            {hasRole(user, 'setter', 'manager', 'exec') ? <LinkButton href="/setter">Setter queue</LinkButton> : null}
            {hasRole(user, 'closer', 'manager', 'exec') ? <LinkButton href="/closer">Closer list</LinkButton> : null}
            <LinkButton href="/leads">All leads</LinkButton>
          </>
        }
      />

      <dl className="facts" data-testid="lead-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <Badge tone={STATUS_TONES[lead.status as LeadStatus] ?? 'neutral'}>{STATUS_LABELS[lead.status as LeadStatus] ?? lead.status}</Badge>
            {lead.do_not_contact ? <Badge tone="bad">Do not contact</Badge> : null}
            {lead.is_test ? <TestBadge /> : null}
          </dd>
        </div>
        <div>
          <dt>Source</dt>
          <dd>
            {SOURCE_LABELS[lead.source as LeadSource] ?? lead.source}
            {lead.source_detail ? <span className="muted"> ({lead.source_detail})</span> : null}
          </dd>
        </div>
        <div>
          <dt>{TIER_FIELD_LABEL}</dt>
          <dd>{lead.tier ? tierLabel(lead.tier) : <span className="muted">{tierLabel(null)}</span>}</dd>
        </div>
        <div>
          <dt>Setter</dt>
          <dd>{lead.setter_name ?? <span className="muted">Unassigned</span>}</dd>
        </div>
        <div>
          <dt>Closer</dt>
          <dd>{lead.closer_name ?? <span className="muted">None yet</span>}</dd>
        </div>
        <div>
          <dt>{lead.opted_in_at ? 'Opted in' : 'Added'}</dt>
          <dd>{formatDateTime(lead.opted_in_at ?? lead.created_at, zone)}</dd>
        </div>
        {lead.referred_by_lead_id ? (
          <div>
            <dt>Referred by</dt>
            <dd>{lead.referred_by_name}</dd>
          </div>
        ) : null}
      </dl>
      {lead.notes ? <p className="lead-notes">{lead.notes}</p> : null}

      {optedOut ? (
        <p className="notice notice-bad" role="status">
          This lead has opted out and must not be contacted. It is in no queue, and attempts, messages and bookings are switched off.
        </p>
      ) : null}
      {lead.is_test ? (
        <p className="notice notice-warn" role="status" data-testid="test-notice">
          This is a test lead. Its attempts, appointments and sales are test records: they are left out of the leaderboard and of every metric,
          dashboard, ramp gate and report.
        </p>
      ) : null}
      {leader ? <TestLeadForm leadId={lead.id} isTest={lead.is_test} /> : null}

      <div className="split">
        <div className="split-main">
          <details className="panel">
            <summary>Edit details</summary>
            <div className="panel-body">
              <DetailsForm
                lead={{
                  id: lead.id,
                  name: lead.name,
                  email: lead.email,
                  phone: lead.phone,
                  company: lead.company,
                  source_detail: lead.source_detail,
                  tier: lead.tier,
                  status: lead.status,
                  notes: lead.notes,
                  setter_id: lead.setter_id,
                  closer_id: lead.closer_id,
                }}
                statuses={statuses}
                owners={leader ? { setters, closers } : undefined}
              />
            </div>
          </details>

          <section id="cadence" aria-labelledby="cadence-title">
            <h2 id="cadence-title" className="section-title">
              Contact cadence
            </h2>
            <p className="row" data-testid="cadence-status">
              <Badge tone={stateInfo.tone}>{stateInfo.label}</Badge>
              {status.active ? (
                <>
                  <span>{status.day <= status.days ? `Day ${status.day} of ${status.days}` : `Past day ${status.days} (day ${status.day})`}</span>
                  <span className="muted">
                    Calls today {status.callsToday} of {status.callsDueToday} · Calls in total {status.callsMade} of {status.callsTotal}
                  </span>
                </>
              ) : (
                <span className="muted">
                  {optedOut ? 'Opted out.' : `A ${STATUS_LABELS[lead.status as LeadStatus]?.toLowerCase() ?? lead.status} lead is no longer worked by the cadence.`}
                </span>
              )}
            </p>
            {status.active && status.callsRemainingToday > 0 ? (
              <p>
                <strong>
                  {status.callsRemainingToday} call {status.callsRemainingToday === 1 ? 'attempt' : 'attempts'} due today.
                </strong>{' '}
                Each attempt is a double dial.
              </p>
            ) : null}
            {status.overdue ? <p>Attempts from earlier days were missed. Call now, or close the lead out by changing its status.</p> : null}
            {dueTemplates.map(({ message, template }) => (
              <div key={message.key} className="message-card" data-template={message.key}>
                <h3>{message.label} is due</h3>
                {template ? (
                  <div className="prose" dangerouslySetInnerHTML={{ __html: template.html }} />
                ) : (
                  <p className="muted">The playbook has no wording for this message. Write your own, send it, then mark it as sent.</p>
                )}
                <MarkSentForm leadId={lead.id} templateKey={message.key} label={message.label} />
              </div>
            ))}
          </section>

          {showCloserSection && sequence ? (
            <section id="closer" aria-labelledby="closer-title">
              <h2 id="closer-title" className="section-title">
                Closer: due now
              </h2>
              {currentAppointment && currentAppointment.status === 'scheduled' ? (
                <p data-testid="current-appointment">
                  <Link href={`/appointments/${currentAppointment.id}`}>Open the call screen</Link> for the{' '}
                  {currentAppointment.kind === 'follow_up' ? 'follow-up' : 'meeting'} on {formatDateTime(currentAppointment.scheduled_at, zone)}.
                </p>
              ) : null}
              {sequence.status.sequence !== null ? <DueMessages leadId={lead.id} status={sequence.status} values={closerValues} /> : null}
              {lead.status === 'won' ? (
                <div id="referral">
                  <h3>Log referral ask</h3>
                  {referralAsks && referralAsks.rows.length > 0 ? (
                    <ul data-testid="referral-asks">
                      {referralAsks.rows.map((ask) => (
                        <li key={ask.id}>
                          Asked {ask.on_call ? 'on the call' : 'in follow-up'} on {formatDateTime(ask.asked_at, zone)}: {ask.names_received}{' '}
                          {ask.names_received === 1 ? 'name' : 'names'} received
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="notice notice-warn" role="status">
                      This customer has not been asked for a referral yet. Call first, then text.
                    </p>
                  )}
                  <ReferralAskForm leadId={lead.id} onCall={false} />
                  <h3>Add each referred person</h3>
                  <ReferredLeadForm customerLeadId={lead.id} />
                  {referredLeads && referredLeads.rows.length > 0 ? (
                    <ul data-testid="referred-leads">
                      {referredLeads.rows.map((person) => (
                        <li key={person.id}>
                          <Link href={`/leads/${person.id}`}>{person.name}</Link> <span className="muted">referral lead</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {upcoming ? (
            <section id="handover" aria-labelledby="handover-title">
              <h2 id="handover-title" className="section-title">
                Appointment and handover
              </h2>
              <p data-testid="appointment-summary">
                Booked with <strong>{upcoming.closer_name ?? 'no closer'}</strong> for{' '}
                <strong>{formatDateTime(upcoming.scheduled_at, zone)}</strong> <span className="muted">({zone})</span>, by the {upcoming.booked_by}.
              </p>
              {handoverDue ? (
                <div className="message-card" data-template={HANDOVER_KEY}>
                  <h3>Send the handover message now</h3>
                  <p className="muted">
                    In a thread that includes the buyer and the closer, straight after booking. Then write the call note so the closer can reply within minutes.
                  </p>
                  {handoverTemplate && seesSetterScripts ? (
                    <div className="prose" dangerouslySetInnerHTML={{ __html: handoverTemplate.html }} />
                  ) : null}
                  <MarkSentForm leadId={lead.id} templateKey={HANDOVER_KEY} appointmentId={upcoming.id} label="Handover message" />
                </div>
              ) : handoverSent ? (
                <p className="notice notice-good" role="status">
                  Handover message marked as sent on {formatDateTime(handoverSent.sent_at, zone)}
                  {handoverSent.user_name ? ` by ${handoverSent.user_name}` : ''}.
                </p>
              ) : null}
            </section>
          ) : null}

          {optedOut ? null : (
            <section id="log" aria-labelledby="log-title">
              <h2 id="log-title" className="section-title">
                Log attempt
              </h2>
              <AttemptForm leadId={lead.id} conversationMinSeconds={minSeconds} connectCap={connectCap?.message ?? null} />
            </section>
          )}

          <section id="timeline" aria-labelledby="timeline-title">
            <h2 id="timeline-title" className="section-title">
              Contact timeline
            </h2>
            <ol className="timeline">
              {timeline.map((item) => (
                <li key={item.key}>
                  <span className="timeline-when">{formatDateTime(item.at, zone)}</span>
                  <span className="timeline-what">
                    <strong>{item.title}</strong>
                    {item.by ? <span className="muted"> · {item.by}</span> : null}
                    {item.detail ? <span className="timeline-detail">{item.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ol>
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
              {qualification ? (
                <span className="muted">
                  Recorded {formatDateTime(qualification.updated_at, zone)}
                  {qualification.user_name ? ` by ${qualification.user_name}` : ''}
                </span>
              ) : (
                <span className="muted">Nothing recorded yet</span>
              )}
            </p>
            <QualificationForm
              leadId={lead.id}
              values={{
                budget: tests?.budget ?? 'unknown',
                authority: tests?.authority ?? 'unknown',
                need: tests?.need ?? 'unknown',
                timing: tests?.timing ?? 'unknown',
                deal_breaker: qualification?.deal_breaker ?? null,
                notes: qualification?.notes ?? null,
              }}
            />
          </section>

          {optedOut || lead.status === 'won' ? null : (
            <section id="booking" aria-labelledby="booking-title">
              <h2 id="booking-title" className="section-title">
                Book the appointment
              </h2>
              {upcoming ? (
                <p className="muted">This lead already has an appointment in the calendar (above). A second one cannot be booked.</p>
              ) : closers.length === 0 ? (
                <EmptyState title="No closers yet">Top management adds closers under Admin, People.</EmptyState>
              ) : (
                <BookingForm
                  leadId={lead.id}
                  closers={closers}
                  defaultCloserId={lead.closer_id}
                  defaultBookedBy={hasRole(user, 'setter') || !hasRole(user, 'closer') ? 'setter' : 'closer'}
                  zone={zone}
                  maxDays={maxDays}
                  tests={tests}
                  canOverride={leader}
                  caps={{ setter: setCap?.message ?? null, closer: selfSetCap?.message ?? null }}
                />
              )}
            </section>
          )}

          <section id="notes" aria-labelledby="notes-title">
            <h2 id="notes-title" className="section-title">
              Call notes
            </h2>
            {notes.length === 0 ? (
              <EmptyState title="No call notes yet">Write one straight after every contact, before the next dial.</EmptyState>
            ) : (
              <ul className="note-list">
                {notes.map((note) => (
                  <li key={note.id} className="note">
                    <p className="note-meta">
                      {formatDateTime(note.created_at, zone)}
                      {note.author_name ? ` · ${note.author_name}` : ''}
                      {note.appointment_id ? ' · appointment note' : ''}
                    </p>
                    <dl>
                      {CALL_NOTE_LINES.map((line) => (
                        <div key={line.name}>
                          <dt>{line.label}</dt>
                          <dd>{note[line.name] ?? <span className="muted">not established</span>}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            )}
            <h3>Add a call note</h3>
            <CallNoteForm leadId={lead.id} />
          </section>

          {optedOut ? (
            leader ? (
              <section id="opt-out" aria-labelledby="opt-out-title">
                <h2 id="opt-out-title" className="section-title">
                  Reverse the opt-out
                </h2>
                <p className="muted">
                  Only when the buyer has asked to be contacted again. A manager or top management does this; the reason is kept in the history below.
                </p>
                <ReverseOptOutForm leadId={lead.id} />
              </section>
            ) : (
              <section id="opt-out" aria-labelledby="opt-out-title">
                <h2 id="opt-out-title" className="section-title">
                  Opted out
                </h2>
                <p className="muted">If the buyer asks to be contacted again, a manager or top management can reverse the opt-out here.</p>
              </section>
            )
          ) : (
            <section id="opt-out" aria-labelledby="opt-out-title">
              <h2 id="opt-out-title" className="section-title">
                Opted out or do not contact
              </h2>
              <p className="muted">Record an opt-out the same day the buyer asks. Only a manager or top management can reverse it, and only when the buyer asks to be contacted again.</p>
              <OptOutForm leadId={lead.id} />
            </section>
          )}

          {history.length > 0 ? (
            <section id="history" aria-labelledby="history-title">
              <h2 id="history-title" className="section-title">
                Corrections to this lead
              </h2>
              <AuditHistory rows={history} zone={zone} />
            </section>
          ) : null}
        </div>

        <aside className="split-side" aria-label="Playbook scripts">
          <ScriptPanel chapter="03" heading="Setter script skeleton" values={scriptValues} open={status.active} />
          <ScriptPanel chapter="03" heading="When a test is not met" values={scriptValues} />
          <ScriptPanel chapter="01" heading="Deal breakers" values={scriptValues} enforceChapterAccess={!seesSetterScripts} />
          <ScriptPanel chapter="03" heading="The booking script" values={scriptValues} />
          <ScriptPanel chapter="03" heading={'Responses to "next week is better"'} title="Responses to a later date" values={scriptValues} />
          <ScriptPanel chapter="03" heading="The handover" values={scriptValues} />
          <ScriptPanel chapter="03" heading="The setter's call note" values={scriptValues} />
          <ScriptPanel chapter="06" heading="The six-line note" values={scriptValues} enforceChapterAccess={false} />
          {lead.status === 'won' ? <ScriptPanel chapter="06" heading="Referral follow-up" values={closerValues} /> : null}
          {seesSetterScripts ? (
            <p className="muted split-side-note">
              The full chapter is in the <Link href="/playbook/03">playbook</Link>.
            </p>
          ) : null}
        </aside>
      </div>
    </>
  );
}
