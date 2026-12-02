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

// ---------- shared by the stage 3 readers ----------

/** The text of the first fenced code block in a block of Markdown, or null. */
export function firstCodeBlock(markdown: string | null): string | null {
  if (!markdown) return null;
  const lines = markdown.split('\n');
  const start = lines.findIndex((line) => /^\s{0,3}`{3,}/.test(line));
  if (start === -1) return null;
  const end = lines.findIndex((line, index) => index > start && /^\s{0,3}`{3,}\s*$/.test(line));
  return lines.slice(start + 1, end === -1 ? lines.length : end).join('\n');
}

/** Unique keys from labels: the slug, with -2, -3 added to a repeat. */
function keyed<T>(rows: T[], label: (row: T) => string): (T & { key: string })[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = slugify(label(row)).slice(0, 60);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...row, key: n === 1 ? base : `${base}-${n}` };
  });
}

/** "**Slow to learn.** Corrections do not hold." -> title and text. */
function boldLead(item: string): { title: string; text: string } {
  const match = /^\*\*(.+?)\.?\*\*\s*(.*)$/.exec(item);
  return match ? { title: match[1], text: match[2] } : { title: item, text: '' };
}

// ---------- chapter 07 ----------

export type MatchRow = { match: string; question: string; weight: string };

/** The three matches plus the year of experience (chapter 07), in the playbook's order. */
export function matchRows(chapter07: string): MatchRow[] {
  const table = sectionTable(chapter07, 'Three matches plus one year');
  return (table?.rows ?? []).map(([match, question, weight]) => ({ match, question: question ?? '', weight: weight ?? '' }));
}

export type SkillsCriterion = { key: string; criterion: string; observe: string };

/** The skills-call scorecard criteria (chapter 07, "Scorecard"). The closing "Total" row is not a criterion. */
export function skillsScorecard(chapter07: string): SkillsCriterion[] {
  const table = sectionTable(chapter07, 'Scorecard');
  const rows = (table?.rows ?? []).filter(([criterion, observe]) => criterion && criterion.toLowerCase() !== 'total' && !/\[TARGET\]/.test(observe ?? ''));
  return keyed(rows.map(([criterion, observe]) => ({ criterion, observe: observe ?? '' })), (row) => row.criterion);
}

/** The skills call's fail criteria (chapter 07, "Fail criteria"). */
export function skillsFailCriteria(chapter07: string): { key: string; title: string; text: string }[] {
  return keyed(parseBulletList(extractSection(chapter07, 'Fail criteria') ?? '').map(boldLead), (row) => row.title);
}

export type CultureQuestion = { no: string; question: string; good: string; weak: string; basis: string };

/** The six culture-call questions (chapter 07). */
export function cultureQuestions(chapter07: string): CultureQuestion[] {
  const table = sectionTable(chapter07, 'The six questions');
  return (table?.rows ?? []).map(([no, question, good, weak, basis]) => ({ no, question: question ?? '', good: good ?? '', weak: weak ?? '', basis: basis ?? '' }));
}

export type OfferItem = { key: string; item: string; detail: string };

/** The offer checklist (chapter 07, "Stage 6: offer"). */
export function offerChecklist(chapter07: string): OfferItem[] {
  const table = sectionTable(chapter07, 'Stage 6: offer');
  return keyed((table?.rows ?? []).filter(([item]) => item).map(([item, detail]) => ({ item, detail: detail ?? '' })), (row) => row.item);
}

export type CandidateSource = { order: string; source: string; use: string; cautions: string };

/** The candidate sources in the playbook's order (chapter 07). */
export function candidateSources(chapter07: string): CandidateSource[] {
  const table = sectionTable(chapter07, 'Candidate sources');
  return (table?.rows ?? []).map(([order, source, use, cautions]) => ({ order, source: source ?? '', use: use ?? '', cautions: cautions ?? '' }));
}

export type PageOutlineRow = { section: string; what: string; prompt: string };

/** The application page outline (chapter 07, "Page outline"). */
export function applicationPageOutline(chapter07: string): PageOutlineRow[] {
  const table = sectionTable(chapter07, 'Page outline');
  return (table?.rows ?? []).map(([section, what, prompt]) => ({ section, what: what ?? '', prompt: prompt ?? '' }));
}

/** The paragraph that opens with a bold label, for example "**Benchmark.**", inside a section; null when absent. */
export function labelledParagraph(chapter: string, heading: string, label: string): string | null {
  const section = extractSection(chapter, heading);
  if (!section) return null;
  const wanted = `**${label.replace(/\.$/, '')}.**`.toLowerCase();
  return section.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p.toLowerCase().startsWith(wanted)) ?? null;
}

/** The group call's benchmark on how many should leave (chapter 07). Shown as text, never computed. */
export const groupCallBenchmark = (chapter07: string): string | null => labelledParagraph(chapter07, 'The expectation-setting segment', 'Benchmark');

/** A figure in a table cell: '250,000' -> 250000, '50%' -> '50%'. Null when the cell does not start with a number. */
export function leadingFigure(cell: string | undefined): string | null {
  const match = /^\s*(\d[\d,]*(?:\.\d+)?)\s*(%?)/.exec(cell ?? '');
  return match ? `${match[1].replace(/,/g, '')}${match[2]}` : null;
}

/** The source's own illustration for the hiring budget (chapter 07, "Worked example"), as typed inputs. */
export function hiringBudgetIllustration(chapter07: string): { grossProfitPerRep: string; productiveShare: string } | null {
  const budget = extractSection(chapter07, 'Hiring budget');
  const example = budget ? extractSection(`## x\n${budget}`, 'Worked example') : null;
  const rows = example ? (parseTables(example)[0]?.rows ?? []) : [];
  const gross = leadingFigure(rows[0]?.[1]);
  const share = leadingFigure(rows[1]?.[1]);
  return gross && share ? { grossProfitPerRep: gross, productiveShare: share } : null;
}

// ---------- chapter 09: bootcamp ----------

export type BootcampDayRow = { day: number; label: string; focus: string; activities: string; touchpoints: string; exitCheck: string; constructed: boolean };

/**
 * The setter bootcamp day by day (chapter 09): days 0 to 7 as the source describes them, and days
 * 8 to 14 from the playbook's constructed table, flagged `constructed`.
 */
export function bootcampAgenda(chapter09: string): BootcampDayRow[] {
  const read = (heading: string, constructed: boolean): BootcampDayRow[] =>
    (sectionTable(chapter09, heading)?.rows ?? []).flatMap(([label, focus, activities, touchpoints, exitCheck]) => {
      const match = /^(\d{1,2})\b/.exec(label ?? '');
      return match ? [{ day: Number(match[1]), label, focus: focus ?? '', activities: activities ?? '', touchpoints: touchpoints ?? '', exitCheck: exitCheck ?? '', constructed }] : [];
    });
  return [...read('The 14-day bootcamp, day by day', false), ...read('Days 8 to 14', true)];
}

/** The source team's daily number of script readings, read from the sentence that states it (chapter 09); null if the wording changes. */
export function sourceDailyReadings(chapter09: string): number | null {
  const match = /source team's figure is (\d+) readings a day/i.exec(extractSection(chapter09, 'Daily script reading') ?? '');
  return match ? Number(match[1]) : null;
}

/** The closer bootcamp's periods (chapter 09, "Closer bootcamp"): the source gives no day-by-day breakdown. */
export function closerBootcampPeriods(chapter09: string): { period: string; what: string; lead: string }[] {
  return (sectionTable(chapter09, 'Closer bootcamp')?.rows ?? []).map(([period, what, lead]) => ({ period, what: what ?? '', lead: lead ?? '' }));
}

/** The three bootcamp one-to-ones (chapter 09), in the order of the day. */
export function bootcampOneToOnes(chapter09: string): { meeting: string; agenda: string }[] {
  return (sectionTable(chapter09, 'Three one-to-ones a day')?.rows ?? []).map(([meeting, agenda]) => ({ meeting, agenda: agenda ?? '' }));
}

export type GraduationLine = { key: string; label: string };
export type GraduationCriterion = { no: number; title: string; detail: string; lines: GraduationLine[] };

/**
 * The script graduation test (chapter 09): its criteria and every line that is marked pass or fail.
 * A criterion with no sub-lines is one line; the objections criterion has one line per objection.
 */
export function graduationTest(chapter09: string): { criteria: GraduationCriterion[]; rule: string; lineKeys: string[] } {
  const block = firstCodeBlock(extractSection(chapter09, 'Script graduation test')) ?? '';
  const criteria: GraduationCriterion[] = [];
  let rule = '';
  let inside = false;
  for (const raw of block.split('\n')) {
    const line = raw.replace(/\s*\[ \]\s*\[ \]\s*$/, '');
    if (/^CRITERION\b/.test(line)) {
      inside = true;
      continue;
    }
    if (/^RESULT:/.test(line)) {
      rule = line.replace(/^RESULT:\s*/, '').replace(/\s*\[ \].*$/, '').trim();
      break;
    }
    if (!inside) continue;
    const head = /^(\d+)\.\s+(.+)$/.exec(line);
    if (head) {
      criteria.push({ no: Number(head[1]), title: head[2].trim(), detail: '', lines: [] });
      continue;
    }
    const current = criteria[criteria.length - 1];
    if (!current || line.trim() === '') continue;
    const sub = /^\s+(.+?\s\d+):\s*_+\s*$/.exec(line);
    if (sub) current.lines.push({ key: `c${current.no}-${current.lines.length + 1}`, label: sub[1] });
    else current.detail = `${current.detail} ${line.trim()}`.trim();
  }
  for (const criterion of criteria) if (criterion.lines.length === 0) criterion.lines.push({ key: `c${criterion.no}`, label: criterion.title });
  return { criteria, rule, lineKeys: criteria.flatMap((c) => c.lines.map((l) => l.key)) };
}

/** The day-8 survey's five questions with their group (chapter 09, "The five questions"). */
export function surveyQuestions(chapter09: string): { group: string; question: string }[] {
  return (sectionTable(chapter09, 'The five questions')?.rows ?? []).map(([group, question]) => ({ group, question: question ?? '' }));
}

/** The three groups the survey answers are sorted into (chapter 09, "Processing the answers"). */
export function surveyBucketRows(chapter09: string): { group: string; test: string; action: string }[] {
  return (sectionTable(chapter09, 'Processing the answers')?.rows ?? []).map(([group, test, action]) => ({ group, test: test ?? '', action: action ?? '' }));
}

// ---------- chapter 09: promotion and coaching ----------

export type PromotionCriterion = { key: string; criterion: string; threshold: string; sourceFigure: string; needsThreshold: boolean };

/** The promotion criteria (chapter 09, "The list"). `needsThreshold` marks the rows whose threshold is a [TARGET] to set. */
export function promotionCriteria(chapter09: string): PromotionCriterion[] {
  const rows = (sectionTable(chapter09, 'The list')?.rows ?? []).map(([criterion, threshold, sourceFigure]) => ({
    criterion, threshold: threshold ?? '', sourceFigure: sourceFigure ?? '', needsThreshold: /\[TARGET\]/.test(threshold ?? ''),
  }));
  return keyed(rows, (row) => row.criterion);
}

export type CoachingTemplate = {
  /** "THE ONE BEHAVIOUR TO CHANGE (observable: what is seen or heard)" */
  behaviourLabel: string;
  targetRows: { key: string; label: string }[];
  repCommitment: string;
  managerCommitment: string;
  /** The three outcome lines, in the template's order. */
  outcomes: string[];
};

/** The parts of the two-week coaching plan template the form is built from (chapter 09). */
export function coachingTemplate(chapter09: string): CoachingTemplate {
  const lines = (firstCodeBlock(extractSection(chapter09, 'Two-week coaching plan')) ?? '').split('\n');
  const from = (heading: RegExp) => lines.findIndex((line) => heading.test(line));
  const until = (start: number) => {
    const end = lines.findIndex((line, index) => index > start && line.trim() === '');
    return lines.slice(start + 1, end === -1 ? lines.length : end);
  };
  const behaviourAt = from(/^THE ONE BEHAVIOUR/);
  const targets = from(/^TARGETS\s*$/) === -1 ? [] : until(from(/^TARGETS\s*$/));
  const commitments = from(/^DAILY COMMITMENTS/) === -1 ? [] : until(from(/^DAILY COMMITMENTS/));
  const outcomeLines = from(/^OUTCOME\s*$/) === -1 ? [] : until(from(/^OUTCOME\s*$/));
  const sides: Record<string, string> = {};
  let side = '';
  for (const line of commitments) {
    const lead = /^(Rep|Manager):\s*(.*)$/.exec(line);
    if (lead) {
      side = lead[1];
      sides[side] = lead[2].trim();
    } else if (side) sides[side] = `${sides[side]} ${line.trim()}`;
  }
  const outcomes: string[] = [];
  for (const line of outcomeLines) {
    const lead = /^\[ \]\s*(.*)$/.exec(line);
    if (lead) outcomes.push(lead[1].trim());
    else if (outcomes.length > 0) outcomes[outcomes.length - 1] = `${outcomes[outcomes.length - 1]} ${line.trim()}`;
  }
  return {
    behaviourLabel: behaviourAt === -1 ? '' : lines[behaviourAt].trim(),
    targetRows: keyed(targets.flatMap((line) => { const m = /^(\S.*?)\s{2,}\[TARGET\]/.exec(line); return m ? [{ label: m[1].trim() }] : []; }), (row) => row.label),
    repCommitment: sides.Rep ?? '',
    managerCommitment: sides.Manager ?? '',
    outcomes: outcomes.map((text) => text.replace(/\s*_+\s*$/, '').trim()),
  };
}
