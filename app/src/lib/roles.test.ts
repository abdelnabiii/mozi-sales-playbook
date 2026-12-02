import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSee, chapterKey, hasRole, normaliseRoles, roleLabels, visibleChapters } from './roles.ts';
import { navFor, isActive, NAV_ITEMS } from './nav.ts';

const setter = { roles: ['setter'] };
const closer = { roles: ['closer'] };
const both = { roles: ['setter', 'closer'] };
const manager = { roles: ['manager'] };
const exec = { roles: ['exec'] };

test('chapters for everyone: 00 and 12', () => {
  for (const user of [setter, closer, both, manager, exec]) {
    assert.ok(canSee(user, '00'));
    assert.ok(canSee(user, '12'));
  }
});

test('setter sees 03 plus the shared chapters only', () => {
  assert.deepEqual(visibleChapters(setter), ['00', '03', '12']);
});

test('closer sees 04, 05, 06 plus the shared chapters only', () => {
  assert.deepEqual(visibleChapters(closer), ['00', '04', '05', '06', '12']);
});

test('someone who is both setter and closer sees the union', () => {
  assert.deepEqual(visibleChapters(both), ['00', '03', '04', '05', '06', '12']);
});

test('manager adds 01, 02, 07, 09, 10, 11 but never 08', () => {
  assert.deepEqual(visibleChapters(manager), ['00', '01', '02', '03', '04', '05', '06', '07', '09', '10', '11', '12']);
  assert.equal(canSee(manager, '08'), false);
});

test('top management sees every chapter; chapter 08 is theirs alone', () => {
  assert.equal(visibleChapters(exec).length, 14);
  for (const user of [setter, closer, both, manager]) assert.equal(canSee(user, '08'), false);
  assert.ok(canSee(exec, '08'));
});

test('reps never see the hiring or pay chapters', () => {
  for (const user of [setter, closer, both]) {
    assert.equal(canSee(user, '07'), false);
    assert.equal(canSee(user, '08'), false);
  }
});

test('canSee accepts numbers, short keys and slugs; rejects junk, unknown chapters and no user', () => {
  assert.ok(canSee(setter, 3));
  assert.ok(canSee(setter, '3'));
  assert.ok(canSee(setter, '03-leads-contact-book'));
  assert.equal(canSee(setter, 'abc'), false);
  assert.equal(canSee(setter, '08-pay-and-career-ladder'), false);
  assert.equal(canSee(setter, '99'), false);
  assert.ok(canSee(exec, '99'));
  assert.equal(canSee(null, '00'), false);
  assert.equal(chapterKey('7'), '07');
  assert.equal(chapterKey('007'), null);
});

test('hasRole, normaliseRoles and labels', () => {
  assert.ok(hasRole(both, 'closer'));
  assert.equal(hasRole(setter, 'manager', 'exec'), false);
  assert.equal(hasRole(null, 'exec'), false);
  assert.deepEqual(normaliseRoles(['exec', 'bogus', 'setter', 'setter']), ['setter', 'exec']);
  assert.equal(roleLabels(['exec', 'manager']), 'Manager, Top management');
});

test('navigation shows only enabled items the roles allow', () => {
  const keys = (user: { roles: string[] }) => navFor(user).map((item) => item.key);
  assert.ok(keys(exec).includes('admin'));
  assert.equal(keys(setter).includes('admin'), false);
  assert.equal(keys(manager).includes('admin'), false);
  assert.ok(keys(setter).includes('playbook'));
  for (const item of NAV_ITEMS.filter((i) => !i.enabled)) assert.equal(keys(exec).includes(item.key), false);
  assert.deepEqual(navFor(null), []);
});

test('isActive matches a section and its sub-paths, and / only exactly', () => {
  assert.ok(isActive({ href: '/' }, '/'));
  assert.equal(isActive({ href: '/' }, '/playbook'), false);
  assert.ok(isActive({ href: '/admin' }, '/admin/users'));
  assert.equal(isActive({ href: '/admin' }, '/administrator'), false);
});

test('stage 3 navigation: hiring and training for leaders, ladder for everyone, bootcamp only for cohort members', () => {
  const keys = (roles: string[], bootcamp = false) => navFor({ roles }, { bootcamp }).map((item) => item.key);
  for (const key of ['hiring', 'training']) {
    assert.ok(keys(['manager']).includes(key));
    assert.ok(keys(['exec']).includes(key));
    assert.equal(keys(['setter']).includes(key), false);
    assert.equal(keys(['closer']).includes(key), false);
  }
  for (const roles of [['setter'], ['closer'], ['manager'], ['exec']]) assert.ok(keys(roles).includes('ladder'));
  assert.equal(keys(['setter']).includes('bootcamp'), false);
  assert.ok(keys(['setter'], true).includes('bootcamp'));
  assert.equal(keys(['manager']).includes('company'), false);
});
