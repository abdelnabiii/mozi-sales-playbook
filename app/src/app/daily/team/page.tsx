import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { CHECKLIST_COLUMNS, checklistProgress } from '@/lib/daily';
import type { ChecklistValues } from '@/lib/daily';
import { query } from '@/lib/db';
import { isExec, roleLabels } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { dayKey, formatDate, formatTime } from '@/lib/time';

export const metadata = { title: 'Daily: team' };

type Row = Partial<ChecklistValues> & {
  id: number;
  name: string;
  roles: string[];
  has_checklist: boolean;
  submitted_at: Date | null;
  calls_held: number | null;
  sets_made: number | null;
  closes: number | null;
  notes_updated: boolean | null;
  messages_cleared: boolean | null;
  hardest_call_url: string | null;
  blockers: string | null;
};

export default async function DailyTeamPage() {
  const user = await requireRole('manager', 'exec');
  const zone = await getTimezone();
  const now = new Date();
  const day = dayKey(now, zone);

  // A manager sees the reps who report to them; top management sees every rep.
  const { rows } = await query<Row>(
    `select u.id, u.name, u.roles,
            (c.user_id is not null) as has_checklist, c.study, c.role_play, c.call_review, c.exercise, c.dial_block,
            r.submitted_at, r.calls_held, r.sets_made, r.closes, r.notes_updated, r.messages_cleared, r.hardest_call_url, r.blockers
       from users u
       left join daily_checklists c on c.user_id = u.id and c.day = $1
       left join eod_reports r on r.user_id = u.id and r.day = $1
      where u.active and u.roles && array['setter', 'closer']::text[]
        and ($2::boolean or u.manager_id = $3)
      order by lower(u.name)`,
    [day, isExec(user), user.id],
  );
  const submitted = rows.filter((row) => row.submitted_at).length;

  return (
    <>
      <PageHeader
        title="Daily: team"
        description={`${formatDate(now, zone)} (${zone}). ${submitted} of ${rows.length} end-of-day reports submitted.`}
        actions={<LinkButton href="/daily">My daily page</LinkButton>}
      />
      {rows.length === 0 ? (
        <EmptyState title="No reps to show">No active setter or closer reports to you yet.</EmptyState>
      ) : (
        <Table head={['Rep', 'Checklist', 'Report', 'Held', 'Sets', 'Closes', 'Notes updated', 'Messages cleared', 'Hardest call', 'Blockers']}>
          {rows.map((row) => {
            const ticks = Object.fromEntries(CHECKLIST_COLUMNS.map((column) => [column, Boolean(row[column])])) as ChecklistValues;
            const progress = checklistProgress(ticks);
            return (
              <tr key={row.id} data-user-id={row.id} data-submitted={row.submitted_at ? 'yes' : 'no'}>
                <td>
                  {row.name}
                  <div className="muted">{roleLabels(row.roles)}</div>
                </td>
                <td>{row.has_checklist ? `${progress.done} of ${progress.of}` : <span className="muted">Not started</span>}</td>
                <td>
                  {row.submitted_at ? <Badge tone="good">Submitted {formatTime(row.submitted_at, zone)}</Badge> : <Badge tone="warn">Not submitted</Badge>}
                </td>
                <td>{row.calls_held ?? ''}</td>
                <td>{row.sets_made ?? ''}</td>
                <td>{row.closes ?? ''}</td>
                <td>{row.submitted_at ? (row.notes_updated ? 'Yes' : 'No') : ''}</td>
                <td>{row.submitted_at ? (row.messages_cleared ? 'Yes' : 'No') : ''}</td>
                <td>
                  {row.hardest_call_url ? (
                    <a href={row.hardest_call_url} rel="noreferrer noopener" target="_blank">
                      Open
                    </a>
                  ) : null}
                </td>
                <td>{row.blockers}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </>
  );
}
