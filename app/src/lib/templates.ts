// Message templates shown when due. The wording is never retyped here: each
// template is cut out of the playbook chapter in content/ and rendered with
// the lead's and the rep's details filled in.
import type { PlaceholderValues } from './content.ts';
import { extractSection, getChapterSource, renderMarkdown } from './content.ts';
import { placeholders } from './settings.ts';

/**
 * In a section where each template sits under a bold label line
 * ("**Day 1 text** (if you run it ...)"), return the block under `label`,
 * up to the next bold label line. The label line itself is dropped. Null when absent.
 */
export function extractLabelledBlock(sectionMarkdown: string, label: string): string | null {
  const lines = sectionMarkdown.split('\n');
  const wanted = label.trim().toLowerCase().replace(/\.$/, '');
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
      if (found === wanted) start = i;
    } else {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const rest = lines[start].trim().replace(/^\*\*.+?\*\*\s*/, '');
  return [rest, ...lines.slice(start + 1, end)].join('\n').trim();
}

export const HANDOVER_KEY = 'setter_handover';

type TemplateSource = { chapter: string; section: string; label?: string; title: string };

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
  return null;
}

/** A human label for a template key, for the timeline. */
export function templateTitle(key: string): string {
  return templateSource(key)?.title ?? key.replace(/_/g, ' ');
}

/** The template as HTML, or null when the playbook has no wording for it (for example a text on day 2). */
export async function getMessageTemplate(
  key: string,
  values: PlaceholderValues = {},
): Promise<{ title: string; html: string } | null> {
  const source = templateSource(key);
  if (!source) return null;
  const chapter = getChapterSource(source.chapter);
  if (!chapter) return null;
  const section = extractSection(chapter.markdown, source.section);
  if (section === null) return null;
  const markdown = source.label ? extractLabelledBlock(section, source.label) : section;
  if (markdown === null) return null;
  return { title: source.title, html: renderMarkdown(markdown, { ...(await placeholders()), ...values }) };
}
