// Find the weak stage of a rep's funnel and attach the playbook's causes and fixes for it
// (chapter 11). Pure: pass the chapter's Markdown in; nothing here retypes the playbook.
import { extractSection } from './content.ts';
import { parseTables } from './content-tables.ts';
import type { FunnelCounts, MetricKey } from './funnel.ts';
import { CLOSER_FUNNEL, METRICS, metricValue, SETTER_FUNNEL, standing } from './funnel.ts';

export type Track = 'setter' | 'closer';

/** The chapter 11 heading that diagnoses each setter metric. */
export const SETTER_SECTIONS: Partial<Record<MetricKey, string>> = {
  dials: 'Dials made',
  connect_rate: 'Connect rate',
  conversation_rate: 'Connect to conversation',
  set_rate: 'Conversation to appointment',
  show_rate: 'Show rate',
};
export const CLOSER_SECTION = 'Closer diagnosis';
export const STAGE_SECTION = 'Diagnosis by script stage';

export type DiagnosisRow = {
  key: MetricKey;
  label: string;
  value: number | null;
  target: number | null;
  teamAverage: number | null;
  /** What the value was judged against: the target when one is set, otherwise the team average. */
  basis: 'target' | 'team_average' | 'none';
  /** Null when there is no value or nothing to compare it with. */
  below: boolean | null;
  /** True for the first metric in funnel order that is below. */
  first: boolean;
};

/** One row of the closer table: the three causes, checked in the source's order. */
export type CloserCase = { order: string; cause: string; signs: string; fix: string; chapter: string };
/** One symptom from "Diagnosis by script stage". */
export type StageSymptom = { stage: string; symptom: string; cause: string; correction: string; chapter: string };

export type Focus = {
  key: MetricKey;
  label: string;
  /** The chapter 11 heading the text was taken from. */
  heading: string;
  /** The whole section as Markdown, or null if the heading is missing from the chapter. */
  section: string | null;
  /** The "Root causes" and "Fixes" blocks of a setter section, as Markdown. */
  rootCauses: string | null;
  fixes: string | null;
  /** Closer only: offer, buyer not ready, rep skill; and the symptoms for the weakest stage (all stages when unknown). */
  cases: CloserCase[];
  stageSymptoms: StageSymptom[];
};

export type Diagnosis = { track: Track; rows: DiagnosisRow[]; focus: Focus | null };

/**
 * The text under a bold label such as "**Root causes.**" up to the next bold label at the start of
 * a line. The label is matched by its first words, so "Fixes, in the source's order." matches "Fixes".
 */
export function labelledBlock(section: string, label: string): string | null {
  const lines = section.split('\n');
  const starts = (line: string) => /^\*\*([^*]+)\*\*/.exec(line);
  const index = lines.findIndex((line) => starts(line)?.[1].toLowerCase().startsWith(label.toLowerCase()));
  if (index === -1) return null;
  const out = [lines[index].replace(/^\*\*[^*]+\*\*\s*/, '')];
  for (let i = index + 1; i < lines.length; i += 1) {
    if (starts(lines[i]) || /^#{2,3}\s/.test(lines[i])) break;
    out.push(lines[i]);
  }
  const text = out.join('\n').trim();
  return text === '' ? null : text;
}

export function closerCases(chapter11: string): CloserCase[] {
  const section = extractSection(chapter11, CLOSER_SECTION);
  const table = section ? parseTables(section)[0] : null;
  return (table?.rows ?? []).map(([order, cause, signs, fix, chapter]) => ({ order, cause: cause ?? '', signs: signs ?? '', fix: fix ?? '', chapter: chapter ?? '' }));
}

export function stageSymptoms(chapter11: string, stage?: string | null): StageSymptom[] {
  const section = extractSection(chapter11, STAGE_SECTION);
  const table = section ? parseTables(section)[0] : null;
  const rows = (table?.rows ?? []).map(([s, symptom, cause, correction, chapter]) => ({ stage: s, symptom: symptom ?? '', cause: cause ?? '', correction: correction ?? '', chapter: chapter ?? '' }));
  if (!stage) return rows;
  const matching = rows.filter((row) => row.stage.toLowerCase() === stage.toLowerCase());
  return matching.length > 0 ? matching : rows;
}

export type DiagnoseInput = {
  track: Track;
  /** The rep's counts for the period. */
  rep: FunnelCounts;
  /** The team average per metric, in the metric's own unit (see teamAverage in funnel.ts). */
  teamAverages: Partial<Record<MetricKey, number | null>>;
  /** Targets in the metric's own unit: 0.7 for 70% (see targetValue in funnel.ts). Missing or null means no target. */
  targets: Partial<Record<MetricKey, number | null>>;
  /** The Markdown of chapter 11. */
  chapter11: string;
  /** Closer only: the weakest stage from the latest scorecard, to narrow the symptoms shown. */
  weakestStage?: string | null;
};

/**
 * Work down the funnel in order. Each metric is judged against its target, or against the team
 * average when no target is set. The first one below is the focus, and the playbook's section
 * for it is attached.
 */
export function diagnose(input: DiagnoseInput): Diagnosis {
  const order = input.track === 'setter' ? SETTER_FUNNEL : CLOSER_FUNNEL;
  let found = false;
  const rows: DiagnosisRow[] = order.map((key) => {
    const value = metricValue(key, input.rep);
    const target = input.targets[key] ?? null;
    const average = input.teamAverages[key] ?? null;
    const basis = target !== null ? 'target' : average !== null ? 'team_average' : 'none';
    const reference = basis === 'target' ? target : basis === 'team_average' ? average : null;
    const result = standing(key, value, reference);
    const below = result === null ? null : result === 'alert';
    const first = below === true && !found;
    if (first) found = true;
    return { key, label: METRICS[key].label, value, target, teamAverage: average, basis, below, first };
  });
  const firstRow = rows.find((row) => row.first);
  if (!firstRow) return { track: input.track, rows, focus: null };

  if (input.track === 'setter') {
    const heading = SETTER_SECTIONS[firstRow.key] as string;
    const section = extractSection(input.chapter11, heading);
    return {
      track: 'setter',
      rows,
      focus: {
        key: firstRow.key,
        label: firstRow.label,
        heading,
        section,
        rootCauses: section ? labelledBlock(section, 'Root causes') : null,
        fixes: section ? labelledBlock(section, 'Fixes') : null,
        cases: [],
        stageSymptoms: [],
      },
    };
  }
  return {
    track: 'closer',
    rows,
    focus: {
      key: firstRow.key,
      label: firstRow.label,
      heading: CLOSER_SECTION,
      section: extractSection(input.chapter11, CLOSER_SECTION),
      rootCauses: null,
      fixes: null,
      cases: closerCases(input.chapter11),
      stageSymptoms: stageSymptoms(input.chapter11, input.weakestStage),
    },
  };
}
