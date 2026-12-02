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
