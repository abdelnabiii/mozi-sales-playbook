// Test records. A lead marked `is_test` is a practice or demonstration record: its attempts,
// appointments, sales and referral asks are test records too, and none of them may reach a metric.
// Every shared metric query takes its exclusion from here, so no page has to remember it. Pure.

/**
 * SQL condition that is true when the row's lead is not a test lead. `alias` is the alias of a
 * table with a `lead_id` column (contact_attempts, appointments, sales, message_log, call_notes).
 */
export const notTestLead = (alias: string, column = 'lead_id'): string =>
  `not exists (select 1 from leads test_lead where test_lead.id = ${alias}.${column} and test_lead.is_test)`;

/** The same for a query that already has the leads table under `alias`. */
export const notTest = (alias = 'l'): string => `not ${alias}.is_test`;

/** Who may mark or unmark a lead as a test: a manager or top management. Anyone may tick it when adding a lead by hand. */
export const canMarkTest = (user: { roles: readonly string[] } | null | undefined): boolean =>
  Boolean(user && (user.roles.includes('manager') || user.roles.includes('exec')));
