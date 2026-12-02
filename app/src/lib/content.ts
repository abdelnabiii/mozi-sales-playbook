// Playbook content: chapter files in content/, rendered with marked, with
// placeholders such as [PRODUCT] filled from settings. Playbook text is never
// retyped into components; screens load it from here.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Marked } from 'marked';
import { chapterKey } from './roles.ts';
import { PLACEHOLDER_KEYS, placeholders } from './settings.ts';

export type PlaceholderValues = Record<string, string | null | undefined>;

export type SectionRef = { heading: string; id: string };

export type ChapterMeta = {
  /** Two digits, for example '03'. */
  num: string;
  /** File name without the extension, for example '03-leads-contact-book'. */
  slug: string;
  /** The title without its number, for example 'Leads: contact, qualify, book'. */
  title: string;
};

export type Chapter = ChapterMeta & { html: string; sections: SectionRef[] };
export type Section = SectionRef & { chapter: string; html: string };

// ---------- pure helpers ----------

const PLACEHOLDER_RE = /\[([A-Z][A-Z0-9]*(?: [A-Z0-9]+)*)\]/g;
const MANAGED = new Set<string>(PLACEHOLDER_KEYS);

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

/**
 * Replace [PLACEHOLDER] in rendered HTML. Only text is touched, never tags or
 * attributes, and not inline code (where the playbook is naming the placeholder itself).
 *  - a value is given: the value, in <span class="ph ph-set">
 *  - a team placeholder with no value yet: left visible in <span class="ph ph-unset">
 *  - any other placeholder ([REP NAME], [TIME A] ...): left visible in <span class="ph ph-open">
 */
export function substitutePlaceholders(html: string, values: PlaceholderValues = {}): string {
  const parts = html.split(/(<[^>]+>)/);
  let pre = 0;
  let code = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.startsWith('<')) {
      if (/^<pre[\s>]/i.test(part)) pre += 1;
      else if (/^<\/pre>/i.test(part)) pre = Math.max(0, pre - 1);
      else if (/^<code[\s>]/i.test(part)) code += 1;
      else if (/^<\/code>/i.test(part)) code = Math.max(0, code - 1);
      continue;
    }
    if (code > 0 && pre === 0) continue;
    parts[i] = part.replace(PLACEHOLDER_RE, (whole, name: string) => {
      const value = values[name];
      if (typeof value === 'string' && value.trim() !== '') {
        return `<span class="ph ph-set">${escapeHtml(value.trim())}</span>`;
      }
      const state = MANAGED.has(name) ? 'ph-unset' : 'ph-open';
      return `<span class="ph ${state}">${whole}</span>`;
    });
  }
  return parts.join('');
}

type Block = { level: 2 | 3; heading: string; start: number; end: number };

/** Find `## ` and `### ` headings, ignoring anything inside fenced code. Line numbers; `end` is exclusive. */
function scanHeadings(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      return;
    }
    if (fence !== null) return;
    const heading = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      blocks.push({ level: heading[1].length as 2 | 3, heading: heading[2].trim(), start: index, end: lines.length });
    }
  });
  blocks.forEach((block, i) => {
    const next = blocks.slice(i + 1).find((b) => b.level <= block.level);
    if (next) block.end = next.start;
  });
  return blocks;
}

/** The `## ` headings of a chapter, in order. */
export function listSections(markdown: string): SectionRef[] {
  const seen = new Map<string, number>();
  return scanHeadings(markdown.split('\n'))
    .filter((b) => b.level === 2)
    .map((b) => ({ heading: b.heading, id: uniqueId(slugify(b.heading), seen) }));
}

function uniqueId(base: string, seen: Map<string, number>): string {
  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

const sameHeading = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The body of one section: everything under `## heading` up to the next `## `
 * (its `### ` sub-sections included). If no `## ` heading matches, a `### `
 * heading is tried, up to the next heading of the same or a higher level.
 * The heading line itself is not returned. Null when there is no such heading.
 */
export function extractSection(markdown: string, heading: string): string | null {
  const lines = markdown.split('\n');
  const blocks = scanHeadings(lines);
  const block =
    blocks.find((b) => b.level === 2 && sameHeading(b.heading, heading)) ??
    blocks.find((b) => b.level === 3 && sameHeading(b.heading, heading));
  if (!block) return null;
  return lines.slice(block.start + 1, block.end).join('\n').trim();
}

/** The chapter title from its first `# ` line, without the leading number. */
export function chapterTitle(markdown: string, fallback = ''): string {
  const match = /^#\s+(.+)$/m.exec(markdown);
  if (!match) return fallback;
  return match[1].replace(/^\d+\.\s*/, '').trim();
}

/** Markdown to HTML: h2 and h3 get ids, tables get a scroll wrapper, placeholders are substituted. */
export function renderMarkdown(markdown: string, values: PlaceholderValues = {}): string {
  const seen = new Map<string, number>();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        if (depth === 2 || depth === 3) {
          return `<h${depth} id="${uniqueId(slugify(text), seen)}">${inner}</h${depth}>\n`;
        }
        return `<h${depth}>${inner}</h${depth}>\n`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false });
  const wrapped = html.replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, '</table></div>');
  return substitutePlaceholders(wrapped, values);
}

// ---------- files ----------

// Always spelled as process.cwd() + 'content' so the bundler ships only that folder.
function contentDir(): string {
  return path.join(process.cwd(), 'content');
}

const fileCache = new Map<string, string>();

function readChapterFile(file: string): string {
  const full = path.join(process.cwd(), 'content', file);
  if (process.env.NODE_ENV !== 'production') return readFileSync(full, 'utf8');
  let text = fileCache.get(full);
  if (text === undefined) {
    text = readFileSync(full, 'utf8');
    fileCache.set(full, text);
  }
  return text;
}

function chapterFiles(): string[] {
  const dir = contentDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d{2}-.+\.md$/.test(f))
    .sort();
}

/** Every chapter in content/, in order. Filter with canSee() before showing a list to a user. */
export function listChapters(): ChapterMeta[] {
  return chapterFiles().map((file) => {
    const slug = file.replace(/\.md$/, '');
    return { num: file.slice(0, 2), slug, title: chapterTitle(readChapterFile(file), slug) };
  });
}

/** The raw Markdown of a chapter, or null. Accepts 3, '03' or '03-leads-contact-book'. */
export function getChapterSource(num: string | number): { meta: ChapterMeta; markdown: string } | null {
  const key = chapterKey(num);
  if (!key) return null;
  const file = chapterFiles().find((f) => f.startsWith(`${key}-`));
  if (!file) return null;
  const markdown = readChapterFile(file);
  const slug = file.replace(/\.md$/, '');
  return { meta: { num: key, slug, title: chapterTitle(markdown, slug) }, markdown };
}

// ---------- what pages and components call ----------

/**
 * A whole chapter as HTML, with team placeholders from settings. `extra` adds or
 * overrides values for this render, for example { 'REP NAME': user.name, BUYER: lead.name }.
 * This does not check access: call canSee(user, num) first.
 */
export async function getChapter(num: string | number, extra: PlaceholderValues = {}): Promise<Chapter | null> {
  const source = getChapterSource(num);
  if (!source) return null;
  const values = { ...(await placeholders()), ...extra };
  // The page shows the title itself, so drop the `# ` line from the body.
  const body = source.markdown.replace(/^#\s+.+\n?/, '');
  return { ...source.meta, html: renderMarkdown(body, values), sections: listSections(source.markdown) };
}

/** One section of a chapter as HTML (see extractSection for the boundaries), or null. */
export async function getSection(
  num: string | number,
  heading: string,
  extra: PlaceholderValues = {},
): Promise<Section | null> {
  const source = getChapterSource(num);
  if (!source) return null;
  const markdown = extractSection(source.markdown, heading);
  if (markdown === null) return null;
  const values = { ...(await placeholders()), ...extra };
  return { chapter: source.meta.num, heading, id: slugify(heading), html: renderMarkdown(markdown, values) };
}
