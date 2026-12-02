import Link from 'next/link';
import { ActionForm } from '@/components/ActionForm';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { Table } from '@/components/Table';
import { requireRole } from '@/lib/auth';
import { query } from '@/lib/db';
import { isExec } from '@/lib/roles';
import { getTimezone } from '@/lib/settings';
import { dayKey, formatDate } from '@/lib/time';
import { bootcampDay } from '@/lib/training';
import { chapter09, dailyReadingsMinimum, isSourceReadingsFigure, listCohorts } from '@/lib/training-data';
import { sourceDailyReadings } from '@/lib/content-tables';
import { createCohortAction, saveReadingsMinimumAction } from './actions';

export const metadata = { title: 'Training' };

export default async function TrainingPage() {
  const user = await requireRole('manager', 'exec');
  const [zone, cohorts, minimum, managers] = await Promise.all([
    getTimezone(),
    listCohorts(user),
    dailyReadingsMinimum(),
    isExec(user) ? query<{ id: number; name: string }>(`select id, name from users where active and roles && array['manager', 'exec']::text[] order by lower(name)`) : null,
  ]);
  const today = dayKey(new Date(), zone);

  return (
    <>
      <PageHeader title="Training" description="Bootcamp cohorts: who is in each one, the day-by-day agenda, each member's days, the script graduation test and the day-8 survey." />
      <div className="split">
        <div className="split-main">
          <h2 className="section-title">Cohorts</h2>
          {cohorts.length === 0 ? (
            <EmptyState title="No cohorts yet">Create one below. Where cash allows, the playbook hires and trains in groups.</EmptyState>
          ) : (
            <Table head={['Cohort', 'Track', 'Starts', 'Today', 'Members', 'Manager']}>
              {cohorts.map((cohort) => {
                const day = cohort.track === 'setter' ? bootcampDay(cohort.start_date, today) : null;
                return (
                  <tr key={cohort.id} data-cohort-id={cohort.id}>
                    <td><Link href={`/training/${cohort.id}`}>{cohort.name}</Link></td>
                    <td>{cohort.track === 'setter' ? 'Setter bootcamp' : 'Closer bootcamp'}</td>
                    <td>{formatDate(`${cohort.start_date}T12:00:00Z`, 'UTC')}</td>
                    <td>{day === null ? <span className="muted">{cohort.start_date > today ? 'Not started' : 'Outside the 14 days'}</span> : `Day ${day}`}</td>
                    <td className="num">{cohort.members}</td>
                    <td>{cohort.manager_name}</td>
                  </tr>
                );
              })}
            </Table>
          )}

          <h2 className="section-title">Create a cohort</h2>
          <ActionForm action={createCohortAction} submitLabel="Create cohort" name="create-cohort">
            <div className="form-grid">
              <div className="field"><label htmlFor="cohort-name">Cohort name</label><input id="cohort-name" name="name" required maxLength={120} /></div>
              <div className="field"><label htmlFor="cohort-start">Start date (day 1)</label><input id="cohort-start" name="start_date" type="date" required /><p className="field-hint">Day 0 is the weekend before. Days are counted as calendar days from this date.</p></div>
              <div className="field">
                <label htmlFor="cohort-track">Track</label>
                <select id="cohort-track" name="track" defaultValue="setter">
                  <option value="setter">Setter bootcamp (14 days)</option>
                  <option value="closer">Closer bootcamp (7 days)</option>
                </select>
              </div>
              {managers ? (
                <div className="field">
                  <label htmlFor="cohort-manager">Manager</label>
                  <select id="cohort-manager" name="manager_id" defaultValue="">
                    <option value="">Me</option>
                    {managers.rows.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
                  </select>
                </div>
              ) : <input type="hidden" name="manager_id" value="" />}
            </div>
          </ActionForm>
          <h2 className="section-title">Daily script reading</h2>
          <p className="muted" data-testid="readings-minimum">
            Daily minimum of script readings: {minimum === null ? 'not set' : minimum}
            {isSourceReadingsFigure(minimum) ? <> <span className="source-figure">source team&apos;s figure</span></> : null}.{isExec(user) ? '' : ' Top management can change it.'}
          </p>
          {isExec(user) ? (
            <ActionForm action={saveReadingsMinimumAction} submitLabel="Save minimum" className="inline-form" name="readings-minimum" small>
              <div className="field">
                <label htmlFor="daily-readings">Daily minimum of script readings</label>
                <input id="daily-readings" name="daily_script_readings" className="small-input" inputMode="numeric" maxLength={3} defaultValue={minimum === null ? '' : String(minimum)} />
                <p className="field-hint">The default of {sourceDailyReadings(chapter09()) ?? ''} is the source team&apos;s figure. Clear it to record readings without a minimum.</p>
              </div>
            </ActionForm>
          ) : null}
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="09" heading="The 14-day bootcamp, day by day" open />
          <ScriptPanel chapter="09" heading="Daily script reading" />
          <ScriptPanel chapter="09" heading="Three one-to-ones a day" />
          <ScriptPanel chapter="09" heading="Closer bootcamp" />
        </aside>
      </div>
    </>
  );
}
