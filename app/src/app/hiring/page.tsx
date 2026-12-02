import Link from 'next/link';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import type { Stage } from '@/lib/hiring';
import { isSource, ROLE_APPLIED_LABELS, ROLES_APPLIED, STAGE_LABELS, STAGES } from '@/lib/hiring';
import type { Applicant } from '@/lib/hiring-data';
import { getHiringSettings, sourceOptions } from '@/lib/hiring-data';
import { isExec } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { formatDate } from '@/lib/time';
import { HiringTabs } from './HiringTabs';

export const metadata = { title: 'Hiring' };

type Row = Pick<Applicant, 'id' | 'name' | 'email' | 'role_applied' | 'source' | 'stage' | 'applied_at' | 'video_url' | 'ready_to_hire_at' | 'user_id' | 'closed_reason'> & { owner_name: string | null; last_at: Date };

export default async function HiringPage({ searchParams }: { searchParams: Promise<{ role?: string; source?: string }> }) {
  const user = await requireRole('manager', 'exec');
  const params = await searchParams;
  const role = (ROLES_APPLIED as readonly string[]).includes(params.role ?? '') ? (params.role as string) : null;
  const source = isSource(params.source) ? params.source : null;
  const [zone, settings, { rows }] = await Promise.all([
    getTimezone(),
    getHiringSettings(),
    query<Row>(
      `select a.id, a.name, a.email, a.role_applied, a.source, a.stage, a.applied_at, a.video_url, a.ready_to_hire_at, a.user_id, a.closed_reason, o.name as owner_name,
              coalesce((select max(e.at) from applicant_events e where e.applicant_id = a.id), a.created_at) as last_at
         from applicants a left join users o on o.id = a.owner_id
        where ($1::text is null or a.role_applied = $1) and ($2::text is null or a.source = $2)
        order by a.applied_at desc limit 1000`,
      [role, source],
    ),
  ]);
  const sources = sourceOptions();
  const sourceLabel = new Map<string, string>(sources.map((s) => [s.key, s.label]));
  const byStage = new Map<Stage, Row[]>(STAGES.map((stage) => [stage, []]));
  for (const row of rows) byStage.get(row.stage)?.push(row);

  return (
    <>
      <PageHeader
        title="Hiring"
        description="Every applicant enters at the top, whatever their source, and moves one stage at a time."
        actions={<LinkButton href="/hiring/new" variant="primary">Add applicant</LinkButton>}
      />
      <HiringTabs current="pipeline" exec={isExec(user)} />
      <p className="muted" data-testid="public-form-state">
        The public application form at /apply is {settings.publicFormEnabled ? 'on' : 'off'}.{isExec(user) ? ' Change it under Application page and settings.' : ' Top management switches it on or off.'}
      </p>
      <form method="get" action="/hiring" className="filters" aria-label="Filter applicants">
        <div className="field">
          <label htmlFor="filter-role">Role</label>
          <select id="filter-role" name="role" defaultValue={role ?? ''}>
            <option value="">All roles</option>
            {ROLES_APPLIED.map((r) => <option key={r} value={r}>{ROLE_APPLIED_LABELS[r]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filter-source">Source</label>
          <select id="filter-source" name="source" defaultValue={source ?? ''}>
            <option value="">All sources</option>
            {sources.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
        <div className="filters-actions">
          <button type="submit" className="button button-secondary">Filter</button>
          <Link href="/hiring" className="button button-quiet">Clear</Link>
        </div>
      </form>

      <dl className="tiles" aria-label="Applicants by stage">
        {STAGES.map((stage) => (
          <div className="tile" key={stage} data-stage-count={stage}>
            <dt>{STAGE_LABELS[stage]}</dt>
            <dd className="tile-value">{byStage.get(stage)?.length ?? 0}</dd>
          </div>
        ))}
      </dl>

      {rows.length === 0 ? (
        <EmptyState title="No applicants">Add one by hand, or switch the public form on.</EmptyState>
      ) : (
        STAGES.filter((stage) => (byStage.get(stage)?.length ?? 0) > 0).map((stage) => (
          <section key={stage} aria-labelledby={`stage-${stage}`} data-stage={stage}>
            <h2 id={`stage-${stage}`} className="section-title">
              {STAGE_LABELS[stage]} <span className="count">{byStage.get(stage)?.length}</span>
            </h2>
            <Table head={['Applicant', 'Role', 'Source', 'Applied', 'Last activity', 'Owner', '']}>
              {(byStage.get(stage) ?? []).map((row) => (
                <tr key={row.id} data-applicant-id={row.id}>
                  <td><Link href={`/hiring/${row.id}`}>{row.name}</Link><br /><span className="muted">{row.email}</span></td>
                  <td>{ROLE_APPLIED_LABELS[row.role_applied]}</td>
                  <td>{row.source ? sourceLabel.get(row.source) : <span className="muted">Not recorded</span>}</td>
                  <td>{formatDate(row.applied_at, zone)}</td>
                  <td>{formatDate(row.last_at, zone)}</td>
                  <td>{row.owner_name}</td>
                  <td>
                    {stage === 'applied' && !row.video_url ? <Badge tone="warn">No video</Badge> : null}
                    {stage === 'offer' && row.ready_to_hire_at ? <Badge tone="good">Ready to hire</Badge> : null}
                    {stage === 'hired' ? row.user_id ? <Badge tone="good">Account created</Badge> : <Badge tone="accent">Invite not yet accepted</Badge> : null}
                    {row.closed_reason && (stage === 'rejected' || stage === 'withdrawn') ? <span className="muted">{row.closed_reason}</span> : null}
                  </td>
                </tr>
              ))}
            </Table>
          </section>
        ))
      )}
    </>
  );
}
