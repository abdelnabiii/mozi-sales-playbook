// Opting a lead out, and reversing it. Shared by the lead page and the closer's call screen. Server-only.
import { statusAfterOptOutReversal } from './corrections.ts';

type Client = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> }; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * Opted out: out of every queue, and any appointment still in the calendar is cancelled. The status
 * the lead had is stored so a reversal can restore it. Run inside a transaction.
 */
export async function optOut(client: Client, leadId: number): Promise<void> {
  await client.query(
    `update leads
        set status_before_opt_out = case when status = 'opted_out' then status_before_opt_out else status end,
            status = 'opted_out', do_not_contact = true, updated_at = now()
      where id = $1`,
    [leadId],
  );
  await client.query(`update appointments set status = 'cancelled' where lead_id = $1 and status = 'scheduled'`, [leadId]);
}

/**
 * Reverse an opt-out: the lead may be contacted again and returns to the status stored when it
 * opted out. Appointments the opt-out cancelled stay cancelled. Pass `status` to set a status
 * worked out by the caller instead (a corrected call outcome). Returns the status before and
 * after. Run inside a transaction; the caller checks the role and writes the audit entry.
 */
export async function reverseOptOut(client: Client, leadId: number, status?: string): Promise<{ before: string; after: string } | null> {
  const { rows } = await client.query(`select status, do_not_contact, status_before_opt_out from leads where id = $1 for update`, [leadId]);
  const lead = rows[0] as { status: string; do_not_contact: boolean; status_before_opt_out: string | null } | undefined;
  if (!lead) return null;
  let after = status;
  if (after === undefined) {
    const { rows: counts } = await client.query(
      `select count(*) filter (where status = 'scheduled')::int as scheduled, count(*)::int as total from appointments where lead_id = $1`,
      [leadId],
    );
    after = statusAfterOptOutReversal(lead.status_before_opt_out, { scheduled: counts[0].scheduled > 0, anyAppointment: counts[0].total > 0 });
  }
  await client.query(`update leads set status = $2, do_not_contact = false, status_before_opt_out = null, updated_at = now() where id = $1`, [leadId, after]);
  return { before: lead.status, after };
}
