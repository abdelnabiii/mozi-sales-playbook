import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canAccessAppointment, canActOnAppointment, OUTCOMES } from './appointments.ts';
import { checklistItems, checklistProgress, EMPTY_CHECKLIST, parseChecklistTable } from './daily.ts';

const appointment = { closer_id: 10, setter_id: 20, closer_manager_id: 30, setter_manager_id: 31 };
const user = (id: number, ...roles: string[]) => ({ id, roles });

test('there are exactly four outcome tags', () => {
  assert.deepEqual([...OUTCOMES], ['closed', 'next_meeting', 'pipeline', 'opted_out']);
});

test('an appointment is visible to its closer, its setter, their managers and top management', () => {
  assert.equal(canAccessAppointment(user(10, 'closer'), appointment), true);
  assert.equal(canAccessAppointment(user(20, 'setter'), appointment), true);
  assert.equal(canAccessAppointment(user(30, 'manager'), appointment), true);
  assert.equal(canAccessAppointment(user(31, 'manager'), appointment), true);
  assert.equal(canAccessAppointment(user(99, 'exec'), appointment), true);
});

test('another closer, another setter and another manager cannot open it', () => {
  assert.equal(canAccessAppointment(user(11, 'closer'), appointment), false);
  assert.equal(canAccessAppointment(user(21, 'setter'), appointment), false);
  assert.equal(canAccessAppointment(user(11, 'setter', 'closer'), appointment), false);
  assert.equal(canAccessAppointment(user(32, 'manager'), appointment), false);
  assert.equal(canAccessAppointment(null, appointment), false);
  assert.equal(canAccessAppointment(user(10, 'closer'), null), false);
});

test('only the closer, the closer\'s manager and top management record what happened', () => {
  assert.equal(canActOnAppointment(user(10, 'closer'), appointment), true);
  assert.equal(canActOnAppointment(user(30, 'manager'), appointment), true);
  assert.equal(canActOnAppointment(user(99, 'exec'), appointment), true);
  assert.equal(canActOnAppointment(user(20, 'setter'), appointment), false);
  assert.equal(canActOnAppointment(user(31, 'manager'), appointment), false);
  assert.equal(canActOnAppointment(user(11, 'closer'), appointment), false);
});

test('the daily checklist rows are read from the table in order', () => {
  const md = ['| Item | Standard | Notes |', '| --- | --- | --- |', '| 2. Role-play | At least one | Chapter 09 |', '| 1. Study | 20 minutes | Own buyer |', '| Post completion | Proof | Recognition |'].join('\n');
  assert.deepEqual(parseChecklistTable(md), [
    { n: 1, label: 'Study', standard: '20 minutes', notes: 'Own buyer' },
    { n: 2, label: 'Role-play', standard: 'At least one', notes: 'Chapter 09' },
  ]);
});

test('the five checklist items come from chapter 10, with exercise optional', () => {
  const items = checklistItems();
  assert.deepEqual(items.map((item) => item.label), ['Study', 'Role-play', 'Call review or shadowing', 'Exercise', 'Dial block']);
  assert.deepEqual(items.map((item) => item.column), ['study', 'role_play', 'call_review', 'exercise', 'dial_block']);
  assert.deepEqual(items.filter((item) => item.optional).map((item) => item.column), ['exercise']);
  assert.match(items[3].notes, /source team's practice/);
});

test('checklist progress counts the required items only', () => {
  assert.deepEqual(checklistProgress(EMPTY_CHECKLIST), { done: 0, of: 4 });
  assert.deepEqual(checklistProgress({ ...EMPTY_CHECKLIST, study: true, exercise: true }), { done: 1, of: 4 });
});
