import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { Badge } from '@/components/Badge';
import { LinkButton } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Md } from '@/components/Md';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireUser } from '@/lib/auth';
import { bootcampAgenda, bootcampOneToOnes, closerBootcampPeriods } from '@/lib/content-tables';
import { getTimezone, placeholders } from '@/lib/settings';
import { listReps } from '@/lib/team-data';
import { dayKey, formatDate } from '@/lib/time';
import { bootcampDay, cohortDays, MEMBER_STATUS_LABELS } from '@/lib/training';
import { chapter09, dailyReadingsMinimum, dayRecords, isSourceReadingsFigure, listMembers, requireCohort, testRecords } from '@/lib/training-data';
import { addMemberAction, saveBootcampDayAction } from '../actions';

export const metadata = { title: 'Cohort' };

export default async function CohortPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string }> }) {
  const user = await requireUser();
  const cohort = await requireCohort(user, (await params).id);
  const query_ = await searchParams;
  const [zone, team, members, reps, minimum] = await Promise.all([getTimezone(), placeholders(), listMembers(cohort.id), listReps(user), dailyReadingsMinimum()]);
  const memberIds = members.map((m) => m.id);
  const [records, tests] = await Promise.all([dayRecords(memberIds), testRecords(memberIds)]);
  const md = chapter09();
  const setterTrack = cohort.track === 'setter';
  const agenda = setterTrack ? bootcampAgenda(md) : [];
  const meetings = bootcampOneToOnes(md);
  const days = cohortDays(cohort.track);
  const today = setterTrack ? bootcampDay(cohort.start_date, dayKey(new Date(), zone)) : null;
  const asked = Number(query_.day);
  const day = days.includes(asked) && /^\d{1,2}$/.test(query_.day ?? '') ? asked : (today ?? days[0]);
  const row = agenda.find((a) => a.day === day);
  const record = (memberId: number, d: number) => records.find((r) => r.member_id === memberId && r.day_number === d);
  const candidates = reps.filter((rep) => !members.some((m) => m.user_id === rep.id));
  const o2o = ['start', 'middle', 'end'] as const;

  return (
    <>
      <PageHeader
        title={cohort.name}
        description={`${setterTrack ? 'Setter bootcamp' : 'Closer bootcamp'} starting ${formatDate(`${cohort.start_date}T12:00:00Z`, 'UTC')}, run by ${cohort.manager_name ?? 'nobody'}.${today === null ? '' : ` Today is day ${today}.`}`}
        actions={<><LinkButton href={`/training/${cohort.id}/survey`}>Day-8 survey</LinkButton><LinkButton href="/training">All cohorts</LinkButton></>}
      />

      <section aria-labelledby="members-title">
        <h2 id="members-title" className="section-title">Members</h2>
        {members.length === 0 ? (
          <EmptyState title="Nobody is in this cohort yet">Add the new starters below.</EmptyState>
        ) : (
          <Table head={['Member', 'Status', 'Days recorded', 'Script test', 'Survey', '']}>
            {members.map((member) => {
              const mine = tests.filter((t) => t.member_id === member.id);
              const last = mine[mine.length - 1];
              return (
                <tr key={member.id} data-member-id={member.id}>
                  <td><Link href={`/training/${cohort.id}/members/${member.id}`}>{member.name}</Link></td>
                  <td>{MEMBER_STATUS_LABELS[member.status] ?? member.status}</td>
                  <td className="num">{records.filter((r) => r.member_id === member.id).length}</td>
                  <td data-test-result>{last ? <>{last.passed ? <Badge tone="good">Passed</Badge> : <Badge tone="bad">Not passed</Badge>} <span className="muted">attempt {last.attempt}</span></> : <span className="muted">Not taken</span>}</td>
                  <td>{member.survey_submitted_at ? <Badge tone="good">Answered</Badge> : <span className="muted">Not answered</span>}</td>
                  <td className="cell-actions"><Link href={`/training/${cohort.id}/members/${member.id}`}>Test and record</Link></td>
                </tr>
              );
            })}
          </Table>
        )}
        <ActionForm action={addMemberAction} submitLabel="Add to cohort" className="inline-form" name="add-member">
          <input type="hidden" name="cohort_id" value={cohort.id} />
          <div className="field">
            <label htmlFor="add-member">Add a member</label>
            <select id="add-member" name="user_id" defaultValue="">
              <option value="">Choose a person you manage</option>
              {candidates.map((rep) => <option key={rep.id} value={rep.id}>{rep.name}</option>)}
            </select>
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="day-title" data-section="day-grid">
        <h2 id="day-title" className="section-title">Record a day</h2>
        <nav className="subnav status-tabs" aria-label="Bootcamp day">
          {days.map((d) => (
            <Link key={d} href={`/training/${cohort.id}?day=${d}`} aria-current={d === day ? 'page' : undefined}>
              Day {d}{d === today ? ' (today)' : ''}
            </Link>
          ))}
        </nav>
        {row ? (
          <div className="panel" data-agenda-day={row.day}>
            <div className="panel-body">
              <h3>Day {row.day}: <Md text={row.focus} values={team} /> {row.constructed ? <Badge tone="warn">Constructed, not from the source</Badge> : null}</h3>
              <dl className="facts">
                <div><dt>Activities</dt><dd><Md text={row.activities} values={team} /></dd></div>
                <div><dt>Manager touchpoints</dt><dd><Md text={row.touchpoints} values={team} /></dd></div>
                <div><dt>Exit check</dt><dd><Md text={row.exitCheck} values={team} /></dd></div>
              </dl>
            </div>
          </div>
        ) : null}
        {members.length > 0 ? (
          <ActionForm key={day} action={saveBootcampDayAction} submitLabel={`Save day ${day}`} name="bootcamp-day" className="stack">
            <input type="hidden" name="cohort_id" value={cohort.id} />
            <input type="hidden" name="day" value={day} />
            <Table
              caption={`Day ${day}. Daily minimum of script readings: ${minimum === null ? 'not set' : minimum}${isSourceReadingsFigure(minimum) ? " (source team's figure)" : ''}.`}
              head={['Member', 'Attended', 'Script readings', ...meetings.map((m) => `One-to-one: ${m.meeting.toLowerCase()}`), 'Exit check', 'Notes']}
            >
              {members.map((member) => {
                const r = record(member.id, day);
                return (
                  <tr key={member.id} data-member-row={member.id}>
                    <td>{member.name}</td>
                    <td><input type="checkbox" name={`attended_${member.id}`} defaultChecked={r?.attended === true} aria-label={`${member.name} attended`} /></td>
                    <td>
                      <input name={`readings_${member.id}`} className="small-input" inputMode="numeric" maxLength={3} defaultValue={r ? String(r.script_readings) : ''} aria-label={`${member.name} script readings`} />
                      {r && minimum !== null ? <span className="muted"> {r.script_readings >= minimum ? 'at or above the minimum' : 'below the minimum'}</span> : null}
                    </td>
                    {o2o.map((key, i) => (
                      <td key={key}><input type="checkbox" name={`o2o_${key}_${member.id}`} defaultChecked={r?.[`one_to_one_${key}`] === true} aria-label={`${member.name} one-to-one ${meetings[i]?.meeting.toLowerCase() ?? key}`} /></td>
                    ))}
                    <td>
                      <select name={`exit_${member.id}`} defaultValue={r?.exit_check_passed === true ? 'pass' : r?.exit_check_passed === false ? 'not' : ''} aria-label={`${member.name} exit check`}>
                        <option value="">Not checked</option>
                        <option value="pass">Passed</option>
                        <option value="not">Not passed</option>
                      </select>
                    </td>
                    <td><input name={`notes_${member.id}`} maxLength={1000} defaultValue={r?.notes ?? ''} aria-label={`${member.name} notes`} /></td>
                  </tr>
                );
              })}
            </Table>
          </ActionForm>
        ) : null}
      </section>

      {members.length > 0 ? (
        <section aria-labelledby="overview-title">
          <h2 id="overview-title" className="section-title">Every day at a glance</h2>
          <Table caption="Each cell: script readings, then one-to-ones done of three. A dash is a day not recorded; (absent) marks a day not attended." head={['Member', ...days.map((d) => `D${d}`)]}>
            {members.map((member) => (
              <tr key={member.id}>
                <td>{member.name}</td>
                {days.map((d) => {
                  const r = record(member.id, d);
                  const done = r ? [r.one_to_one_start, r.one_to_one_middle, r.one_to_one_end].filter(Boolean).length : 0;
                  return (
                    <td key={d} className={r && d > 0 && minimum !== null && r.attended && r.script_readings < minimum ? 'num cell-alert' : 'num'} data-day-cell={`${member.id}-${d}`}>
                      {r ? `${r.script_readings} · ${done}/3${r.attended === false ? ' (absent)' : ''}${r.exit_check_passed === true ? ' (exit passed)' : ''}` : '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </Table>
        </section>
      ) : null}

      <section aria-labelledby="agenda-title">
        <h2 id="agenda-title" className="section-title">The agenda</h2>
        {setterTrack ? (
          <Table head={['Day', 'Focus', 'Activities', 'Manager touchpoints', 'Exit check']}>
            {agenda.map((a) => (
              <tr key={a.day} data-agenda-row={a.day} data-constructed={a.constructed ? 'yes' : 'no'}>
                <td><Md text={a.label} />{a.constructed ? <><br /><Badge tone="warn">Constructed</Badge></> : null}</td>
                <td><Md text={a.focus} values={team} /></td>
                <td><Md text={a.activities} values={team} /></td>
                <td><Md text={a.touchpoints} values={team} /></td>
                <td><Md text={a.exitCheck} values={team} /></td>
              </tr>
            ))}
          </Table>
        ) : (
          <>
            <p className="muted">The source gives the closer bootcamp no day-by-day breakdown. The grid above records days 1 to 7.</p>
            <Table head={['Period', 'What happens', 'Who leads']}>
              {closerBootcampPeriods(md).map((p) => (
                <tr key={p.period}><td>{p.period}</td><td><Md text={p.what} values={team} /></td><td><Md text={p.lead} values={team} /></td></tr>
              ))}
            </Table>
          </>
        )}
        {setterTrack ? <p className="muted">Days 0 to 7 are as the source describes them. Days 8 to 14 are the playbook&apos;s constructed plan, built from the three activity types the source names; the exit checks before day 7 are also constructed.</p> : null}
        <ScriptPanel chapter="09" heading="A typical bootcamp day" />
        <ScriptPanel chapter="09" heading="The day 6 and day 7 numbering" />
        <ScriptPanel chapter="09" heading={setterTrack ? 'Role-play procedure' : 'Setter to closer'} />
      </section>
    </>
  );
}
