import { getUser } from '@/lib/auth';
import { getSection } from '@/lib/content';
import type { PlaceholderValues } from '@/lib/content';
import { canSee } from '@/lib/roles';

/**
 * A collapsible panel showing one playbook section beside a form, for example
 * <ScriptPanel chapter="03" heading="The booking script" />.
 *
 * `heading` is the text of a `## ` heading in the chapter (a `### ` heading
 * also works). `values` fills per-situation placeholders, for example
 * { 'REP NAME': user.name, BUYER: lead.name }.
 *
 * By default the panel renders nothing for a user who may not open the
 * chapter. A workflow screen that deliberately shows one section of a chapter
 * outside the user's reading list can pass `enforceChapterAccess={false}`;
 * never do that for chapters 07 or 08.
 */
export async function ScriptPanel({
  chapter,
  heading,
  title,
  open = false,
  values,
  enforceChapterAccess = true,
}: {
  chapter: string | number;
  heading: string;
  /** Shown on the panel's bar; defaults to the heading. */
  title?: string;
  open?: boolean;
  values?: PlaceholderValues;
  enforceChapterAccess?: boolean;
}) {
  const user = await getUser();
  if (!user) return null;
  if (enforceChapterAccess && !canSee(user, chapter)) return null;

  const section = await getSection(chapter, heading, values);
  if (!section) {
    return (
      <details className="script-panel" open={open}>
        <summary>{title ?? heading}</summary>
        <p className="script-panel-missing">
          This section was not found in chapter {String(chapter)} of the playbook.
        </p>
      </details>
    );
  }
  return (
    <details className="script-panel" open={open}>
      <summary>
        <span>{title ?? section.heading}</span>
        <span className="script-panel-source">Playbook {section.chapter}</span>
      </summary>
      <div className="prose script-panel-body" dangerouslySetInnerHTML={{ __html: section.html }} />
    </details>
  );
}
