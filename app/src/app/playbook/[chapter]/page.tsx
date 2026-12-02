import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import { LinkButton } from '@/components/Button';
import { PageHeader } from '@/components/PageHeader';
import { requireUser } from '@/lib/auth';
import { getChapter } from '@/lib/content';
import { canSee, chapterKey } from '@/lib/roles';

type Props = { params: Promise<{ chapter: string }> };

export const metadata: Metadata = { title: 'Playbook' };

export default async function ChapterPage({ params }: Props) {
  const user = await requireUser();
  const { chapter: param } = await params;
  const key = chapterKey(param);
  if (!key) notFound();
  // The role check comes before anything is read from the chapter.
  if (!canSee(user, key)) forbidden();

  const chapter = await getChapter(key, { 'REP NAME': user.name });
  if (!chapter) notFound();

  return (
    <>
      <PageHeader
        title={`${chapter.num}. ${chapter.title}`}
        actions={<LinkButton href="/playbook">All chapters</LinkButton>}
      />
      <div className="chapter-layout">
        {/* Trusted content: chapter files from this repository, rendered on the server. */}
        <article className="prose" dangerouslySetInnerHTML={{ __html: chapter.html }} />
        {chapter.sections.length > 0 ? (
          <nav className="chapter-sections" aria-label="Sections in this chapter">
            <h2>On this page</h2>
            <ol>
              {chapter.sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.heading}</a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
      </div>
    </>
  );
}
