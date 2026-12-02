import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectDelimiter, mapHeaders, parseCsv, parseLeadCsv } from './csv.ts';

test('plain rows, with and without a final line break', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']]);
  assert.deepEqual(parseCsv('a,b,c\n1,2,3\n'), [['a', 'b', 'c'], ['1', '2', '3']]);
});

test('CRLF and lone CR line ends', () => {
  assert.deepEqual(parseCsv('a,b\r\n1,2\r\n3,4\r\n'), [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(parseCsv('a,b\r1,2'), [['a', 'b'], ['1', '2']]);
});

test('quoted fields keep commas, line breaks and doubled quotes', () => {
  assert.deepEqual(parseCsv('name,notes\n"Smith, Jo","said ""call later"""\n'), [
    ['name', 'notes'],
    ['Smith, Jo', 'said "call later"'],
  ]);
  assert.deepEqual(parseCsv('a,b\r\n"line one\r\nline two",x\r\n'), [['a', 'b'], ['line one\r\nline two', 'x']]);
});

test('empty fields, empty quoted fields and trailing commas', () => {
  assert.deepEqual(parseCsv('a,,c\n,,\n"",x,\n'), [['a', '', 'c'], ['', 'x', '']]);
});

test('unquoted fields are trimmed; quoted fields keep their spaces', () => {
  assert.deepEqual(parseCsv(' a , b \n" a ", "b" \n'), [['a', 'b'], [' a ', 'b']]);
});

test('a byte-order mark and blank lines are ignored', () => {
  assert.deepEqual(parseCsv('﻿name,email\n\n\nJo,jo@example.test\n\n'), [['name', 'email'], ['Jo', 'jo@example.test']]);
});

test('a quote inside an unquoted field is kept as text', () => {
  assert.deepEqual(parseCsv('a\n5" pipe\n'), [['a'], ['5" pipe']]);
});

test('an unclosed quote takes the rest of the file as one field', () => {
  assert.deepEqual(parseCsv('a,b\n"x,y\nz'), [['a', 'b'], ['x,y\nz']]);
});

test('semicolon and tab files are detected from the header line', () => {
  assert.equal(detectDelimiter('name;email\nJo;jo@example.test'), ';');
  assert.equal(detectDelimiter('name\temail\n'), '\t');
  assert.equal(detectDelimiter('name,email;x\n'), ',');
  assert.deepEqual(parseCsv('name;email\nJo;jo@example.test', ';'), [['name', 'email'], ['Jo', 'jo@example.test']]);
});

test('header names are flexible', () => {
  const { columns, ignored } = mapHeaders(['Full Name', 'E-mail Address', 'Mobile', 'Organisation', 'Lead Source', 'source_detail', 'Tier', 'Comments', 'Favourite colour']);
  assert.deepEqual(columns, { name: 0, email: 1, phone: 2, company: 3, source: 4, source_detail: 5, tier: 6, notes: 7 });
  assert.deepEqual(ignored, ['Favourite colour']);
});

test('a valid file gives clean leads with defaults', () => {
  const result = parseLeadCsv('Name,Email,Phone,Company,Source,Source_Detail,Tier,Notes\r\n"Lee, Robin",ROBIN@Example.Test,+44 20 7946 0001,Acme,cold list,spring list,Tier 2,"called once, no reply"\r\nAlex Poe,,020 7946 0002,,,,,\r\n');
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    row: 2,
    lead: { name: 'Lee, Robin', email: 'robin@example.test', phone: '+44 20 7946 0001', company: 'Acme', source: 'cold_list', source_detail: 'spring list', tier: '2', notes: 'called once, no reply' },
    errors: [],
    duplicateInFile: false,
  });
  assert.deepEqual(result.rows[1].lead, { name: 'Alex Poe', email: null, phone: '020 7946 0002', company: null, source: 'import', source_detail: null, tier: null, notes: null });
  assert.deepEqual(result.mapped, ['name', 'email', 'phone', 'company', 'source', 'source_detail', 'tier', 'notes']);
});

test('first and last name columns are joined', () => {
  const result = parseLeadCsv('First name,Surname,Email\nRobin,Lee,robin@example.test\n');
  assert.ok(result.ok && result.rows[0].lead.name === 'Robin Lee');
});

test('row errors are reported against the row number in the file', () => {
  const result = parseLeadCsv('name,email,phone,source,tier\n,a@example.test,,,\nJo,not-an-email,,,\nSam,,123,,\nPat,,,,\nKim,kim@example.test,,billboard,9\n');
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.rows.map((r) => [r.row, r.errors]), [
    [2, ['Name is missing.']],
    [3, ['Email is not valid.']],
    [4, ['Phone is not valid.']],
    [5, ['Give an email or a phone number.']],
    [6, ['Source "billboard" is not one of: opt_in, cold_list, referral, walk_in, import.', 'Tier "9" is not 1, 2 or 3.']],
  ]);
});

test('a second row with the same email or phone is marked as a duplicate in the file', () => {
  const result = parseLeadCsv('name,email,phone\nA,a@example.test,020 7946 0003\nB,A@example.test,\nC,,(020) 7946-0003\nD,d@example.test,\n');
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(result.rows.map((r) => r.duplicateInFile), [false, true, true, false]);
});

test('files without a usable header row, or with no leads, are refused', () => {
  for (const text of ['', '\n\n', 'Jo,jo@example.test\nSam,sam@example.test\n', 'name,company\nJo,Acme\n', 'name,email\n']) {
    const result = parseLeadCsv(text);
    assert.equal(result.ok, false, JSON.stringify(text));
  }
});
