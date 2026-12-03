import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Badge, TestBadge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { KIND_LABELS } from '@/lib/appointments';
import { requireRole } from '@/lib/auth';
import type { BoardRow } from '@/lib/closer-data';
import { loadCloserBoard } from '@/lib/closer-data';
import { CLOSER_POOL_IDLE_HOURS_APP_DEFAULT, parseCloserPool } from '@/lib/closer-pool';
import { countCloserPool } from '@/lib/closer-pool-data';
import { query } from '@/lib/db';
import { userDayMetrics } from '@/lib/metrics';
import type { PriorityGroup } from '@/lib/priority';
import { GROUP_LABELS, PRIORITY_GROUPS } from '@/lib/priority';
import { hasRole, isExec, isLeader } from '@/lib/roles';
import { loadCapState } from '@/lib/ramp-caps';
import { getAllSettings, getNumber, getTimezone } from '@/lib/settings';
import { dayDiff, formatDateTime } from '@/lib/time';
import { saveCloserPoolAction } from './actions';
import { TakeFromPool } from './TakeFromPool';

export const metadata = { title: 'Closer list' };

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

const EMPTY: Record<PriorityGroup, string> = {
  p1_buyer: 'No buyer-booked appointments are waiting for a first call.',
  p1_setter: 'No setter-booked appointments are waiting for a first call.',
  p2: 'No follow-up meetings are booked.',
  p3: 'Nobody is in the pipeline group.',
  block_referrals: 'Every customer has been asked for a referral.',
  block_unbooked: 'No opted-in leads without a booking are assigned to this closer.',
};

export default async function CloserPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireRole('closer', 'manager', 'exec');
  const sp = await searchParams;
  const leader = isLeader(user);
  const isCloser = hasRole(user, 'closer');

  // A closer works their own list. A manager sees the closers who report to them;
  // top management sees every closer. The list shown is always one closer's.
  const closers = leader
    ? (
        await query<{ id: number; name: string }>(
          `select id, name from users
            where active and 'closer' = any(roles) and ($1::boolean or manager_id = $2 or id = $2)
            order by lower(name)`,
          [isExec(user), user.id],
        )
      ).rows
    : [];
  const chosen = first(sp.closer);
  const picked = leader && /^\d{1,15}$/.test(chosen) ? (closers.find((person) => person.id === Number(chosen)) ?? null) : null;
  const viewing = picked ?? (isCloser ? { id: user.id, name: user.name } : (closers[0] ?? null));
  const own = viewing?.id === user.id;

  const now = new Date();
  const zone = await getTimezone();
  const header = (
    <PageHeader
      title="Closer list"
      description="One list, hottest first. No buyer is left without a next action; every contact attempt is a double dial followed by a text."
      actions={<LinkButton href="/daily">Daily checklist and report</LinkButton>}
    />
  );
  if (!viewing) {
    return (
      <>
        {header}
        <EmptyState title="No closers to show">No active closer reports to you yet.</EmptyState>
      </>
    );
  }

  const [board, counters, cap, settings, caps] = await Promise.all([
    loadCloserBoard(viewing.id, zone, now),
    userDayMetrics(viewing.id, zone, now),
    getNumber('closer_max_scheduled_per_day'),
    getAllSettings(),
    loadCapState(viewing.id, zone, now),
  ]);
  const pool = parseCloserPool(settings);
  const poolWaiting = pool.enabled ? await countCloserPool(pool.idleHours, now) : 0;
  const selfSetCaps = caps.lines.filter((line) => line.kind === 'self_sets');
  const idleNote = pool.idleIsAppDefault ? `${pool.idleHours} hours, this app's own default: the source gives no figure` : `${pool.idleHours} hours, the team's own setting`;
  const overCap = counters.calls_scheduled > cap;

  const lastContact = (row: BoardRow) => {
    if (!row.lastContactAt) return <span className="muted">None yet</span>;
    const days = dayDiff(row.lastContactAt, now, zone);
    return (
      <>
        {formatDateTime(row.lastContactAt, zone)}
        <div className="muted">{days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}</div>
      </>
    );
  };

  const rows = (group: PriorityGroup, entries: BoardRow[]) =>
    entries.map((row) => {
      const a = row.appointment;
      const callScreen = a && a.status === 'scheduled';
      return (
        <tr key={`${group}-${row.lead.id}`} data-lead-id={row.lead.id} data-appointment-id={a?.id}>
          <td>
            <Link href={`/leads/${row.lead.id}`}>{row.lead.name}</Link> {row.lead.is_test ? <TestBadge /> : null}
            {row.lead.company ? <div className="muted">{row.lead.company}</div> : null}
          </td>
          <td data-cell="due">
            {row.due.callNow ? <Badge tone="warn">Call now</Badge> : row.due.due.length > 0 ? <Badge tone="accent">Message due</Badge> : null}{' '}
            {row.due.summary}
            {row.due.callNow && group.startsWith('p1') ? (
              <div className="muted" data-prompt="pull-forward">
                Pull forward: ring now and offer to hold the meeting now or later today
              </div>
            ) : null}
            {group === 'p3' ? (
              <div className="muted">{a ? 'No-show being recovered' : row.reengage ? 'In the re-engagement sequence' : `Re-engagement after ${board.reengageAfterDays} days`}</div>
            ) : null}
          </td>
          <td>
            {callScreen && a ? (
              <>
                {formatDateTime(a.scheduled_at, zone)}
                <div className="muted">
                  {KIND_LABELS[a.kind] ?? a.kind}
                  {a.confirmed_at ? ' · confirmed' : ' · not confirmed'}
                </div>
              </>
            ) : (
              <span className="muted">No meeting booked</span>
            )}
          </td>
          <td>{lastContact(row)}</td>
          <td className="cell-actions">
            {callScreen && a ? <Link href={`/appointments/${a.id}`}>Open call screen</Link> : <Link href={`/leads/${row.lead.id}#closer`}>Open lead</Link>}
          </td>
        </tr>
      );
    });

  return (
    <>
      {header}

      {leader && closers.length > 0 ? (
        <nav className="row status-tabs" aria-label="Closer">
          {closers.map((person) => (
            <Link key={person.id} href={`/closer?closer=${person.id}`} className={person.id === viewing.id ? 'button button-primary button-small' : 'button button-secondary button-small'}>
              {person.id === user.id ? 'My list' : person.name}
            </Link>
          ))}
        </nav>
      ) : null}

      <dl className="counter-strip" aria-label={own ? 'Your numbers today' : `${viewing.name}: numbers today`}>
        <div>
          <dt>Scheduled today</dt>
          <dd>
            <span data-counter="scheduled">{counters.calls_scheduled}</span>
            <span className="counter-of"> of {cap}</span>
          </dd>
        </div>
        <div>
          <dt>Held today</dt>
          <dd data-counter="held">{counters.calls_held}</dd>
        </div>
        <div>
          <dt>Closes today</dt>
          <dd data-counter="closes">{counters.closes}</dd>
        </div>
      </dl>
      <p className="muted counter-note">
        Cap on scheduled calls: {cap} a day <span className="source-figure">{"source team's figure"}</span>
      </p>
      {overCap ? (
        <p className="notice notice-warn" role="status" data-testid="cap-warning">
          {counters.calls_scheduled} calls are scheduled today, above the cap of {cap}. Move or reassign some before the day starts.
        </p>
      ) : null}

      {selfSetCaps.map((line) => (
        <p key={line.kind} className={line.blocked ? 'notice notice-bad' : line.reached ? 'notice notice-warn' : 'muted counter-note'} role={line.reached ? 'status' : undefined} data-testid={`cap-${line.kind}`} data-cap-blocked={line.blocked ? 'yes' : 'no'}>
          {line.message}
        </p>
      ))}

      <div className="split">
        <div className="split-main">
          {PRIORITY_GROUPS.map((group) => {
            const entries = board.groups[group];
            return (
              <section key={group} aria-labelledby={`${group}-title`} data-group={group}>
                <h2 id={`${group}-title`} className="section-title">
                  {GROUP_LABELS[group].title} <span className="count">{entries.length}</span>
                </h2>
                {entries.length === 0 ? (
                  <EmptyState title={EMPTY[group]} />
                ) : (
                  <Table head={['Who', 'Due now', 'Meeting', 'Last contact', '']} caption={`${GROUP_LABELS[group].action}.`}>
                    {rows(group, entries)}
                  </Table>
                )}
                {group === 'block_unbooked' ? (
                  <div data-testid="closer-pool">
                    <h3>Closer lead pool</h3>
                    {pool.enabled ? (
                      <>
                        <p className="muted">
                          Opted-in leads with no closer and no appointment, ever, that no setter has worked in the last {idleNote}. Taking one makes you
                          its closer and adds it to this list.
                        </p>
                        {own && isCloser ? <TakeFromPool waiting={poolWaiting} /> : <p className="muted" data-testid="closer-pool-count">{poolWaiting} {poolWaiting === 1 ? 'lead is' : 'leads are'} waiting in the pool.</p>}
                      </>
                    ) : (
                      <p className="muted" data-testid="closer-pool-off">The closer lead pool is switched off. A manager or top management can switch it on below.</p>
                    )}
                    {leader ? (
                      <details className="panel">
                        <summary>Closer lead pool settings</summary>
                        <div className="panel-body">
                          <ActionForm action={saveCloserPoolAction} submitLabel="Save pool settings" name="closer-pool-settings" className="form">
                            <div className="check">
                              <input type="checkbox" id="closer_pool_enabled" name="closer_pool_enabled" defaultChecked={pool.enabled} />
                              <label htmlFor="closer_pool_enabled">Closers can take leads from the pool</label>
                            </div>
                            <div className="field">
                              <label htmlFor="closer_pool_idle_hours">Hours without setter activity before a closer may take a lead</label>
                              <input id="closer_pool_idle_hours" name="closer_pool_idle_hours" className="small-input" inputMode="numeric" maxLength={4} defaultValue={settings.closer_pool_idle_hours ?? ''} />
                              <p className="field-hint">
                                Empty means {CLOSER_POOL_IDLE_HOURS_APP_DEFAULT} hours. <span className="app-figure">{"this app's own default, not the source's"}</span>
                              </p>
                            </div>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}
                  </div>
                ) : null}
                {group === 'p1_buyer' ? (
                  <ScriptPanel chapter="06" heading="Wordings for the ask" title="Pull forward: wordings for the ask" values={{ 'CLOSER NAME': viewing.name }} />
                ) : null}
              </section>
            );
          })}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="06" heading="The priority list" />
          <ScriptPanel chapter="06" heading="Pulling appointments forward" />
          <ScriptPanel chapter="06" heading="Timeline" title="The confirmation timeline" />
          <ScriptPanel chapter="06" heading="The no-show sequence" />
          <ScriptPanel chapter="06" heading="Between-call nurture" />
          <ScriptPanel chapter="06" heading="The re-engagement sequence" />
          <ScriptPanel chapter="06" heading="The daily outbound block" />
          <ScriptPanel chapter="06" heading="The closer's calendar" />
        </aside>
      </div>
    </>
  );
}
