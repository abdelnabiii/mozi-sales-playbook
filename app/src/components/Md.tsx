import { renderMarkdown } from '@/lib/content';
import type { PlaceholderValues } from '@/lib/content';

/**
 * Playbook Markdown read from content/ (a table cell, a list item, a block) as HTML.
 * `inline` drops the wrapping paragraph so it can sit inside a cell or a label.
 */
export function Md({ text, values, inline = true, className }: { text: string; values?: PlaceholderValues; inline?: boolean; className?: string }) {
  if (!text) return null;
  const html = renderMarkdown(text, values);
  if (!inline) return <div className={className ?? 'prose'} dangerouslySetInnerHTML={{ __html: html }} />;
  return <span className={className} dangerouslySetInnerHTML={{ __html: html.trim().replace(/^<p>/, '').replace(/<\/p>$/, '') }} />;
}
