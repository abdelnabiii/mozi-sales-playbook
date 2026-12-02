import Link from 'next/link';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { TeamTabs } from '@/components/TeamTabs';
import { requireUser } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import { huddleAgenda, themeForDay, weekdayName } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { isExec, isLeader } from '@/lib/roles';
import { getTimezone, placeholders } from '@/lib/settings';
import { chapterMarkdown, listReps } from '@/lib/team-data';
import { dayKey, formatDate } from '@/lib/time';
import { HuddleForm } from './HuddleForm';

export const metadata = { title: 'Huddles' };

const TEAMS = ['all', 'setters', 'closers'] as const;
type Team = (typeof TEAMS)[number];
const TEAM_LABELS: Record<Team, string> = { all: 'Whole team', setters: 'Setters', closers: 'Closers' };

type Huddle = {
  id: number; day: string; team: Team; manager_id: number; manager_name: string; theme: string | null;
  shout_outs: { who: string; behaviour: string }[]; customer_result: string | null; training_focus: string | null;
  role_play_notes: string | null; attendance: { user_id: number; present: boolean; reason: string }[];
};

const SELECT = `select h.id, h.day::text as day, h.team, h.manager_id, m.name as manager_name, h.theme, h.shout_outs, h.customer_result,
                       h.training_focus, h.role_play_notes, h.attendance
                  from huddles h join users m on m.id = h.manager_id`;

/** A saved sheet, read-only. */
function Sheet({ huddle, names }: { huddle: Huddle; names: Map<number, string> }) {
  const absent = huddle.attendance.filter((a) => !a.present);
  return (
    <dl className="note" data-huddle={huddle.id} data-testid="huddle-sheet">
      <div><dt>Day theme</dt><dd>{huddle.theme ?? ''}</dd></div>
      <div>
        <dt>Shout-outs</dt>
        <dd>
          {huddle.shout_outs.length === 0 ? <span className="muted">None recorded</span> : (
            <ul>{huddle.shout_outs.map((s, i) => <li key={i}><strong>{s.who}</strong>: {s.behaviour}</li>)}</ul>
          )}
        </dd>
      </div>
      <div><dt>Customer result</dt><dd className="lead-notes">{huddle.customer_result ?? ''}</dd></div>
      <div><dt>Training focus</dt><dd className="lead-notes">{huddle.training_focus ?? ''}</dd></div>
      <div><dt>Role-play notes</dt><dd className="lead-notes">{huddle.role_play_notes ?? ''}</dd></div>
      <div>
        <dt>Attendance</dt>
        <dd>
          {huddle.attendance.filter((a) => a.present).length} of {huddle.attendance.length} attended
          {absent.length > 0 ? `. Absent: ${absent.map((a) => `${names.get(a.user_id) ?? 'a former team member'}${a.reason ? ` (${a.reason})` : ''}`).join(', ')}` : ''}
        </dd>
      </div>
    </dl>
  );
}

export default async function HuddlesPage({ searchParams }: { searchParams: Promise<{ team?: string }> }) {
  const user = await requireUser();
  const leader = isLeader(user);
  const zone = await getTimezone();
  const now = new Date();
  const day = dayKey(now, zone);
  const chapter10 = chapterMarkdown('10');
  const theme = themeForDay(chapter10, day);
  const names = new Map((await query<{ id: number; name: string }>(`select id, name from users`)).rows.map((row) => [row.id, row.name]));

  if (!leader) {
    // A rep reads today's sheet from their own manager (or from top management), for the whole team or for their role.
    const mine: Team[] = ['all', ...(user.roles.includes('setter') ? (['setters'] as const) : []), ...(user.roles.includes('closer') ? (['closers'] as const) : [])];
    const { rows } = await query<Huddle>(
      `${SELECT} where h.day = $1 and h.team = any($2) and (h.manager_id = $3 or m.roles && array['exec']::text[]) order by h.id`,
      [day, mine, user.managerId ?? 0],
    );
    return (
      <>
        <PageHeader title="Today's huddle" description={`${weekdayName(day)} ${formatDate(now, zone)}${theme ? `. Theme: ${theme.theme}.` : '.'} Read-only.`} />
        {rows.length === 0 ? (
          <EmptyState title="No huddle sheet has been saved today">Your manager saves the run sheet before or after the huddle.</EmptyState>
        ) : (
          rows.map((huddle) => (
            <section key={huddle.id} className="panel">
              <div className="panel-body">
                <h2>{TEAM_LABELS[huddle.team]}, run by {huddle.manager_name}</h2>
                <Sheet huddle={huddle} names={names} />
              </div>
            </section>
          ))
        )}
      </>
    );
  }

  const params = await searchParams;
  const team: Team = TEAMS.includes(params.team as Team) ? (params.team as Team) : 'all';
  const [reps, placeholderValues, today, history] = await Promise.all([
    listReps(user),
    placeholders(),
    query<Huddle>(`${SELECT} where h.day = $1 and h.team = $2 and h.manager_id = $3`, [day, team, user.id]),
    query<Huddle>(`${SELECT} where h.day < $1 and ($2::boolean or h.manager_id = $3) order by h.day desc, h.id desc limit 40`, [day, isExec(user), user.id]),
  ]);
  const saved = today.rows[0];
  const inTeam = reps.filter((rep) => team === 'all' || rep.roles.includes(team === 'setters' ? 'setter' : 'closer'));
  const inline = (text: string) => renderMarkdown(text, placeholderValues).trim().replace(/^<p>/, '').replace(/<\/p>$/, '');

  return (
    <>
      <PageHeader title="Huddles" description={`${weekdayName(day)} ${formatDate(now, zone)} (${zone}). Today's run sheet and the history.`} />
      <TeamTabs current="huddles" />
      <nav className="subnav status-tabs" aria-label="Which team">
        {TEAMS.map((key) => (
          <Link key={key} href={`/team/huddles?team=${key}`} aria-current={key === team ? 'page' : undefined}>{TEAM_LABELS[key]}</Link>
        ))}
      </nav>
      <div className="split">
        <div className="split-main">
          <h2 className="section-title">Today&apos;s run sheet: {TEAM_LABELS[team].toLowerCase()}</h2>
          <p className={saved ? 'notice notice-good' : 'muted'} data-testid="huddle-state">
            {saved ? 'Saved. Your reps can read it; you can keep editing it today.' : 'Not saved yet. The theme is filled in from the playbook for the weekday.'}
          </p>
          <HuddleForm
            key={`${team}-${saved?.id ?? 'new'}`}
            day={day}
            agenda={huddleAgenda(chapter10).map((row) => inline(row.item))}
            themeHint={theme ? `${theme.day}: ${theme.what}` : `The playbook's rotation has no theme for ${weekdayName(day)}.`}
            values={{
              team,
              theme: saved ? (saved.theme ?? '') : (theme?.theme ?? ''),
              shout_outs: saved?.shout_outs ?? [],
              customer_result: saved?.customer_result ?? '',
              training_focus: saved?.training_focus ?? '',
              role_play_notes: saved?.role_play_notes ?? '',
              attendance: inTeam.map((rep) => {
                const entry = saved?.attendance.find((a) => a.user_id === rep.id);
                return { user_id: rep.id, name: rep.name, present: entry ? entry.present : true, reason: entry?.reason ?? '' };
              }),
            }}
          />
          <h2 className="section-title">History</h2>
          {history.rows.length === 0 ? (
            <EmptyState title="No earlier huddle sheets" />
          ) : (
            history.rows.map((huddle) => (
              <details key={huddle.id} className="panel" data-history={huddle.day}>
                <summary>
                  {weekdayName(huddle.day)} {formatDate(`${huddle.day}T12:00:00Z`, 'UTC')}: {huddle.theme ?? 'no theme'} ({TEAM_LABELS[huddle.team].toLowerCase()}, {huddle.manager_name})
                </summary>
                <div className="panel-body"><Sheet huddle={huddle} names={names} /></div>
              </details>
            ))
          )}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="10" heading="Weekday themes" open />
          <ScriptPanel chapter="10" heading="Huddle run sheet" />
          <ScriptPanel chapter="10" heading="Shout-outs name the behaviour" />
          <ScriptPanel chapter="10" heading="The role-play step" />
        </aside>
      </div>
    </>
  );
}
