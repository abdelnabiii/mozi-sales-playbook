import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  chapterTitle,
  extractSection,
  getChapterSource,
  listChapters,
  listSections,
  renderMarkdown,
  slugify,
  substitutePlaceholders,
} from './content.ts';

test('a placeholder with a value is replaced and escaped', () => {
  const html = substitutePlaceholders('<p>Buy [PRODUCT] from [COMPANY].</p>', {
    PRODUCT: 'Widgets & <more>',
    COMPANY: 'Acme',
  });
  assert.equal(
    html,
    '<p>Buy <span class="ph ph-set">Widgets &amp; &lt;more&gt;</span> from <span class="ph ph-set">Acme</span>.</p>',
  );
});

test('an unset team placeholder stays visible and is marked', () => {
  const html = substitutePlaceholders('<p>[PRODUCT] costs [PRICE]</p>', { PRODUCT: '', PRICE: '   ' });
  assert.equal(
    html,
    '<p><span class="ph ph-unset">[PRODUCT]</span> costs <span class="ph ph-unset">[PRICE]</span></p>',
  );
});

test('a per-situation placeholder stays visible and is marked open unless a value is passed', () => {
  assert.equal(
    substitutePlaceholders('<p>[REP NAME] at [TIME A]</p>', {}),
    '<p><span class="ph ph-open">[REP NAME]</span> at <span class="ph ph-open">[TIME A]</span></p>',
  );
  assert.equal(
    substitutePlaceholders('<p>[REP NAME]</p>', { 'REP NAME': 'Sam' }),
    '<p><span class="ph ph-set">Sam</span></p>',
  );
});

test('multi-word placeholders such as [DELIVERY LEAD] are recognised', () => {
  const html = substitutePlaceholders('<p>[DELIVERY LEAD] will ring.</p>', { 'DELIVERY LEAD': 'the onboarding team' });
  assert.equal(html, '<p><span class="ph ph-set">the onboarding team</span> will ring.</p>');
});

test('tags, attributes, inline code and non-placeholder brackets are left alone', () => {
  const html =
    '<p><a href="/x?[PRODUCT]" title="[PRODUCT]">link</a> <code>[PRODUCT]</code> [ ] [x] [see note] [product]</p>';
  assert.equal(substitutePlaceholders(html, { PRODUCT: 'Widgets' }), html);
});

test('placeholders inside fenced code blocks (the templates) are substituted', () => {
  const html = renderMarkdown('```\nHi [BUYER], this is [COMPANY].\n```\n', { COMPANY: 'Acme' });
  assert.match(html, /<pre><code>Hi <span class="ph ph-unset">\[BUYER\]<\/span>, this is <span class="ph ph-set">Acme<\/span>\./);
});

test('renderMarkdown gives h2 and h3 ids and wraps tables', () => {
  const html = renderMarkdown('## The booking script\n\n### Step one\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n');
  assert.match(html, /<h2 id="the-booking-script">The booking script<\/h2>/);
  assert.match(html, /<h3 id="step-one">Step one<\/h3>/);
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<\/table><\/div>/);
});

test('renderMarkdown does not treat a Markdown link as a placeholder', () => {
  const html = renderMarkdown('See [TIMESTAMP](https://example.test/a).');
  assert.match(html, /<a href="https:\/\/example.test\/a">TIMESTAMP<\/a>/);
  assert.doesNotMatch(html, /class="ph/);
});

const SAMPLE = [
  '# 99. Sample chapter',
  '',
  'Intro.',
  '',
  '## First',
  '',
  'First body.',
  '',
  '### Detail',
  '',
  'Detail body.',
  '',
  '```',
  '## Not a heading',
  '```',
  '',
  '### More detail',
  '',
  'More.',
  '',
  '## Second',
  '',
  'Second body.',
  '',
  '## Last',
  '',
  'Last body.',
].join('\n');

test('getSection boundaries: a ## block runs to the next ## and keeps its ### parts', () => {
  const first = extractSection(SAMPLE, 'First');
  assert.ok(first);
  assert.ok(first.startsWith('First body.'));
  assert.ok(first.includes('### Detail'));
  assert.ok(first.includes('## Not a heading'), 'a ## line inside a code fence does not end the section');
  assert.ok(first.trimEnd().endsWith('More.'));
  assert.ok(!first.includes('Second body.'));
  assert.ok(!first.includes('## First'), 'the heading line itself is not part of the body');
});

test('getSection boundaries: middle, last, missing, and case-insensitive match', () => {
  assert.equal(extractSection(SAMPLE, 'Second'), 'Second body.');
  assert.equal(extractSection(SAMPLE, 'Last'), 'Last body.');
  assert.equal(extractSection(SAMPLE, '  second '), 'Second body.');
  assert.equal(extractSection(SAMPLE, 'Missing'), null);
  assert.equal(extractSection(SAMPLE, 'Not a heading'), null);
});

test('getSection boundaries: a ### heading is used when no ## matches and stops at the next ### or ##', () => {
  const detail = extractSection(SAMPLE, 'Detail');
  assert.ok(detail);
  assert.ok(detail.startsWith('Detail body.'));
  assert.ok(!detail.includes('More.'));
  assert.equal(extractSection(SAMPLE, 'More detail'), 'More.');
});

test('listSections returns only ## headings outside code fences, with unique ids', () => {
  assert.deepEqual(listSections(SAMPLE), [
    { heading: 'First', id: 'first' },
    { heading: 'Second', id: 'second' },
    { heading: 'Last', id: 'last' },
  ]);
  assert.deepEqual(
    listSections('## Same\n\n## Same\n').map((s) => s.id),
    ['same', 'same-2'],
  );
});

test('chapterTitle and slugify', () => {
  assert.equal(chapterTitle(SAMPLE), 'Sample chapter');
  assert.equal(slugify("The setter's call"), 'the-setter-s-call');
  assert.equal(slugify('Money: the buyer has the money'), 'money-the-buyer-has-the-money');
});

test('the synced chapter files are found and their real sections can be extracted', () => {
  const chapters = listChapters();
  assert.equal(chapters.length, 14);
  assert.deepEqual(chapters[0], { num: '00', slug: '00-how-to-use', title: 'How to use this playbook' });
  const three = getChapterSource(3);
  assert.ok(three);
  assert.equal(three.meta.num, '03');
  const cadence = extractSection(three.markdown, 'Contact cadence');
  assert.ok(cadence && cadence.includes('### The cadence table'));
  assert.ok(cadence && !cadence.includes("## The setter's call"));
  assert.equal(getChapterSource('99'), null);
  assert.equal(getChapterSource('../etc/passwd'), null);
});
