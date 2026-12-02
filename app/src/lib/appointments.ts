// Appointments: the vocabulary and the access rule. Pure, so pages, actions and tests share it.
import { hasRole } from './roles.ts';

export const APPOINTMENT_STATUSES = ['scheduled', 'held', 'no_show', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Scheduled',
  held: 'Held',
  no_show: 'No-show',
  cancelled: 'Cancelled',
};
export const APPOINTMENT_STATUS_TONES: Record<AppointmentStatus, 'neutral' | 'accent' | 'good' | 'warn' | 'bad'> = {
  scheduled: 'accent',
  held: 'good',
  no_show: 'warn',
  cancelled: 'neutral',
};

/** The four outcome tags every call ends with (playbook chapter 06). */
export const OUTCOMES = ['closed', 'next_meeting', 'pipeline', 'opted_out'] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const OUTCOME_TAG_LABELS: Record<Outcome, string> = {
  closed: 'Closed',
  next_meeting: 'Next meeting',
  pipeline: 'Pipeline',
  opted_out: 'Opted out',
};

export const KIND_LABELS: Record<string, string> = { first: 'First meeting', follow_up: 'Follow-up' };
export const BOOKED_BY_LABELS: Record<string, string> = { setter: 'a setter', buyer: 'the buyer', closer: 'the closer' };

export type AccessUser = { id: number; roles: readonly string[] };
/** What the rule needs: the appointment's closer and setter, and the manager each reports to. */
export type AppointmentOwnership = {
  closer_id: number | null;
  setter_id: number | null;
  closer_manager_id?: number | null;
  setter_manager_id?: number | null;
};

/** An appointment is visible to its closer, its setter, their managers, and top management. */
export function canAccessAppointment(user: AccessUser | null | undefined, a: AppointmentOwnership | null | undefined): boolean {
  if (!user || !a) return false;
  if (hasRole(user, 'exec')) return true;
  if (hasRole(user, 'closer') && a.closer_id === user.id) return true;
  if (hasRole(user, 'setter') && a.setter_id === user.id) return true;
  if (hasRole(user, 'manager')) {
    if (a.closer_id === user.id || a.setter_id === user.id) return true;
    if (a.closer_id !== null && a.closer_manager_id === user.id) return true;
    if (a.setter_id !== null && a.setter_manager_id === user.id) return true;
  }
  return false;
}

/** Who may run the call screen's actions: the closer, the closer's manager, and top management. The setter reads only. */
export function canActOnAppointment(user: AccessUser | null | undefined, a: AppointmentOwnership | null | undefined): boolean {
  if (!user || !a) return false;
  if (hasRole(user, 'exec')) return true;
  if (hasRole(user, 'closer') && a.closer_id === user.id) return true;
  if (hasRole(user, 'manager') && a.closer_id !== null && (a.closer_manager_id === user.id || a.closer_id === user.id)) return true;
  return false;
}
