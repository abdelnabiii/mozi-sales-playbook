// The rep's daily checklist (playbook chapter 10, "The rep's daily checklist").
// The five items are read from the playbook table, so their wording is never retyped here.
import { extractSection, getChapterSource } from './content.ts';

/** The daily_checklists columns, in the order of the playbook's five items. */
export const CHECKLIST_COLUMNS = ['study', 'role_play', 'call_review', 'exercise', 'dial_block'] as const;
export type ChecklistColumn = (typeof CHECKLIST_COLUMNS)[number];
export type ChecklistValues = Record<ChecklistColumn, boolean>;
export const EMPTY_CHECKLIST: ChecklistValues = { study: false, role_play: false, call_review: false, exercise: false, dial_block: false };

/** The exercise item is the source team's practice, not a requirement of the system: it is optional. */
export const OPTIONAL_COLUMNS: readonly ChecklistColumn[] = ['exercise'];

export type ChecklistItem = { column: ChecklistColumn; label: string; standard: string; notes: string; optional: boolean };

/** The numbered rows ("1. Study | standard | notes") of the checklist table, in order. */
export function parseChecklistTable(sectionMarkdown: string): { n: number; label: string; standard: string; notes: string }[] {
  const rows: { n: number; label: string; standard: string; notes: string }[] = [];
  for (const line of sectionMarkdown.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    const match = /^(\d+)\.\s+(.+)$/.exec(cells[0] ?? '');
    if (!match) continue;
    rows.push({ n: Number(match[1]), label: match[2], standard: cells[1] ?? '', notes: cells[2] ?? '' });
  }
  return rows.sort((a, b) => a.n - b.n);
}

/** The five items with the playbook's own labels, standards and notes. Falls back to the column names if the table is missing. */
export function checklistItems(): ChecklistItem[] {
  const chapter = getChapterSource('10');
  const section = chapter ? extractSection(chapter.markdown, "The rep's daily checklist") : null;
  const rows = section ? parseChecklistTable(section) : [];
  return CHECKLIST_COLUMNS.map((column, index) => {
    const row = rows.find((r) => r.n === index + 1);
    return {
      column,
      label: row?.label ?? column.replace('_', ' '),
      standard: row?.standard ?? '',
      notes: row?.notes ?? '',
      optional: OPTIONAL_COLUMNS.includes(column),
    };
  });
}

/** How many of the required items are ticked, out of how many. */
export function checklistProgress(values: ChecklistValues): { done: number; of: number } {
  const required = CHECKLIST_COLUMNS.filter((column) => !OPTIONAL_COLUMNS.includes(column));
  return { done: required.filter((column) => values[column]).length, of: required.length };
}
