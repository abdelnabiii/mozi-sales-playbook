import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canAccessLead, leadAccess, normalisePhone, isValidEmail, isValidPhone, parseSource, parseTier, resolveOutcome, TIER_FIELD_LABEL, tierLabel } from './leads.ts';
import type { LeadOwnership } from './leads.ts';

const setter = { id: 10, roles: ['setter'] };
const otherSetter = { id: 11, roles: ['setter'] };
const closer = { id: 20, roles: ['closer'] };
const both = { id: 30, roles: ['setter', 'closer'] };
const manager = { id: 40, roles: ['manager'] };
const otherManager = { id: 41, roles: ['manager'] };
const exec = { id: 50, roles: ['exec'] };
const nobody = { id: 60, roles: [] as string[] };

const lead = (over: Partial<LeadOwnership> = {}): LeadOwnership => ({
  setter_id: 10,
  closer_id: null,
  status: 'working',
  setter_manager_id: 40,
  closer_manager_id: null,
  ...over,
});
const unassignedNew = lead({ setter_id: null, setter_manager_id: null, status: 'new' });
const unassignedOld = lead({ setter_id: null, setter_manager_id: null, status: 'lost' });

test('a rep sees the leads where they are the setter or the closer', () => {
  assert.ok(canAccessLead(setter, lead()));
  assert.equal(canAccessLead(otherSetter, lead()), false);
  assert.equal(canAccessLead(closer, lead()), false);
  assert.ok(canAccessLead(closer, lead({ closer_id: 20, closer_manager_id: 40, status: 'set' })));
  assert.ok(canAccessLead(both, lead({ setter_id: 11, closer_id: 30 })));
});

test('setters also see new leads with no setter; closers do not', () => {
  assert.ok(canAccessLead(setter, unassignedNew));
  assert.ok(canAccessLead(both, unassignedNew));
  assert.equal(canAccessLead(closer, unassignedNew), false);
  assert.equal(canAccessLead(setter, unassignedOld), false);
  // A new lead that already has a closer but no setter is still in the setters' pool.
  assert.ok(canAccessLead(setter, lead({ setter_id: null, closer_id: 20, status: 'new' })));
});

test("a manager sees their team's leads and leads with no owner, not another team's", () => {
  assert.ok(canAccessLead(manager, lead()));
  assert.ok(canAccessLead(manager, lead({ setter_id: 99, setter_manager_id: 41, closer_id: 20, closer_manager_id: 40 })));
  assert.ok(canAccessLead(manager, unassignedNew));
  assert.ok(canAccessLead(manager, unassignedOld));
  assert.equal(canAccessLead(otherManager, lead()), false);
  assert.ok(canAccessLead(otherManager, unassignedOld));
  // A manager who owns a lead themselves.
  assert.ok(canAccessLead(otherManager, lead({ closer_id: 41 })));
  // Without the manager ids loaded the team branch cannot pass.
  assert.equal(canAccessLead(manager, { setter_id: 10, closer_id: null, status: 'working' }), false);
});

test('top management sees everything; no user or no role sees nothing', () => {
  for (const l of [lead(), unassignedNew, unassignedOld, lead({ setter_id: 99, setter_manager_id: 98 })]) {
    assert.ok(canAccessLead(exec, l));
    assert.equal(canAccessLead(nobody, l), false);
    assert.equal(canAccessLead(null, l), false);
  }
  assert.equal(canAccessLead(exec, null), false);
});

test('leadAccess: top management has no condition', () => {
  assert.deepEqual(leadAccess(exec), { sql: 'true', params: [] });
  assert.deepEqual(leadAccess(nobody), { sql: 'false', params: [] });
});

test('leadAccess: a setter is limited to their own leads plus unassigned new ones', () => {
  const access = leadAccess(setter);
  assert.deepEqual(access.params, [10]);
  assert.equal(
    access.sql,
    "(l.setter_id = $1::bigint or l.closer_id = $1::bigint or (l.setter_id is null and l.status = 'new'))",
  );
});

test('leadAccess: a closer gets no unassigned leads', () => {
  const access = leadAccess(closer, { alias: 'x', firstParam: 4 });
  assert.equal(access.sql, '(x.setter_id = $4::bigint or x.closer_id = $4::bigint)');
  assert.deepEqual(access.params, [20]);
});

test('leadAccess: a manager is limited to their team and unowned leads, with one parameter', () => {
  const access = leadAccess(manager, { firstParam: 3 });
  assert.deepEqual(access.params, [40]);
  assert.match(access.sql, /l\.setter_id is null and l\.closer_id is null/);
  assert.match(access.sql, /team\.manager_id = \$3::bigint or team\.id = \$3::bigint/);
  assert.doesNotMatch(access.sql, /status = 'new'/);
  assert.doesNotMatch(access.sql, /\$[124-9]/);
});

test('leadAccess never puts the user id into the SQL text', () => {
  for (const roles of [['setter'], ['closer'], ['setter', 'closer'], ['manager'], ['manager', 'setter']]) {
    const { sql, params } = leadAccess({ id: 987654, roles });
    assert.doesNotMatch(sql, /987654/);
    assert.deepEqual(params, [987654]);
  }
});

test('input clean-up', () => {
  assert.equal(normalisePhone(' +44 (0)20 7946-0000 '), '+4402079460000');
  assert.equal(normalisePhone('020 7946 0000'), '02079460000');
  assert.equal(normalisePhone(' - '), null);
  assert.ok(isValidPhone('+44 20 7946 0000'));
  assert.equal(isValidPhone('12345'), false);
  assert.equal(isValidPhone('call me'), false);
  assert.ok(isValidEmail('a.b@example.test'));
  assert.equal(isValidEmail('a.b@example'), false);
  assert.equal(parseTier('Tier 2'), '2');
  assert.equal(parseTier(''), null);
  assert.equal(parseTier('4'), undefined);
  assert.equal(parseSource('Cold list'), 'cold_list');
  assert.equal(parseSource('opt-in'), 'opt_in');
  assert.equal(parseSource(''), null);
  assert.equal(parseSource('billboard'), undefined);
});

test('a call of at least the minimum length is a conversation; a shorter one is not', () => {
  assert.equal(resolveOutcome('call', 'connected', 240, 180), 'conversation');
  assert.equal(resolveOutcome('call', 'connected', 180, 180), 'conversation');
  assert.equal(resolveOutcome('call', 'no_answer', 200, 180), 'conversation');
  assert.equal(resolveOutcome('call', 'connected', 179, 180), 'connected');
  assert.equal(resolveOutcome('call', 'conversation', 60, 180), 'connected');
  assert.equal(resolveOutcome('call', 'conversation', null, 180), 'connected');
  assert.equal(resolveOutcome('call', 'no_answer', null, 180), 'no_answer');
  assert.equal(resolveOutcome('call', 'opted_out', 400, 180), 'opted_out');
  assert.equal(resolveOutcome('call', 'wrong_number', 400, 180), 'wrong_number');
  assert.equal(resolveOutcome('text', 'conversation', 400, 180), 'sent');
  assert.equal(resolveOutcome('email', 'opted_out', null, 180), 'opted_out');
});

test('the closer lead pool widens nothing: a closer sees a pool lead only once it is theirs', () => {
  // An opted-in lead with no closer, worked by nobody: in the pool, and still invisible to a closer.
  const unowned = { setter_id: null, closer_id: null, status: 'new' };
  const idleWithSetter = { setter_id: 10, closer_id: null, status: 'working', setter_manager_id: 40 };
  assert.equal(canAccessLead(closer, unowned), false);
  assert.equal(canAccessLead(closer, idleWithSetter), false);
  // Taking it sets closer_id, and ownership is what opens it.
  assert.equal(canAccessLead(closer, { ...unowned, closer_id: closer.id }), true);
  assert.equal(canAccessLead(closer, { ...idleWithSetter, closer_id: closer.id }), true);
  // Another closer still cannot open it.
  assert.equal(canAccessLead({ id: 21, roles: ['closer'] }, { ...unowned, closer_id: closer.id }), false);
  // The SQL rule for a closer is unchanged: owned leads only, no pool condition.
  assert.equal(leadAccess(closer).sql, '(l.setter_id = $1::bigint or l.closer_id = $1::bigint)');
  assert.doesNotMatch(leadAccess(closer).sql, /opted_in_at|is null/);
});

test('one wording for the lead tier', () => {
  assert.equal(TIER_FIELD_LABEL, 'Lead tier');
  assert.equal(tierLabel('2'), 'Tier 2');
  assert.equal(tierLabel(null), 'No tier');
  assert.equal(tierLabel(''), 'No tier');
});
