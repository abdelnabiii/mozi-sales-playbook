// Message templates shown when due. The wording is never retyped here: each
// template is cut out of the playbook chapter in content/ and rendered with
// the lead's and the rep's details filled in.
import type { PlaceholderValues } from './content.ts';
import { extractSection, getChapterSource, renderMarkdown } from './content.ts';
import { sequenceOf } from './sequences.ts';
import { placeholders } from './settings.ts';

/**
 * In a section where each template sits under a bold label line
 * ("**Day 1 text** (if you run it ...)"), return the block under `label`,
 * up to the next bold label line. The label line itself is dropped. Null when absent.
 */
export function extractLabelledBlock(sectionMarkdown: string, label: string, options: { prefix?: boolean } = {}): string | null {
  const lines = sectionMarkdown.split('\n');
  const wanted = label.trim().toLowerCase().replace(/\.$/, '');
  // With `prefix`, "T1" matches the label "T1: after an unanswered double dial." but not "T10: ...".
  const matches = (found: string) => (options.prefix ? found === wanted || found.startsWith(`${wanted}:`) : found === wanted);
  const labelOf = (line: string) => {
    const match = /^\*\*(.+?)\*\*/.exec(line.trim());
    return match ? match[1].trim().toLowerCase().replace(/\.$/, '') : null;
  };
  let inFence = false;
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().startsWith('```')) inFence = !inFence;
    if (inFence) continue;
    const found = labelOf(lines[i]);
    if (found === null) continue;
    if (start === -1) {
      if (matches(found)) start = i;
    } else {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const rest = lines[start].trim().replace(/^\*\*.+?\*\*\s*/, '');
  return [rest, ...lines.slice(start + 1, end)].join('\n').trim();
}

/**
 * In a section whose templates sit in one code block under "STEP 1", "STEP 2: NAME" lines
 * (the nurture and re-engagement templates in chapter 06), return step `n` as its own
 * code block, heading line included. Null when the section has no such step.
 */
export function extractStepBlock(sectionMarkdown: string, n: number): string | null {
  const lines = sectionMarkdown.split('\n');
  const stepOf = (line: string) => {
    const match = /^STEP (\d+)\b/.exec(line.trim());
    return match ? Number(match[1]) : null;
  };
  let inFence = false;
  let start = -1;
  let end = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().startsWith('```')) {
      if (inFence && start !== -1) {
        end = i;
        break;
      }
      inFence = !inFence;
      continue;
    }
    if (!inFence) continue;
    const found = stepOf(lines[i]);
    if (found === null) continue;
    if (start === -1) {
      if (found === n) start = i;
    } else {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const body = lines.slice(start, end === -1 ? lines.length : end).join('\n').trim();
  return ['```', body, '```'].join('\n');
}

/**
 * The playbook's own warning on a template that claims scarcity or time pressure: every
 * line of the template that says "use only when true", joined. Null when it has none.
 * Shown next to the "mark as sent" button; the wording is the playbook's, not retyped.
 */
export function extractCaution(templateMarkdown: string): string | null {
  const found = templateMarkdown
    .split('\n')
    .filter((line) => /use only when true/i.test(line))
    .map((line) => line.replace(/^[\s>*-]+/, '').replace(/\s+/g, ' ').trim());
  return found.length > 0 ? found.join(' ') : null;
}

export const HANDOVER_KEY = 'setter_handover';
export const REFERRAL_FOLLOW_UP_KEY = 'referral_followup';
export const PULL_FORWARD_KEY = 'pull_forward';

type TemplateSource = {
  chapter: string;
  section: string;
  /** A bold label line inside the section; with `prefix`, matched up to its colon. */
  label?: string;
  prefix?: boolean;
  /** A "STEP n" block inside the section's code block. */
  step?: number;
  title: string;
};

const CONFIRMATION_TITLES: Record<string, [label: string, title: string]> = {
  confirm_t1: ['T1', 'T1: after an unanswered double dial'],
  confirm_t2_t4: ['T2 to T4', 'T2 to T4: three separate texts'],
  confirm_t5: ['T5', 'T5: no reply after booking'],
  confirm_t6: ['T6', 'T6: still unconfirmed'],
  confirm_t7: ['T7', 'T7: cancel and offer to rebook'],
  confirm_t8: ['T8', 'T8: night before'],
  confirm_t9: ['T9', 'T9: morning of the call'],
  confirm_t10: ['T10', 'T10: before the call'],
};
const REENGAGE_NAMES = ['value', 'check-in', 'bump', 're-offer'];

/** The chapter 06 templates (and the closer's reply from chapter 03) behind the closer's sequence keys. */
function closerTemplateSource(key: string): TemplateSource | null {
  const confirmation = CONFIRMATION_TITLES[key];
  if (confirmation) return { chapter: '06', section: 'Templates', label: confirmation[0], prefix: true, title: confirmation[1] };
  if (key === 'closer_reply') return { chapter: '03', section: "Closer's reply", title: "Closer's reply in the handover thread" };
  if (key === 'morning_proof') return { chapter: '06', section: 'Morning proof message', title: 'Morning proof message' };
  if (key === PULL_FORWARD_KEY) return { chapter: '06', section: 'Wordings for the ask', title: 'Pull-forward wordings' };
  if (key === REFERRAL_FOLLOW_UP_KEY) return { chapter: '06', section: 'Referral follow-up', title: 'Referral follow-up script' };
  const sequence = sequenceOf(key);
  const n = Number(/(\d+)$/.exec(key)?.[1] ?? 0);
  if (sequence === 'nurture') return { chapter: '06', section: 'Nurture templates', step: n, title: `Nurture step ${n}` };
  if (sequence === 'reengagement') {
    return { chapter: '06', section: 'Re-engagement templates', step: n, title: `Re-engagement step ${n}: ${REENGAGE_NAMES[n - 1]}` };
  }
  if (sequence === 'no_show') return { chapter: '06', section: 'Messages', title: 'No-show message' };
  return null;
}

/** Where each message_log.template_key lives in the playbook. */
export function templateSource(key: string): TemplateSource | null {
  if (key === 'opt_in_text') {
    return { chapter: '03', section: 'First-contact message templates', label: 'Text on opt-in', title: 'Text on opt-in' };
  }
  const day = /^day(\d{1,2})_(text|email)$/.exec(key);
  if (day) {
    const title = `Day ${Number(day[1])} ${day[2]}`;
    return { chapter: '03', section: 'First-contact message templates', label: title, title };
  }
  if (key === HANDOVER_KEY) return { chapter: '03', section: "Setter's handover message", title: "Setter's handover message" };
  return closerTemplateSource(key);
}

/** The template's Markdown cut out of the playbook, or null when the playbook has no wording for the key. */
export function getTemplateMarkdown(key: string): { title: string; markdown: string } | null {
  const source = templateSource(key);
  if (!source) return null;
  const chapter = getChapterSource(source.chapter);
  if (!chapter) return null;
  const section = extractSection(chapter.markdown, source.section);
  if (section === null) return null;
  let markdown: string | null = section;
  if (source.label) markdown = extractLabelledBlock(section, source.label, { prefix: source.prefix });
  else if (source.step) markdown = extractStepBlock(section, source.step);
  if (markdown === null) return null;
  return { title: source.title, markdown };
}

/** A human label for a template key, for the timeline. */
export function templateTitle(key: string): string {
  return templateSource(key)?.title ?? key.replace(/_/g, ' ');
}

/**
 * The template as HTML, or null when the playbook has no wording for it (for example a text on day 2).
 * `caution` is the playbook's "use only when true" note for templates that claim scarcity.
 */
export async function getMessageTemplate(
  key: string,
  values: PlaceholderValues = {},
): Promise<{ title: string; html: string; caution: string | null } | null> {
  const found = getTemplateMarkdown(key);
  if (!found) return null;
  return {
    title: found.title,
    html: renderMarkdown(found.markdown, { ...(await placeholders()), ...values }),
    caution: extractCaution(found.markdown),
  };
}
