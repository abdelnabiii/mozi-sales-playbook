import Link from 'next/link';
import { Badge, TestBadge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import type { LeadSource, LeadStatus } from '@/lib/leads';
import { LEAD_SOURCES, LEAD_STATUSES, leadAccess, SOURCE_LABELS, STATUS_LABELS, STATUS_TONES, tierLabel } from '@/lib/leads';
import { hasRole, isLeader } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { formatDate } from '@/lib/time';

export const metadata = { title: 'Leads' };

const PAGE_SIZE = 25;

type Row = {
  id: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string;
  status: string;
  tier: string | null;
  do_not_contact: boolean;
  is_test: boolean;
  setter_name: string | null;
  closer_name: string | null;
  started_at: Date;
  last_attempt_at: Date | null;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const leader = isLeader(user);

  const status = (LEAD_STATUSES as readonly string[]).includes(first(sp.status)) ? first(sp.status) : '';
  const source = (LEAD_SOURCES as readonly string[]).includes(first(sp.source)) ? first(sp.source) : '';
  const ownerRaw = first(sp.owner);
  const owner = ownerRaw === 'me' || ownerRaw === 'unassigned' || (leader && /^\d{1,15}$/.test(ownerRaw)) ? ownerRaw : '';
  const q = first(sp.q).trim().slice(0, 100);
  const page = Math.max(1, Math.min(10_000, Number.parseInt(first(sp.page), 10) || 1));

  // Every query below starts from the access rule; the filters only narrow it.
  const access = leadAccess(user, { alias: 'l', firstParam: 1 });
  const params: unknown[] = [...access.params];
  const where: string[] = [access.sql];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (source) where.push(`l.source = ${add(source)}`);
  if (owner === 'me') {
    const p = add(user.id);
    where.push(`(l.setter_id = ${p}::bigint or l.closer_id = ${p}::bigint)`);
  } else if (owner === 'unassigned') {
    where.push('l.setter_id is null');
  } else if (owner) {
    const p = add(Number(owner));
    where.push(`(l.setter_id = ${p}::bigint or l.closer_id = ${p}::bigint)`);
  }
  if (q) {
    const like = add(`%${q.toLowerCase().replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
    const digits = q.replace(/\D/g, '');
    const phone = digits.length >= 3 ? ` or regexp_replace(coalesce(l.phone, ''), '[^0-9]', '', 'g') like ${add(`%${digits}%`)}` : '';
    where.push(`(lower(l.name) like ${like} or lower(coalesce(l.email, '')) like ${like} or lower(coalesce(l.company, '')) like ${like}${phone})`);
  }
  const baseWhere = where.join(' and ');
  const baseParams = [...params];
  const listWhere = status ? `${baseWhere} and l.status = ${add(status)}` : baseWhere;

  const [counts, rows, zone, people] = await Promise.all([
    query<{ status: string; n: number }>(`select l.status, count(*)::int as n from leads l where ${baseWhere} group by l.status`, baseParams),
    query<Row>(
      `select l.id, l.name, l.company, l.email, l.phone, l.source, l.status, l.tier, l.do_not_contact, l.is_test,
              s.name as setter_name, c.name as closer_name,
              coalesce(l.opted_in_at, l.created_at) as started_at,
              (select max(a.at) from contact_attempts a where a.lead_id = l.id) as last_attempt_at
         from leads l
         left join users s on s.id = l.setter_id
         left join users c on c.id = l.closer_id
        where ${listWhere}
        order by coalesce(l.opted_in_at, l.created_at) desc, l.id desc
        limit ${PAGE_SIZE + 1} offset ${add((page - 1) * PAGE_SIZE)}`,
      params,
    ),
    getTimezone(),
    leader
      ? query<{ id: number; name: string }>(
          `select id, name from users where active and roles && array['setter', 'closer']::text[] order by lower(name)`,
        )
      : Promise.resolve({ rows: [] as { id: number; name: string }[] }),
  ]);

  const countBy = new Map(counts.rows.map((row) => [row.status, row.n]));
  const total = counts.rows.reduce((sum, row) => sum + row.n, 0);
  const shown = rows.rows.slice(0, PAGE_SIZE);
  const hasNext = rows.rows.length > PAGE_SIZE;
  const matching = status ? (countBy.get(status) ?? 0) : total;

  const href = (changes: Record<string, string | number>) => {
    const next = new URLSearchParams();
    const all: Record<string, string | number> = { status, source, owner, q, page: 1, ...changes };
    for (const [key, value] of Object.entries(all)) {
      if (value !== '' && !(key === 'page' && Number(value) <= 1)) next.set(key, String(value));
    }
    const text = next.toString();
    return text ? `/leads?${text}` : '/leads';
  };

  return (
    <>
      <PageHeader
        title="Leads"
        description={
          hasRole(user, 'exec')
            ? 'Every lead.'
            : leader
              ? "Your team's leads and leads with no owner."
              : hasRole(user, 'setter')
                ? 'Your leads, and new leads no setter has taken yet.'
                : 'The leads you own.'
        }
        actions={
          <>
            {leader ? <LinkButton href="/leads/import">Import CSV</LinkButton> : null}
            <LinkButton href="/leads/new" variant="primary">
              Add a lead
            </LinkButton>
          </>
        }
      />

      <nav className="subnav status-tabs" aria-label="Status">
        <Link href={href({ status: '' })} aria-current={status === '' ? 'page' : undefined} data-status="all">
          All <span className="count">{total}</span>
        </Link>
        {LEAD_STATUSES.map((value) => (
          <Link key={value} href={href({ status: value })} aria-current={status === value ? 'page' : undefined} data-status={value}>
            {STATUS_LABELS[value]} <span className="count">{countBy.get(value) ?? 0}</span>
          </Link>
        ))}
      </nav>

      <form method="get" action="/leads" className="filters" role="search">
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" type="search" defaultValue={q} placeholder="Name, email, phone or company" maxLength={100} />
        </div>
        <div className="field">
          <label htmlFor="source">Source</label>
          <select id="source" name="source" defaultValue={source}>
            <option value="">Any source</option>
            {LEAD_SOURCES.map((value) => (
              <option key={value} value={value}>
                {SOURCE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="owner">Owner</label>
          <select id="owner" name="owner" defaultValue={owner}>
            <option value="">Anyone</option>
            <option value="me">Me</option>
            {leader || hasRole(user, 'setter') ? <option value="unassigned">No setter</option> : null}
            {people.rows.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div className="filters-actions">
          <button type="submit" className="button button-secondary">
            Apply
          </button>
          {q || source || owner ? (
            <Link href={href({ q: '', source: '', owner: '' })} className="button button-quiet">
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {shown.length === 0 ? (
        <EmptyState title="No leads match">{total === 0 && !q && !source && !owner ? 'Add a lead, or wait for the first opt-in.' : 'Change the filters or the search.'}</EmptyState>
      ) : (
        <>
          <Table head={['Lead', 'Contact', 'Source', 'Status', 'Setter', 'Closer', 'Opted in or added', 'Last attempt']}>
            {shown.map((lead) => (
              <tr key={lead.id} data-lead-id={lead.id}>
                <td>
                  <Link href={`/leads/${lead.id}`}>{lead.name}</Link> {lead.is_test ? <TestBadge /> : null}
                  {lead.company ? <div className="muted">{lead.company}</div> : null}
                </td>
                <td>
                  {lead.email ? <div>{lead.email}</div> : null}
                  {lead.phone ? <div>{lead.phone}</div> : null}
                </td>
                <td>
                  {SOURCE_LABELS[lead.source as LeadSource] ?? lead.source}
                  {lead.tier ? <span className="muted"> · {tierLabel(lead.tier)}</span> : null}
                </td>
                <td>
                  <Badge tone={STATUS_TONES[lead.status as LeadStatus] ?? 'neutral'}>{STATUS_LABELS[lead.status as LeadStatus] ?? lead.status}</Badge>
                </td>
                <td>{lead.setter_name ?? <span className="muted">Unassigned</span>}</td>
                <td>{lead.closer_name ?? <span className="muted">None</span>}</td>
                <td>{formatDate(lead.started_at, zone)}</td>
                <td>{lead.last_attempt_at ? formatDate(lead.last_attempt_at, zone) : <span className="muted">None</span>}</td>
              </tr>
            ))}
          </Table>
          <nav className="pagination" aria-label="Pages">
            <span className="muted">
              {(page - 1) * PAGE_SIZE + 1} to {(page - 1) * PAGE_SIZE + shown.length} of {matching}
            </span>
            {page > 1 ? (
              <Link href={href({ page: page - 1 })} className="button button-secondary button-small">
                Previous
              </Link>
            ) : null}
            {hasNext ? (
              <Link href={href({ page: page + 1 })} className="button button-secondary button-small">
                Next
              </Link>
            ) : null}
          </nav>
        </>
      )}
    </>
  );
}
