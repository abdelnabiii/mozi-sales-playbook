'use server';

import { revalidatePath } from 'next/cache';
import type { ActionState } from '@/lib/action-state';
import { fail } from '@/lib/action-state';
import { requireRole } from '@/lib/auth';
import type { ImportField, ImportLead } from '@/lib/csv';
import { IMPORT_MAX_BYTES, parseLeadCsv } from '@/lib/csv';
import { withTransaction } from '@/lib/db';
import { findDuplicateLead, insertLead, isActiveWithRole, lockLeadInserts } from '@/lib/lead-data';

const PREVIEW_ROWS = 10;

export type ImportPreview = {
  step: 'preview';
  total: number;
  valid: number;
  invalid: number;
  duplicatesInFile: number;
  mapped: ImportField[];
  ignoredHeaders: string[];
  /** The first rows of the file. */
  rows: { row: number; lead: ImportLead; errors: string[]; duplicateInFile: boolean }[];
  /** Every row with an error, by row number, beyond those in `rows`. */
  moreErrors: { row: number; errors: string[] }[];
};
export type ImportDone = { step: 'done'; imported: number; duplicates: number; invalid: number };
export type ImportState = ActionState<ImportPreview | ImportDone>;

/**
 * One action for both steps. `intent=preview` validates and shows the first
 * rows; `intent=import` validates again and writes. Nothing is trusted from
 * the preview: the file text is re-read each time.
 */
export async function importLeadsAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const user = await requireRole('manager', 'exec');
  const csv = String(formData.get('csv') ?? '');
  const intent = formData.get('intent') === 'import' ? 'import' : 'preview';
  const setterText = String(formData.get('setterId') ?? '').trim();
  if (csv.trim() === '') return fail('Choose a CSV file first.');
  if (csv.length > IMPORT_MAX_BYTES) return fail('The file is too large. Split it into files of under 700 KB.');
  if (!/^\d{0,15}$/.test(setterText)) return fail('Choose a setter from the list.');
  const setterId = setterText === '' ? null : Number(setterText);
  if (setterId !== null && !(await isActiveWithRole(setterId, 'setter'))) {
    return fail('Check the highlighted fields.', { setterId: 'Choose an active setter.' });
  }

  const parsed = parseLeadCsv(csv);
  if (!parsed.ok) return fail(parsed.error);
  const valid = parsed.rows.filter((row) => row.errors.length === 0 && !row.duplicateInFile);
  const invalid = parsed.rows.filter((row) => row.errors.length > 0);
  const duplicatesInFile = parsed.rows.filter((row) => row.duplicateInFile).length;

  if (intent === 'preview') {
    return {
      ok: true,
      data: {
        step: 'preview',
        total: parsed.rows.length,
        valid: valid.length,
        invalid: invalid.length,
        duplicatesInFile,
        mapped: parsed.mapped,
        ignoredHeaders: parsed.ignoredHeaders,
        rows: parsed.rows.slice(0, PREVIEW_ROWS),
        moreErrors: invalid.filter((row) => row.row > PREVIEW_ROWS + 1).slice(0, 50).map(({ row, errors }) => ({ row, errors })),
      },
    };
  }

  if (valid.length === 0) return fail('No row in the file can be imported.');
  const counts = await withTransaction(async (client) => {
    await lockLeadInserts(client);
    let imported = 0;
    let duplicates = duplicatesInFile;
    for (const row of valid) {
      if ((await findDuplicateLead(row.lead.email, row.lead.phone, client)) !== null) {
        duplicates += 1;
        continue;
      }
      await insertLead(
        {
          ...row.lead,
          setter_id: setterId,
          // A lead that opted in starts its cadence from the moment it is imported.
          opted_in_at: row.lead.source === 'opt_in' ? new Date() : null,
          created_by: user.id,
        },
        client,
      );
      imported += 1;
    }
    return { imported, duplicates };
  });

  revalidatePath('/leads');
  revalidatePath('/setter');
  return {
    ok: true,
    message: `Imported ${counts.imported} ${counts.imported === 1 ? 'lead' : 'leads'}. Skipped ${counts.duplicates} as duplicates and ${invalid.length} with errors.`,
    data: { step: 'done', imported: counts.imported, duplicates: counts.duplicates, invalid: invalid.length },
  };
}
