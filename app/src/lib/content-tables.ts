// Tables and lists read out of the playbook chapters, so screens never retype them.
// Pure: every function takes the chapter's Markdown. Load it with getChapterSource() from content.ts.
import { extractSection, slugify } from './content.ts';

export type MdTable = { head: string[]; rows: string[][] };

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

/** Every pipe table in a block of Markdown, in order. Fenced code is skipped. */
export function parseTables(markdown: string): MdTable[] {
  const tables: MdTable[] = [];
  let current: MdTable | null = null;
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
      fenced = !fenced;
      current = null;
      continue;
    }
    if (fenced || !line.trim().startsWith('|')) {
      current = null;
      continue;
    }
    const cells = splitRow(line);
    if (!current) {
      current = { head: cells, rows: [] };
      tables.push(current);
    } else if (cells.every((cell) => /^:?-{3,}:?$/.test(cell))) {
      // The separator line under the heading row.
    } else {
      current.rows.push(cells);
    }
  }
  return tables.filter((table) => table.rows.length > 0);
}

/** The first table under a heading, or null. */
export function sectionTable(chapter: string, heading: string): MdTable | null {
  const section = extractSection(chapter, heading);
  return section ? (parseTables(section)[0] ?? null) : null;
}

/** The items of the first numbered list in a block: "1. text" lines, in order. */
export function parseNumberedList(markdown: string): string[] {
  const items: string[] = [];
  for (const line of markdown.split('\n')) {
    const match = /^\s*(\d+)\.\s+(.+)$/.exec(line);
    if (match) items.push(match[2].trim());
    else if (items.length > 0 && line.trim() !== '' && !/^\s+/.test(line)) break;
  }
  return items;
}

/** The items of the first bulleted list in a block. */
export function parseBulletList(markdown: string): string[] {
  const items: string[] = [];
  for (const line of markdown.split('\n')) {
    const match = /^\s*-\s+(.+)$/.exec(line);
    if (match) items.push(match[1].trim());
    else if (items.length > 0 && line.trim() !== '') break;
  }
  return items;
}

// ---------- chapter 10 ----------

export type ScorecardCriterion = { key: string; stage: string; criterion: string };

/** The scorecard criteria by script stage (chapter 10). The closing "Result" row is not a criterion. */
export function scorecardCriteria(chapter10: string): ScorecardCriterion[] {
  const table = sectionTable(chapter10, 'Call review scorecard by script stage');
  if (!table) return [];
  const counts = new Map<string, number>();
  const out: ScorecardCriterion[] = [];
  for (const [stage, criterion, score] of table.rows) {
    if (!stage || !criterion || !/\[SCORE\]/.test(score ?? '')) continue;
    const n = (counts.get(stage) ?? 0) + 1;
    counts.set(stage, n);
    out.push({ key: `${slugify(stage)}-${n}`, stage, criterion });
  }
  return out;
}

/** The script stages of the scorecard, in script order. */
export function scorecardStages(criteria: readonly ScorecardCriterion[]): string[] {
  return [...new Set(criteria.map((c) => c.stage))];
}

export type WeekdayTheme = { day: string; theme: string; what: string };

/** The huddle's weekday themes (chapter 10), Monday first. */
export function weekdayThemes(chapter10: string): WeekdayTheme[] {
  const table = sectionTable(chapter10, 'Weekday themes');
  return (table?.rows ?? []).map(([day, theme, what]) => ({ day, theme: theme ?? '', what: what ?? '' }));
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The weekday name of a YYYY-MM-DD key. */
export function weekdayName(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** The theme for a day, or null when the playbook's rotation has no row for that weekday. */
export function themeForDay(chapter10: string, dayKey: string): WeekdayTheme | null {
  const name = weekdayName(dayKey).toLowerCase();
  return weekdayThemes(chapter10).find((row) => row.day.toLowerCase() === name) ?? null;
}

export type ManagerChecklistItem = { key: string; block: string; item: string };

/** The manager's daily checklist (chapter 10): one entry per row of the table. */
export function managerChecklist(chapter10: string): ManagerChecklistItem[] {
  const table = sectionTable(chapter10, 'Manager daily checklist');
  const seen = new Map<string, number>();
  return (table?.rows ?? [])
    .filter(([block, item]) => block && item)
    .map(([block, item]) => {
      const base = slugify(`${block} ${item}`).slice(0, 70);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { key: n === 1 ? base : `${base}-${n}`, block, item };
    });
}

/** The huddle's four agenda items (chapter 10, "The daily huddle" > "Agenda"). */
export function huddleAgenda(chapter10: string): { item: string; lead: string; timing: string }[] {
  const huddle = extractSection(chapter10, 'The daily huddle');
  const agenda = huddle ? extractSection(`## x\n${huddle}`, 'Agenda') : null;
  const table = agenda ? parseTables(agenda)[0] : null;
  return (table?.rows ?? []).map(([, item, lead, timing]) => ({ item: item ?? '', lead: lead ?? '', timing: timing ?? '' }));
}

/** The five parts of the one-to-one agenda (chapter 10): "1. **Title.** text". */
export function oneToOneAgenda(chapter10: string): { title: string; text: string }[] {
  const section = extractSection(chapter10, 'The weekly one-to-one');
  const agenda = section ? extractSection(`## x\n${section}`, 'Agenda') : null;
  return parseNumberedList(agenda ?? '').map((item) => {
    const match = /^\*\*(.+?)\.?\*\*\s*(.*)$/.exec(item);
    return match ? { title: match[1], text: match[2] } : { title: item, text: '' };
  });
}

/** Pipeline inspection (chapter 10, block 8): the three questions and the five things to look for. */
export function pipelineInspection(chapter10: string): { questions: string[]; lookFor: string[] } {
  const section = extractSection(chapter10, 'Block 8: pipeline inspection') ?? '';
  return { questions: parseNumberedList(section), lookFor: parseBulletList(section) };
}

// ---------- chapter 11 ----------

export type BenchmarkRow = { key: string; measure: string; figure: string; context: string };
export type BenchmarkGroup = { group: string; rows: BenchmarkRow[] };

/** The master benchmark table (chapter 11), one group per `### ` heading that holds a "Measure" table. */
export function benchmarkGroups(chapter11: string): BenchmarkGroup[] {
  const section = extractSection(chapter11, 'Master benchmark table');
  if (!section) return [];
  const groups: BenchmarkGroup[] = [];
  const parts = section.split(/^### +/m).slice(1);
  for (const part of parts) {
    const group = part.split('\n', 1)[0].trim();
    const table = parseTables(part)[0];
    if (!table || table.head[0]?.toLowerCase() !== 'measure') continue;
    const seen = new Map<string, number>();
    const rows = table.rows.map(([measure, figure, context]) => {
      const base = `${slugify(group)}.${slugify(measure ?? '')}`.slice(0, 120);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return { key: n === 1 ? base : `${base}-${n}`, measure: measure ?? '', figure: figure ?? '', context: context ?? '' };
    });
    groups.push({ group, rows });
  }
  return groups;
}

// ---------- chapter 01 ----------

export type WorksheetRow = { stage: string; sourceFigure: string };

/** The funnel targets worksheet (chapter 01): the stage and the source team's figure, in order. */
export function funnelWorksheet(chapter01: string): WorksheetRow[] {
  const table = sectionTable(chapter01, 'Funnel targets worksheet');
  return (table?.rows ?? []).map(([stage, , sourceFigure]) => ({ stage, sourceFigure: sourceFigure ?? '' }));
}

// ---------- chapter 09 ----------

export type RampGateRow = { role: string; gate: string; cap: string; requirement: string; sourceFigure: string };

/** The gate rows of chapter 09: the setter table ("Setter gates") or the closer table ("Closer gates"). */
export function rampGateRows(chapter09: string, track: 'setter' | 'closer'): RampGateRow[] {
  const table = sectionTable(chapter09, track === 'setter' ? 'Setter gates' : 'Closer gates');
  return (table?.rows ?? []).map(([role, gate, cap, requirement, sourceFigure]) => ({
    role,
    gate: gate ?? '',
    cap: cap ?? '',
    requirement: requirement ?? '',
    sourceFigure: sourceFigure ?? '',
  }));
}
