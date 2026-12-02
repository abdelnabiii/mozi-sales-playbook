import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractSection, getChapterSource } from './content.ts';
import { extractLabelledBlock, templateSource, templateTitle } from './templates.ts';

const section = [
  'Intro line.',
  '',
  '**Text on opt-in.**',
  '',
  '```',
  'A. Hi [BUYER]',
  '**not a label inside a fence**',
  '```',
  '',
  '**Day 1 text** (if you run it as a second text).',
  '',
  '```',
  'A. Again',
  '```',
  '',
  '**Day 1 email.**',
  '',
  'Body',
].join('\n');

test('a labelled block runs to the next label and ignores bold text inside a code fence', () => {
  assert.equal(extractLabelledBlock(section, 'Text on opt-in'), '```\nA. Hi [BUYER]\n**not a label inside a fence**\n```');
  assert.equal(extractLabelledBlock(section, 'day 1 text'), '(if you run it as a second text).\n\n```\nA. Again\n```');
  assert.equal(extractLabelledBlock(section, 'Day 1 email'), 'Body');
  assert.equal(extractLabelledBlock(section, 'Day 2 text'), null);
});

test('every cadence template is present in chapter 03', () => {
  const chapter = getChapterSource('03');
  assert.ok(chapter);
  for (const key of ['opt_in_text', 'day1_text', 'day1_email', 'day3_text', 'day3_email', 'setter_handover']) {
    const source = templateSource(key);
    assert.ok(source, key);
    const body = extractSection(chapter.markdown, source.section);
    assert.ok(body, `${key}: section`);
    const block = source.label ? extractLabelledBlock(body, source.label) : body;
    assert.ok(block && block.includes('[BUYER]'), `${key}: block`);
  }
  assert.equal(templateSource('day2_text')?.title, 'Day 2 text');
  assert.equal(templateSource('unknown'), null);
  assert.equal(templateTitle('confirmation_request'), 'confirmation request');
});

// ---------- chapter 06: the closer's templates ----------

import { extractCaution, extractStepBlock, getTemplateMarkdown } from './templates.ts';

test('a label can be matched by its prefix, and T1 does not match T10', () => {
  const md = ['**T1: after an unanswered double dial.**', '', 'one', '', '**T10: one hour before.**', '', 'ten'].join('\n');
  assert.equal(extractLabelledBlock(md, 'T1', { prefix: true }), 'one');
  assert.equal(extractLabelledBlock(md, 'T10', { prefix: true }), 'ten');
  assert.equal(extractLabelledBlock(md, 'T1'), null, 'without the prefix option the whole label must match');
});

test('a step block is cut out of the shared code block', () => {
  const md = ['Intro', '', '```', 'STEP 1', 'A. one', '', 'STEP 2: NAME  (use only when true)', 'A. two', '```', '', 'After'].join('\n');
  assert.equal(extractStepBlock(md, 1), '```\nSTEP 1\nA. one\n```');
  assert.equal(extractStepBlock(md, 2), '```\nSTEP 2: NAME  (use only when true)\nA. two\n```');
  assert.equal(extractStepBlock(md, 3), null);
});

test('every confirmation template T1 to T10 is cut from chapter 06 with its wordings', () => {
  const expected: Record<string, RegExp[]> = {
    confirm_t1: [/^```\nA\. Hi \[BUYER\]/, /\nB\. \[BUYER\], this is \[CLOSER NAME\]/],
    confirm_t2_t4: [/T2 {2}Quick question/, /T3 {2}Have you had a chance/, /T4 {2}If you happen to be free sooner/],
    confirm_t5: [/A\. \[BUYER\], I'm preparing/, /B\. Getting ready/],
    confirm_t6: [/A\. \[BUYER\], I've finished preparing/, /B\. All set/, /C\. \[BUYER\], everything is ready/],
    confirm_t7: [/A\. Hi \[BUYER\], I didn't hear back/, /B\. \[BUYER\], as I hadn't had a reply/],
    confirm_t8: [/If they have consumed the asset:/, /If they have not:/],
    confirm_t9: [/A\. Morning \[BUYER\]\. Speaking today/, /B\. \[BUYER\], looking forward/],
    confirm_t10: [/A\. Speak in an hour/, /B\. \[BUYER\], I'll ring you/],
  };
  for (const [key, patterns] of Object.entries(expected)) {
    const found = getTemplateMarkdown(key);
    assert.ok(found, key);
    for (const pattern of patterns) assert.match(found.markdown, pattern, key);
  }
  // Each block stops at the next label.
  assert.doesNotMatch(getTemplateMarkdown('confirm_t1')?.markdown ?? '', /Quick question/);
  assert.doesNotMatch(getTemplateMarkdown('confirm_t9')?.markdown ?? '', /Speak in an hour/);
  assert.doesNotMatch(getTemplateMarkdown('confirm_t10')?.markdown ?? '', /Why the wording/);
});

test('no-show, morning proof, nurture, re-engagement and referral templates are cut from the content', () => {
  const noShow = getTemplateMarkdown('noshow_d0')?.markdown ?? '';
  for (const pattern of [/A\. Hi \[BUYER\], I think we got our times mixed up/, /B\. \[BUYER\], I rang at \[TIME\]/, /C\. Sorry we missed each other/]) assert.match(noShow, pattern);
  assert.equal(getTemplateMarkdown('noshow_d5')?.markdown, noShow);
  assert.equal(getTemplateMarkdown('noshow_w2_1')?.markdown, noShow);

  const proof = getTemplateMarkdown('morning_proof')?.markdown ?? '';
  assert.match(proof, /A\. Morning \[BUYER\]\. Ahead of our call today/);
  assert.match(proof, /B\. \[BUYER\], before we speak today/);

  const first = getTemplateMarkdown('nurture_1')?.markdown ?? '';
  assert.match(first, /^```\nSTEP 1\nA\. Good to speak today/);
  assert.match(first, /B\. Thanks for your time/);
  assert.doesNotMatch(first, /STEP 2/);
  assert.match(getTemplateMarkdown('nurture_3')?.markdown ?? '', /^```\nSTEP 3\nOne more for you/);
  assert.match(getTemplateMarkdown('nurture_5')?.markdown ?? '', /STEP 5\nMorning \[BUYER\]\. Speaking today at \[TIME\]\.\n```$/);

  assert.match(getTemplateMarkdown('reengage_1')?.markdown ?? '', /STEP 1: VALUE\nA\. \[BUYER\], you told me/);
  assert.match(getTemplateMarkdown('reengage_2')?.markdown ?? '', /STEP 2: CHECK-IN\nA\./);
  assert.match(getTemplateMarkdown('reengage_3')?.markdown ?? '', /STEP 3: BUMP\nA\./);
  const reoffer = getTemplateMarkdown('reengage_4')?.markdown ?? '';
  assert.match(reoffer, /STEP 4: RE-OFFER/);
  assert.match(reoffer, /B\. \[BUYER\], I have one start slot free/);

  const referral = getTemplateMarkdown('referral_followup')?.markdown ?? '';
  for (const pattern of [/1\. COMPLIMENT AND ASK/, /4\. SUPPLIED WORDING/, /5\. ASK FOR ANOTHER/, /The refusal branch/]) assert.match(referral, pattern);

  assert.match(getTemplateMarkdown('pull_forward')?.markdown ?? '', /C\. Hello \[BUYER\]/);
  assert.match(getTemplateMarkdown('closer_reply')?.markdown ?? '', /A\. Hi \[BUYER\], \[CLOSER NAME\] here/);
  assert.equal(getTemplateMarkdown('nurture_6'), null);
  assert.equal(getTemplateMarkdown('no_such_key'), null);
});

test('templates that claim scarcity carry the playbook\'s "use only when true" note, and the others carry none', () => {
  const caution = (key: string) => extractCaution(getTemplateMarkdown(key)?.markdown ?? '');
  assert.match(caution('confirm_t6') ?? '', /^A and B claim that someone else wants the slot\. Use only when true\./);
  assert.match(caution('reengage_4') ?? '', /RE-OFFER \(use only when true\)/);
  assert.match(caution('pull_forward') ?? '', /Wording C claims an opening\. Use only when true\./);
  assert.match(caution('referral_followup') ?? '', /use only when true/);
  for (const key of ['confirm_t1', 'confirm_t5', 'confirm_t7', 'confirm_t9', 'nurture_1', 'reengage_1', 'noshow_d0', 'morning_proof']) {
    assert.equal(caution(key), null, key);
  }
});

test('the closer keys have titles for the timeline', () => {
  assert.equal(templateTitle('confirm_t7'), 'T7: cancel and offer to rebook');
  assert.equal(templateTitle('reengage_3'), 'Re-engagement step 3: bump');
  assert.equal(templateTitle('noshow_d2'), 'No-show message');
});
