import Link from 'next/link';
import { Badge, TestBadge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import type { QueueLead } from '@/lib/lead-data';
import { countUnassignedNew, listPeople, loadQueueItems, setterCountersToday } from '@/lib/lead-data';
import type { AttemptChannel, AttemptOutcome } from '@/lib/leads';
import { CHANNEL_LABELS, leadAccess, OUTCOME_LABELS } from '@/lib/leads';
import type { QueueEntry } from '@/lib/queue';
import { buildSetterQueue } from '@/lib/queue';
import { blockingCap } from '@/lib/ramp';
import { loadCapState } from '@/lib/ramp-caps';
import { hasRole, isLeader } from '@/lib/roles';
import { getCadence, getTimezone } from '@/lib/settings';
import { dayKey, formatDateTime, formatTime } from '@/lib/time';
import { TakeNextLead } from './TakeNextLead';

export const metadata = { title: 'Setter queue' };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function SetterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole('setter', 'manager', 'exec');
  const sp = await searchParams;
  const leader = isLeader(user);
  const isSetter = hasRole(user, 'setter');

  // A setter works their own queue. A manager or top management sees the queue of the
  // setters they may see, or of one of them (?setter=id); the access rule still applies.
  const setters = leader ? await listPeople('setter') : [];
  const chosen = first(sp.setter);
  const viewing = leader && /^\d{1,15}$/.test(chosen) ? (setters.find((person) => person.id === Number(chosen)) ?? null) : null;
  const ownQueue = !leader || (isSetter && chosen === 'me');

  let where: { sql: string; params: unknown[] };
  if (ownQueue) {
    where = { sql: 'l.setter_id = $1::bigint', params: [user.id] };
  } else {
    const access = leadAccess(user, { alias: 'l', firstParam: 1 });
    const params = [...access.params];
    let sql = `${access.sql} and l.setter_id is not null`;
    if (viewing) {
      params.push(viewing.id);
      sql += ` and l.setter_id = $${params.length}::bigint`;
    }
    where = { sql, params };
  }

  const now = new Date();
  const counterUser = ownQueue ? user.id : (viewing?.id ?? null);
  const zone = await getTimezone();
  const [cadence, items, waiting, counters, caps] = await Promise.all([
    getCadence(),
    loadQueueItems(where),
    countUnassignedNew(),
    counterUser !== null ? setterCountersToday(counterUser, zone, now) : Promise.resolve(null),
    counterUser !== null ? loadCapState(counterUser, zone, now) : Promise.resolve(null),
  ]);
  // The ramp caps of the person whose queue this is. Nobody without an active ramp record has any.
  const capLines = (caps?.lines ?? []).filter((line) => line.kind !== 'self_sets');
  const connectsBlocked = ownQueue && blockingCap(capLines, 'connects') !== null;
  const queue = buildSetterQueue(items, cadence, zone, now);
  const today = dayKey(now, zone);
  const showSetter = !ownQueue && !viewing;

  const head = ['Lead', ...(showSetter ? ['Setter'] : []), 'Cadence day', 'Calls today', 'Calls in total', 'Last attempt', 'Messages due'];
  const rows = (entries: QueueEntry<QueueLead>[]) =>
    entries.map(({ lead, cadence: c, lastAttempt, untouched }) => (
      <tr key={lead.id} data-lead-id={lead.id}>
        <td>
          <Link href={`/leads/${lead.id}`}>{lead.name}</Link>{' '}
          {lead.is_test ? <TestBadge /> : null} {untouched ? <Badge tone="accent">Not yet called</Badge> : null}
          {lead.company ? <div className="muted">{lead.company}</div> : null}
        </td>
        {showSetter ? <td>{lead.setter_name}</td> : null}
        <td>{c.day <= c.days ? `Day ${c.day} of ${c.days}` : `Past day ${c.days}`}</td>
        <td data-cell="calls-today">
          {c.callsToday} of {c.callsDueToday}
        </td>
        <td data-cell="calls-total">
          {c.callsMade} of {c.callsTotal}
        </td>
        <td data-cell="last-attempt">
          {lastAttempt ? (
            <>
              {CHANNEL_LABELS[lastAttempt.channel as AttemptChannel] ?? lastAttempt.channel}:{' '}
              {OUTCOME_LABELS[lastAttempt.outcome as AttemptOutcome] ?? lastAttempt.outcome}
              <div className="muted">
                {dayKey(lastAttempt.at, zone) === today ? `Today, ${formatTime(lastAttempt.at, zone)}` : formatDateTime(lastAttempt.at, zone)}
              </div>
            </>
          ) : (
            <span className="muted">None</span>
          )}
        </td>
        <td>{c.messagesDue.length > 0 ? c.messagesDue.map((m) => m.label).join(', ') : <span className="muted">None</span>}</td>
      </tr>
    ));

  return (
    <>
      <PageHeader
        title="Setter queue"
        description={
          ownQueue
            ? 'Your leads for today, in the order to work them: what the cadence says is due now, then what is overdue.'
            : viewing
              ? `${viewing.name}'s queue for today.`
              : 'The queue for today across the setters you manage.'
        }
        actions={<LinkButton href="/leads/new">Add a lead</LinkButton>}
      />

      {leader ? (
        <nav className="subnav" aria-label="Whose queue">
          <Link href="/setter" aria-current={!viewing && !ownQueue ? 'page' : undefined}>
            All setters
          </Link>
          {isSetter ? (
            <Link href="/setter?setter=me" aria-current={ownQueue ? 'page' : undefined}>
              My queue
            </Link>
          ) : null}
          {setters
            .filter((person) => !(isSetter && person.id === user.id))
            .map((person) => (
              <Link key={person.id} href={`/setter?setter=${person.id}`} aria-current={viewing?.id === person.id ? 'page' : undefined}>
                {person.name}
              </Link>
            ))}
        </nav>
      ) : null}

      {counters ? (
        <dl className="counter-strip" aria-label={ownQueue ? 'Your numbers today' : `${viewing?.name}'s numbers today`}>
          <div>
            <dt>Connects today</dt>
            <dd data-counter="connects">{counters.connects}</dd>
          </div>
          <div>
            <dt>Conversations today</dt>
            <dd data-counter="conversations">{counters.conversations}</dd>
          </div>
          <div>
            <dt>Sets today</dt>
            <dd data-counter="sets">{counters.sets}</dd>
          </div>
        </dl>
      ) : null}

      {capLines.map((line) => (
        <p key={line.kind} className={line.blocked ? 'notice notice-bad' : line.reached ? 'notice notice-warn' : 'muted counter-note'} role={line.reached ? 'status' : undefined} data-testid={`cap-${line.kind}`} data-cap-blocked={line.blocked ? 'yes' : 'no'}>
          {line.message}
        </p>
      ))}

      {isSetter ? <TakeNextLead waiting={waiting} blocked={connectsBlocked} /> : <p className="muted">{waiting} unassigned new {waiting === 1 ? 'lead is' : 'leads are'} waiting for a setter.</p>}

      <div className="split">
        <div className="split-main">
          <section aria-labelledby="due-title" data-queue="due">
            <h2 id="due-title" className="section-title">
              Due now <span className="count">{queue.due.length}</span>
            </h2>
            {queue.due.length === 0 ? (
              <EmptyState title="Nothing is due right now">
                {isSetter ? 'Take the next lead, or work the overdue list below.' : 'Every lead in this queue is up to date for today.'}
              </EmptyState>
            ) : (
              <Table head={head} caption="New leads first, then by cadence day, oldest opt-in first.">
                {rows(queue.due)}
              </Table>
            )}
          </section>

          <section aria-labelledby="overdue-title" data-queue="overdue">
            <h2 id="overdue-title" className="section-title">
              Overdue <span className="count">{queue.overdue.length}</span>
            </h2>
            {queue.overdue.length === 0 ? (
              <EmptyState title="Nothing is overdue" />
            ) : (
              <Table head={head} caption="Call attempts from earlier days were missed. Oldest first.">
                {rows(queue.overdue)}
              </Table>
            )}
          </section>
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="03" heading="The cadence table" />
          <ScriptPanel chapter="03" heading="Rules for every attempt" />
          <ScriptPanel chapter="03" heading="Setter daily targets" />
        </aside>
      </div>
    </>
  );
}
