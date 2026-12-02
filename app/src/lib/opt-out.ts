// Opting a lead out, shared by the lead page and the closer's call screen. Server-only.
type Client = { query: (text: string, params?: unknown[]) => Promise<unknown> };

/** Opted out: out of every queue, and any appointment still in the calendar is cancelled. Run inside a transaction. */
export async function optOut(client: Client, leadId: number): Promise<void> {
  await client.query(`update leads set status = 'opted_out', do_not_contact = true, updated_at = now() where id = $1`, [leadId]);
  await client.query(`update appointments set status = 'cancelled' where lead_id = $1 and status = 'scheduled'`, [leadId]);
}
