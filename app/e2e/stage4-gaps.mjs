// Stage 4 smoke test: the gaps closed after stage 3. Corrections and opt-out reversal, test leads,
// the closer lead pool, ramp caps, the sign-in and intake limits, the public form token, and the
// optional email (not configured here: the screens must say so and still show the link).
// Needs a migrated and freshly seeded dev database and the app already running with no
// RESEND_API_KEY set:   npm run db:seed && BASE_URL=http://localhost:3000 node e2e/stage4-gaps.mjs
// It changes seed data and settings: run "npm run db:seed" before any other smoke script.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import pg from 'pg';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';
import { pgConfig } from '../scripts/lib/pg-config.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'devpassword1';
const stamp = Date.now();

let stepNumber = 0;
async function step(name, fn) {
  stepNumber += 1;
  process.stdout.write(`${String(stepNumber).padStart(2)}. ${name} ... `);
  await fn();
  console.log('ok');
}

/** A signed-in page in its own context. `address` sets the client address the server sees. */
async function signIn(browser, email, { password = PASSWORD, address } = {}) {
  const context = await browser.newContext(address ? { extraHTTPHeaders: { 'x-forwarded-for': address } } : {});
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${BASE_URL}/`);
  return page;
}

async function expectStatus(page, target, status) {
  const response = await page.goto(`${BASE_URL}${target}`);
  assert.equal(response.status(), status, `${target} should give ${status}`);
}

/** The local database, for the two things the screens cannot do: moving a record back in time, and reading the server-only key. */
async function sql(text, params = []) {
  const client = new pg.Client(pgConfig());
  await client.connect();
  try {
    return (await client.query(text, params)).rows;
  } finally {
    await client.end();
  }
}

function localTime(zone, days, time = '12:00') {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  return `${new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)}T${time}`;
}

const counter = async (page, name) => Number(await page.locator(`[data-counter="${name}"]`).innerText());
const namesIn = (page, group) => page.locator(`[data-group="${group}"] tbody tr td:first-child a`).allInnerTexts();
const leadIdByName = async (page, name) => {
  await page.goto(`${BASE_URL}/leads?q=${encodeURIComponent(name)}`);
  return Number(await page.locator('tr[data-lead-id]').filter({ hasText: name }).first().getAttribute('data-lead-id'));
};

/** Open the correction form on a call screen and fill what is common to every correction. */
async function correct(page, { status, outcome, reason, before }) {
  const panel = page.getByTestId('correction-panel');
  if (!(await panel.evaluate((node) => node.open))) await panel.locator('summary').click();
  const form = page.locator('[data-form="correction"]');
  if (status) await form.getByLabel('What happened').selectOption(status);
  if (outcome !== undefined) await form.getByLabel('Corrected outcome').selectOption(outcome);
  if (before) await before(form);
  await form.getByLabel('Reason for the correction').fill(reason);
  await form.getByRole('button', { name: 'Save correction' }).click();
  return form;
}

const browser = await chromium.launch();
let failed = false;
try {
  const exec = await signIn(browser, 'exec@example.test');
  const manager = await signIn(browser, 'manager@example.test');
  const setter = await signIn(browser, 'setter@example.test');
  const closer = await signIn(browser, 'closer@example.test');
  const ids = {};
  for (const row of await sql(`select email, id from users where email like '%@example.test'`)) ids[row.email.split('@')[0]] = row.id;

  // =====================================================================
  // 13. Email, not configured
  // =====================================================================

  await step('settings say whether email is configured, as yes or no only', async () => {
    await exec.goto(`${BASE_URL}/admin/settings`);
    assert.equal((await exec.getByTestId('email-configured').innerText()).trim(), 'Email sending configured: no');
    const html = await exec.content();
    assert.ok(!/re_[A-Za-z0-9]{8,}/.test(html), 'no API key on the page');
  });

  await step('creating an invite with email not configured says no email was sent, and still shows the link', async () => {
    await exec.goto(`${BASE_URL}/admin/users`);
    await exec.getByText('Email sending is not configured, so no email is sent').waitFor();
    await exec.getByLabel('Email').fill(`e2e.s4.invite.${stamp}@example.test`);
    await exec.getByLabel('Name', { exact: true }).fill(`Ivy Invite ${stamp}`);
    await exec.getByLabel('Setter', { exact: true }).check();
    await exec.getByRole('button', { name: 'Create invite' }).click();
    const status = exec.getByTestId('email-status');
    await status.waitFor();
    assert.equal(await status.getAttribute('data-email-status'), 'not_configured');
    assert.match(await status.innerText(), /^No email was sent: email sending is not configured\. Copy the link/);
    assert.match(await exec.locator('#invite-link').inputValue(), new RegExp(`^${BASE_URL}/invite/[A-Za-z0-9_-]{20,}$`));
  });

  await step('a password reset link says the same and is still shown', async () => {
    await exec.goto(`${BASE_URL}/admin/users/${ids.both}`);
    await exec.getByText('Email sending is not configured, so no email is sent').waitFor();
    await exec.getByRole('button', { name: 'Generate reset link' }).click();
    const status = exec.getByTestId('email-status');
    await status.waitFor();
    assert.equal(await status.getAttribute('data-email-status'), 'not_configured');
    assert.match(await exec.locator('#reset-link').inputValue(), new RegExp(`^${BASE_URL}/reset/[A-Za-z0-9_-]{20,}$`));
  });

  await step('a cohort survey link asked to be emailed says no email was sent, and is still shown', async () => {
    await manager.goto(`${BASE_URL}/training`);
    await manager.locator('main table a[href^="/training/"]').first().click();
    await manager.waitForURL(/\/training\/\d+$/);
    await manager.locator('a[href*="/members/"]').first().click();
    await manager.waitForURL(/\/members\/\d+$/);
    const form = manager.locator('[data-form="survey-link"]');
    await form.getByText('Email sending is not configured: nothing will be sent').waitFor();
    await form.getByLabel(/^Email the link to /).check();
    await form.getByRole('button', { name: 'Create a private survey link' }).click();
    await form.getByText(/No email was sent: email sending is not configured\./).waitFor();
    assert.match(await form.locator('#survey-link-link').inputValue(), new RegExp(`^${BASE_URL}/training/survey/[A-Za-z0-9_-]{20,}$`));
  });

  // =====================================================================
  // 2. Test records
  // =====================================================================

  let testLeadId = 0;
  let testAppointmentUrl = '';
  const testLeadName = `Tess Trial ${stamp}`;
  const figures = {};
  /** The figures a test lead must not move: the setter's counters, the team's dials and sets, the leaderboard and the ladder. */
  async function readFigures() {
    await setter.goto(`${BASE_URL}/setter`);
    const out = { connects: await counter(setter, 'connects'), conversations: await counter(setter, 'conversations'), sets: await counter(setter, 'sets') };
    await manager.goto(`${BASE_URL}/team?period=today`);
    const cell = (rep, metric) => manager.locator(`tr[data-rep-id="${rep}"][data-segment="all"] td[data-metric="${metric}"]`).innerText();
    out.setterDials = await cell(ids.setter, 'dials');
    out.setterSets = await cell(ids.setter, 'sets');
    out.closerCloses = await cell(ids.closer, 'closes');
    out.teamSets = await manager.locator('[data-tile="sets"] .tile-value').innerText();
    out.bookingWindow = await manager.locator('[data-tile="booking_window"] .tile-value').innerText();
    await manager.goto(`${BASE_URL}/leaderboard`);
    out.closerBoard = await manager.locator(`[data-board="closes"] tr[data-user-id="${ids.closer}"] [data-month]`).innerText();
    out.setterBoard = await manager.locator(`[data-board="sets-closed"] tr[data-user-id="${ids.setter}"] [data-month]`).innerText();
    await closer.goto(`${BASE_URL}/closer`);
    out.closerHeld = await counter(closer, 'held');
    out.closerClosesToday = await counter(closer, 'closes');
    await closer.goto(`${BASE_URL}/ladder`);
    out.lifetime = await closer.locator('[data-lifetime="closer"] .tile-value').innerText();
    return out;
  }

  await step('any user can tick "test lead" when adding a lead; it carries a Test badge', async () => {
    Object.assign(figures, await readFigures());
    await setter.goto(`${BASE_URL}/leads/new`);
    await setter.getByLabel('Name', { exact: true }).fill(testLeadName);
    await setter.getByLabel('Email').fill(`e2e.s4.test.${stamp}@example.test`);
    await setter.getByLabel('Source', { exact: true }).selectOption('opt_in');
    // The one wording for the grade.
    await setter.getByLabel('Lead tier').selectOption({ label: 'Tier 1' });
    await setter.getByLabel('Test lead').check();
    await setter.getByRole('button', { name: 'Add lead' }).click();
    await setter.waitForURL(/\/leads\/\d+$/);
    testLeadId = Number(setter.url().split('/').pop());
    await setter.getByTestId('lead-facts').getByTestId('test-badge').waitFor();
    await setter.getByTestId('test-notice').waitFor();
    await setter.getByTestId('lead-facts').getByText('Tier 1').waitFor();
    // A rep cannot change the mark.
    assert.equal(await setter.locator('[data-form="test-lead"]').count(), 0);
    await setter.goto(`${BASE_URL}/leads?q=${encodeURIComponent(testLeadName)}`);
    await setter.locator(`tr[data-lead-id="${testLeadId}"]`).getByTestId('test-badge').waitFor();
    await setter.goto(`${BASE_URL}/setter`);
    await setter.locator(`tr[data-lead-id="${testLeadId}"]`).getByTestId('test-badge').waitFor();
  });

  await step("a test lead's calls, booking, held call and sale move no counter, tile, leaderboard or ladder figure", async () => {
    await setter.goto(`${BASE_URL}/leads/${testLeadId}`);
    await setter.getByLabel('Outcome').selectOption('connected');
    await setter.getByLabel('Minutes').fill('4');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged as a conversation').waitFor();
    for (const test of ['Budget', 'Authority', 'Need', 'Timing']) await setter.getByLabel(test, { exact: true }).selectOption('yes');
    await setter.getByRole('button', { name: 'Save qualification' }).click();
    await setter.locator('#qualification .form-message-ok').waitFor();
    const zone = /\(([^)]+)\)/.exec(await setter.locator('#scheduledAt-hint').innerText())[1];
    await setter.getByLabel('Book with closer').selectOption({ label: 'Casey Closer' });
    await setter.getByLabel('Appointment time').fill(localTime(zone, 1, '09:15'));
    await setter.getByLabel('Every decision maker will attend').check();
    await setter.getByRole('button', { name: 'Book appointment' }).click();
    await setter.getByTestId('appointment-summary').waitFor();
    // The closer holds the call and closes it.
    await closer.goto(`${BASE_URL}/leads/${testLeadId}`);
    await closer.getByTestId('current-appointment').getByRole('link', { name: 'Open the call screen' }).click();
    await closer.waitForURL(/\/appointments\/\d+$/);
    testAppointmentUrl = closer.url();
    await closer.getByTestId('appointment-facts').getByTestId('test-badge').waitFor();
    await closer.locator('#call-note-objections').fill('None raised.');
    await closer.getByRole('button', { name: /call note/i }).click();
    await closer.getByTestId('note-state').getByText('Saved for this call').waitFor();
    await closer.getByRole('button', { name: 'Mark held' }).click();
    const form = closer.locator('[data-form="outcome"]');
    await form.getByLabel('Closed', { exact: true }).check();
    await form.getByLabel('Sale amount').fill('9999');
    await form.getByLabel('An offer was made on this call').check();
    await form.getByRole('button', { name: 'Record outcome' }).click();
    await closer.getByTestId('outcome').getByText('Closed').waitFor();
    assert.deepEqual(await readFigures(), figures);
    // Not on the closer's referral block either, and the end-of-day report is prefilled without it.
    await closer.goto(`${BASE_URL}/daily`);
    assert.equal(await closer.getByLabel('Tagged closed').inputValue(), '0');
    assert.equal(await closer.getByLabel('Closes today').inputValue(), String(figures.closerClosesToday));
  });

  await step('a manager unmarks the lead and its activity counts; marked again, the figures are back', async () => {
    await manager.goto(`${BASE_URL}/leads/${testLeadId}`);
    await manager.getByRole('button', { name: 'Remove the test mark' }).click();
    await manager.getByText('Test mark removed. Its activity counts again.').waitFor();
    assert.equal(await manager.getByTestId('test-badge').count(), 0);
    const counted = await readFigures();
    assert.equal(counted.connects, figures.connects + 1);
    assert.equal(counted.sets, figures.sets + 1);
    assert.equal(Number(counted.setterDials), Number(figures.setterDials) + 1);
    assert.equal(Number(counted.closerBoard), Number(figures.closerBoard) + 1);
    assert.equal(Number(counted.setterBoard), Number(figures.setterBoard) + 1);
    assert.equal(counted.closerClosesToday, figures.closerClosesToday + 1);
    assert.equal(Number(counted.lifetime), Number(figures.lifetime) + 1);
    await manager.goto(`${BASE_URL}/leads/${testLeadId}`);
    await manager.getByRole('button', { name: 'Mark as a test lead' }).click();
    await manager.getByText('Marked as a test lead. Its activity no longer counts in any metric.').waitFor();
    await manager.getByTestId('lead-facts').getByTestId('test-badge').waitFor();
    assert.deepEqual(await readFigures(), figures);
    // Both changes are in the lead's history.
    await manager.goto(`${BASE_URL}/leads/${testLeadId}`);
    const history = manager.locator('#history [data-testid="audit-history"] li');
    assert.deepEqual(await history.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-audit-action'))), ['mark_test', 'unmark_test']);
  });

  // =====================================================================
  // 1. Correcting an outcome, and reversing an opt-out
  // =====================================================================

  let callUrl = '';
  let appointmentId = 0;
  let correctedLeadId = 0;
  const leadStatus = async (page) => (await page.getByTestId('lead-facts').locator('div').first().locator('dd').innerText()).trim();

  await step('the closer records a call as closed, then corrects it to pipeline: the sale goes and the lead is pipeline', async () => {
    await closer.goto(`${BASE_URL}/closer`);
    await closer.locator('[data-group="p1_setter"] tbody tr').filter({ hasText: 'Shiloh Bennett' }).getByRole('link', { name: 'Open call screen' }).click();
    await closer.waitForURL(/\/appointments\/\d+$/);
    callUrl = closer.url();
    appointmentId = Number(callUrl.split('/').pop());
    // Nothing is recorded yet, so there is nothing to correct.
    assert.equal(await closer.getByTestId('correction-panel').count(), 0);
    await closer.locator('#call-note-objections').fill('Asked about the start date.');
    await closer.getByRole('button', { name: /call note/i }).click();
    await closer.getByTestId('note-state').getByText('Saved for this call').waitFor();
    await closer.getByRole('button', { name: 'Mark held' }).click();
    const outcome = closer.locator('[data-form="outcome"]');
    await outcome.getByLabel('Closed', { exact: true }).check();
    await outcome.getByLabel('Sale amount').fill('4100');
    await outcome.getByRole('button', { name: 'Record outcome' }).click();
    await closer.getByText(/Sale: 4100\.00/).waitFor();
    await closer.getByText('No corrections have been made to this call.').waitFor();
    correctedLeadId = Number((await sql(`select lead_id from appointments where id = $1`, [appointmentId]))[0].lead_id);
    assert.equal((await sql(`select count(*)::int as n from sales where appointment_id = $1`, [appointmentId]))[0].n, 1);
    // The end-of-day report counts the call under its outcome tag.
    await closer.goto(`${BASE_URL}/daily`);
    assert.equal(await closer.getByLabel('Tagged closed').inputValue(), '1');
    assert.equal(await closer.getByLabel('Tagged pipeline').inputValue(), '0');
    await closer.goto(callUrl);

    // A reason is required.
    await closer.getByTestId('correction-panel').locator('summary').click();
    const form = closer.locator('[data-form="correction"]');
    await form.getByLabel('Corrected outcome').selectOption('pipeline');
    await form.getByTestId('correction-consequences').getByText('The sale linked to this call will be removed.').waitFor();
    assert.equal(await form.getByLabel('Reason for the correction').getAttribute('required'), '');
    await form.getByLabel('Reason for the correction').fill(`Tagged closed by mistake: the buyer asked for time (${stamp}).`);
    await form.getByRole('button', { name: 'Save correction' }).click();
    await closer.getByTestId('outcome').getByText('Pipeline').waitFor();
    assert.equal(await closer.getByText(/Sale: 4100/).count(), 0);
    assert.equal((await sql(`select count(*)::int as n from sales where appointment_id = $1`, [appointmentId]))[0].n, 0);
    assert.equal((await sql(`select status from leads where id = $1`, [correctedLeadId]))[0].status, 'pipeline');
    // The history names who, what it was, what it became, and why.
    const entry = closer.locator('#correct [data-testid="audit-history"] li').first();
    const text = await entry.innerText();
    assert.match(text, /Call corrected/);
    assert.match(text, /Casey Closer/);
    assert.match(text, /Held, closed changed to held, pipeline\. Sale removed\. Lead: Won to Pipeline\./);
    assert.ok(text.includes(`Tagged closed by mistake: the buyer asked for time (${stamp}).`));
    await closer.goto(`${BASE_URL}/daily`);
    assert.equal(await closer.getByLabel('Tagged closed').inputValue(), '0');
    assert.equal(await closer.getByLabel('Tagged pipeline').inputValue(), '1');
    await closer.goto(callUrl);
    const row = (await sql(`select actor_id, entity, action, before, after, reason from audit_log where entity = 'appointment' and entity_id = $1`, [appointmentId]))[0];
    assert.equal(row.actor_id, ids.closer);
    assert.deepEqual([row.before.status, row.before.outcome, row.before.lead_status, row.before.sale.amount], ['held', 'closed', 'won', 4100]);
    assert.deepEqual([row.after.status, row.after.outcome, row.after.lead_status, row.after.sale], ['held', 'pipeline', 'pipeline', null]);
  });

  await step('correcting to closed creates the sale again; correcting to next meeting books a follow-up, and away from it cancels that follow-up', async () => {
    const form = await correct(closer, { outcome: 'closed', reason: 'The buyer paid after all.', before: (f) => f.getByLabel('Corrected sale amount').fill('4300') });
    await form.getByText(/Correction saved\. A sale was created for this call\./).waitFor();
    await closer.getByText(/Sale: 4300\.00/).waitFor();
    assert.equal((await sql(`select status from leads where id = $1`, [correctedLeadId]))[0].status, 'won');
    // The sale is dated to the call, not to the correction.
    const dated = (await sql(`select s.closed_at = a.held_at as same from sales s join appointments a on a.id = s.appointment_id where a.id = $1`, [appointmentId]))[0];
    assert.equal(dated.same, true);

    const when = `${new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)}T14:00`;
    await correct(closer, { outcome: 'next_meeting', reason: 'It was a second meeting that was agreed, not a sale.', before: (f) => f.getByLabel('Corrected next meeting date and time').fill(when) });
    await closer.getByTestId('outcome').getByText('Next meeting').waitFor();
    const followUp = (await sql(`select id, status from appointments where created_from_id = $1`, [appointmentId]))[0];
    assert.equal(followUp.status, 'scheduled');
    assert.equal((await sql(`select count(*)::int as n from sales where appointment_id = $1`, [appointmentId]))[0].n, 0);
    assert.equal((await sql(`select status from leads where id = $1`, [correctedLeadId]))[0].status, 'set');
    await closer.goto(`${BASE_URL}/closer`);
    assert.ok((await namesIn(closer, 'p2')).includes('Shiloh Bennett'));

    await closer.goto(callUrl);
    await correct(closer, { status: 'no_show', reason: 'The buyer never joined: the call was not held.' });
    await closer.getByTestId('appointment-facts').getByText('No-show', { exact: true }).waitFor();
    assert.equal((await sql(`select status from appointments where id = $1`, [followUp.id]))[0].status, 'cancelled');
    assert.equal((await sql(`select status from leads where id = $1`, [correctedLeadId]))[0].status, 'pipeline');
    assert.equal(await closer.locator('#correct [data-testid="audit-history"] li').count(), 4);
  });

  await step('the setter of the call reads the history and cannot correct; another closer gets 403', async () => {
    await setter.goto(callUrl);
    await setter.locator('#correct [data-testid="audit-history"] li').first().waitFor();
    assert.equal(await setter.getByTestId('correction-panel').count(), 0);
    const both = await signIn(browser, 'both@example.test');
    await expectStatus(both, new URL(callUrl).pathname, 403);
    await both.context().close();
  });

  await step('changing to opted out applies the opt-out; only a manager or top management can change it back', async () => {
    await closer.goto(callUrl);
    const form = await correct(closer, { status: 'held', outcome: 'opted_out', reason: 'The buyer asked not to be contacted again.' });
    // The confirmation is required.
    await form.getByText('Tick the box to confirm the opt-out.').waitFor();
    await form.getByLabel('I confirm this buyer asked not to be contacted').check();
    await form.getByLabel('Reason for the correction').fill('The buyer asked not to be contacted again.');
    await form.getByRole('button', { name: 'Save correction' }).click();
    await closer.getByText('This lead has opted out and must not be contacted.').waitFor();
    const lead = (await sql(`select status, do_not_contact, status_before_opt_out from leads where id = $1`, [correctedLeadId]))[0];
    // The status it had is stored for a reversal: pipeline, after the no-show correction.
    assert.deepEqual([lead.status, lead.do_not_contact, lead.status_before_opt_out], ['opted_out', true, 'pipeline']);

    // The closer cannot reverse it, in the form or on the server.
    await closer.goto(callUrl);
    await closer.getByTestId('correction-panel').locator('summary').click();
    const again = closer.locator('[data-form="correction"]');
    await again.getByLabel('Corrected outcome').selectOption('pipeline');
    await again.getByText('Only a manager or top management can do that.').waitFor();
    assert.equal(await again.getByLabel('I confirm the buyer asked to be contacted again').count(), 0);
    await again.getByLabel('Reason for the correction').fill('Trying to undo the opt-out.');
    await again.getByRole('button', { name: 'Save correction' }).click();
    await again.getByText('Only a manager or top management can reverse an opt-out.').waitFor();
    assert.equal((await sql(`select do_not_contact from leads where id = $1`, [correctedLeadId]))[0].do_not_contact, true);

    // The closer's manager can, with the confirmation.
    await manager.goto(callUrl);
    const refused = await correct(manager, { outcome: 'pipeline', reason: 'The buyer wrote to say they want a call after all.' });
    await refused.getByText('Tick the box to confirm the buyer asked to be contacted again.').waitFor();
    await refused.getByLabel('I confirm the buyer asked to be contacted again').check();
    await refused.getByLabel('Reason for the correction').fill('The buyer wrote to say they want a call after all.');
    await refused.getByRole('button', { name: 'Save correction' }).click();
    await manager.getByTestId('outcome').getByText('Pipeline').waitFor();
    const after = (await sql(`select status, do_not_contact from leads where id = $1`, [correctedLeadId]))[0];
    assert.deepEqual([after.status, after.do_not_contact], ['pipeline', false]);
    assert.equal(await manager.getByText('This lead has opted out and must not be contacted.').count(), 0);
  });

  await step('after 24 hours the closer can no longer correct; the manager and top management still can', async () => {
    await sql(`update appointments set status_at = now() - interval '25 hours', held_at = now() - interval '25 hours' where id = $1`, [appointmentId]);
    await closer.goto(callUrl);
    assert.equal(await closer.getByTestId('correction-panel').count(), 0);
    await closer.getByTestId('correction-closed').getByText(/The closer can correct a call for 24 hours after recording it/).waitFor();
    await manager.goto(callUrl);
    await manager.getByTestId('correction-panel').locator('summary').click();
    await manager.getByTestId('correction-panel').getByText("As the closer's manager or top management you can correct this call at any time.").waitFor();
    await exec.goto(callUrl);
    const form = await correct(exec, { outcome: '', reason: 'Outcome withdrawn while the recording is checked.' });
    await form.getByText(/Correction saved\./).waitFor();
    await exec.getByTestId('outcome').getByText('Not recorded').waitFor();
    // Held with no outcome: the lead is set again until the outcome is recorded.
    assert.equal((await sql(`select status from leads where id = $1`, [correctedLeadId]))[0].status, 'set');
    assert.equal((await sql(`select count(*)::int as n from audit_log where entity = 'appointment' and entity_id = $1`, [appointmentId]))[0].n, 7);
  });

  await step('an opt-out on the lead page is reversed by a manager only, with a reason and a confirmation; the status comes back', async () => {
    // A working lead of the setter's, with nothing booked.
    const id = await leadIdByName(setter, 'Morgan Ellis');
    await setter.goto(`${BASE_URL}/leads/${id}`);
    assert.equal(await leadStatus(setter), 'Working');
    await setter.getByLabel(/I confirm this lead asked not to be contacted/).check();
    await setter.getByRole('button', { name: 'Mark opted out' }).click();
    await setter.getByText('This lead has opted out and must not be contacted.').first().waitFor();
    // The rep is told who can reverse it, and has no form for it.
    await setter.locator('#opt-out').getByText('a manager or top management can reverse the opt-out').waitFor();
    assert.equal(await setter.locator('[data-form="reverse-opt-out"]').count(), 0);

    await manager.goto(`${BASE_URL}/leads/${id}`);
    const form = manager.locator('[data-form="reverse-opt-out"]');
    await form.getByLabel('Reason for reversing the opt-out').fill(`Buyer phoned to ask for a call (${stamp}).`);
    await form.getByRole('button', { name: 'Reverse the opt-out' }).click();
    await form.getByText('Tick the box to confirm the buyer asked to be contacted again.').waitFor();
    assert.equal((await sql(`select status from leads where id = $1`, [id]))[0].status, 'opted_out');
    await form.getByLabel('Reason for reversing the opt-out').fill(`Buyer phoned to ask for a call (${stamp}).`);
    await form.getByLabel('I confirm the buyer asked to be contacted again').check();
    await form.getByRole('button', { name: 'Reverse the opt-out' }).click();
    await manager.locator('#opt-out').getByRole('button', { name: 'Mark opted out' }).waitFor();
    assert.equal(await leadStatus(manager), 'Working');
    const entry = manager.locator('#history [data-testid="audit-history"] li').first();
    assert.match(await entry.innerText(), /Opt-out reversed/);
    assert.ok((await entry.innerText()).includes(`Buyer phoned to ask for a call (${stamp}).`));
    assert.match(await entry.innerText(), /Morgan Manager/);
    // Back in the setter's queue of leads to work.
    await setter.goto(`${BASE_URL}/leads/${id}`);
    await setter.getByRole('button', { name: 'Log attempt' }).waitFor();
  });

  await step('appointments cancelled by an opt-out stay cancelled when it is reversed', async () => {
    // Reese Calder has a buyer-booked call with the closer. Opt out, then reverse.
    const id = await leadIdByName(manager, 'Reese Calder');
    await manager.goto(`${BASE_URL}/leads/${id}`);
    await manager.getByLabel(/I confirm this lead asked not to be contacted/).check();
    await manager.getByRole('button', { name: 'Mark opted out' }).click();
    const form = manager.locator('[data-form="reverse-opt-out"]');
    await form.getByLabel('Reason for reversing the opt-out').fill('Opted out by mistake; the buyer confirmed they want the call.');
    await form.getByLabel('I confirm the buyer asked to be contacted again').check();
    await form.getByRole('button', { name: 'Reverse the opt-out' }).click();
    await manager.locator('#opt-out').getByRole('button', { name: 'Mark opted out' }).waitFor();
    const appointments = await sql(`select status from appointments where lead_id = $1`, [id]);
    assert.deepEqual(appointments.map((a) => a.status), ['cancelled']);
    // It was set; with nothing in the calendar it comes back as pipeline, ready to be rebooked.
    assert.equal(await leadStatus(manager), 'Pipeline');
  });

  // =====================================================================
  // 5. Closer lead pool
  // =====================================================================

  let poolBefore = 0;
  let jordanId = 0;
  await step('the closer cannot open a pool lead, sees only a count, and takes the newest opt-in', async () => {
    jordanId = await leadIdByName(manager, 'Jordan Reed');
    const rileyId = await leadIdByName(manager, 'Riley Hart');
    await expectStatus(closer, `/leads/${rileyId}`, 403);
    await expectStatus(closer, `/leads/${jordanId}`, 403);
    await closer.goto(`${BASE_URL}/closer`);
    const pool = closer.getByTestId('closer-pool');
    // The idle time is the app's own default, labelled as such.
    await pool.getByText("24 hours, this app's own default: the source gives no figure").waitFor();
    poolBefore = Number(/^(\d+) /.exec(await pool.getByTestId('closer-pool-count').innerText())[1]);
    assert.ok(poolBefore >= 3, `pool: ${poolBefore}`);
    // No names: the pool is a count.
    assert.equal(await pool.getByText('Riley Hart').count(), 0);
    await pool.getByRole('button', { name: 'Take next lead' }).click();
    await closer.waitForURL(/\/leads\/\d+$/);
    assert.equal(Number(closer.url().split('/').pop()), rileyId);
    await closer.getByRole('heading', { level: 1, name: 'Riley Hart' }).waitFor();
    await closer.getByTestId('lead-facts').getByText('Casey Closer').waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    assert.ok((await namesIn(closer, 'block_unbooked')).includes('Riley Hart'));
    assert.equal(Number(/^(\d+) /.exec(await closer.getByTestId('closer-pool-count').innerText())[1]), poolBefore - 1);
    // Nothing else widened: the next lead in the pool is still closed to the closer, and so is the setter's own new lead.
    await expectStatus(closer, `/leads/${jordanId}`, 403);
    await expectStatus(closer, `/leads/${await leadIdByName(manager, 'Taylor Brooks')}`, 403);
  });

  await step('a test lead is never handed out, and a manager can switch the pool off', async () => {
    await manager.goto(`${BASE_URL}/leads/${jordanId}`);
    await manager.getByRole('button', { name: 'Mark as a test lead' }).click();
    await manager.getByText('Marked as a test lead.').waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    assert.equal(Number(/^(\d+) /.exec(await closer.getByTestId('closer-pool-count').innerText())[1]), poolBefore - 2);
    await closer.getByTestId('closer-pool').getByRole('button', { name: 'Take next lead' }).click();
    await closer.waitForURL(/\/leads\/\d+$/);
    // Jordan Reed opted in more recently than Avery Stone, but is a test lead.
    await closer.getByRole('heading', { level: 1, name: 'Avery Stone' }).waitFor();
    await expectStatus(closer, `/leads/${jordanId}`, 403);

    await manager.goto(`${BASE_URL}/closer`);
    await manager.getByText('Closer lead pool settings').click();
    const form = manager.locator('[data-form="closer-pool-settings"]');
    await form.getByLabel('Closers can take leads from the pool').uncheck();
    await form.getByRole('button', { name: 'Save pool settings' }).click();
    await form.getByText('Closer lead pool saved.').waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    await closer.getByTestId('closer-pool-off').waitFor();
    assert.equal(await closer.getByTestId('closer-pool').getByRole('button', { name: 'Take next lead' }).count(), 0);
    // A closer cannot change the setting.
    assert.equal(await closer.getByText('Closer lead pool settings').count(), 0);
    // On again, with the team's own idle time.
    await manager.goto(`${BASE_URL}/closer`);
    await manager.getByText('Closer lead pool settings').click();
    await form.getByLabel('Closers can take leads from the pool').check();
    await form.getByLabel('Hours without setter activity before a closer may take a lead').fill('1000');
    await form.getByRole('button', { name: 'Save pool settings' }).click();
    await form.getByText('Closer lead pool saved.').waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    await closer.getByTestId('closer-pool').getByText("1000 hours, the team's own setting").waitFor();
    // Nothing has been idle for 1,000 hours except leads no setter ever had.
    await closer.getByTestId('closer-pool').getByRole('button', { name: 'Take next lead' }).waitFor();
    await form.getByLabel('Hours without setter activity before a closer may take a lead').fill('');
    await form.getByRole('button', { name: 'Save pool settings' }).click();
    await form.getByText('Closer lead pool saved.').waitFor();
  });

  // =====================================================================
  // 6. Ramp gate caps
  // =====================================================================

  const setThreshold = async (name, value) => {
    await exec.goto(`${BASE_URL}/company/targets`);
    const form = exec.locator('form[data-form="targets"]');
    await form.locator(`#${name}`).fill(String(value));
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
  };
  const setEnforce = async (on) => {
    await exec.goto(`${BASE_URL}/company/targets`);
    const form = exec.locator('form[data-form="targets"]');
    await form.getByLabel('Enforce the ramp gate caps').setChecked(on);
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
  };
  let connectsNow = 0;
  let workLeadId = 0;

  await step('a rep with no ramp record is never capped, whatever the cap', async () => {
    await setter.goto(`${BASE_URL}/setter`);
    connectsNow = await counter(setter, 'connects');
    // One more connect allowed today for anyone at setter gate 1.
    await setThreshold('ramp_setter_gate1_connect_cap', connectsNow + 1);
    await setter.goto(`${BASE_URL}/setter`);
    assert.equal(await setter.locator('[data-testid^="cap-"]').count(), 0);
    assert.equal(await setter.getByRole('button', { name: 'Take next lead' }).isDisabled(), false);
    await manager.goto(`${BASE_URL}/team/${ids.setter}`);
    assert.equal(await manager.getByTestId('ramp-caps').count(), 0);
    await manager.locator('[data-track="setter"] [data-gate="gate1"]').getByTestId('cap-guidance').getByText('Not enforced for this rep').waitFor();
  });

  await step('the manager starts a ramp record at setter gate 1: the queue shows the cap, and reaching it blocks further connects', async () => {
    await manager.locator('[data-track="setter"] [data-gate="gate1"]').getByRole('button', { name: 'Start the ramp record at this gate (the cap is enforced)' }).click();
    await manager.locator('[data-track="setter"] [data-gate="gate1"][data-active="yes"]').waitFor();
    await manager.locator('[data-track="setter"] [data-gate="gate1"]').getByTestId('cap-guidance').getByText('Enforced: this rep has an active ramp record at this gate').waitFor();
    await manager.getByTestId('ramp-caps').getByText(`${connectsNow} of ${connectsNow + 1} connects today`).waitFor();

    await setter.goto(`${BASE_URL}/setter`);
    const line = setter.getByTestId('cap-connects');
    assert.equal(await line.getAttribute('data-cap-blocked'), 'no');
    assert.match(await line.innerText(), new RegExp(`Ramp cap, setter gate 1: ${connectsNow} of ${connectsNow + 1} connects today\\.`));
    // One connect reaches the cap.
    workLeadId = await leadIdByName(setter, 'Taylor Brooks');
    await setter.goto(`${BASE_URL}/leads/${workLeadId}`);
    assert.equal(await setter.getByTestId('cap-connects').count(), 0);
    await setter.getByLabel('Outcome').selectOption('connected');
    await setter.getByLabel('Seconds').fill('40');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged.').waitFor();

    await setter.goto(`${BASE_URL}/setter`);
    assert.equal(await line.getAttribute('data-cap-blocked'), 'yes');
    assert.match(await line.innerText(), new RegExp(`${connectsNow + 1} of ${connectsNow + 1} connects today\\. The cap is reached\\. No further connect can be logged today\\.`));
    assert.equal(await setter.getByRole('button', { name: 'Take next lead' }).isDisabled(), true);

    // The attempt form says so, and the server refuses a call that connected.
    await setter.goto(`${BASE_URL}/leads/${workLeadId}`);
    await setter.locator('#log').getByTestId('cap-connects').getByText('The cap is reached').waitFor();
    await setter.getByLabel('Outcome').selectOption('connected');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-error').getByText('The cap is reached. No further connect can be logged today.').waitFor();
    // A long call that would count as a conversation is refused too, whatever outcome was chosen.
    await setter.getByLabel('Outcome').selectOption('no_answer');
    await setter.getByLabel('Minutes').fill('5');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-error').getByText('The cap is reached').waitFor();
    // A dial nobody answered is still recorded.
    await setter.getByLabel('Outcome').selectOption('no_answer');
    await setter.getByLabel('Minutes').fill('0');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged.').waitFor();
    await setter.goto(`${BASE_URL}/setter`);
    assert.equal(await counter(setter, 'connects'), connectsNow + 1);
  });

  await step('setter gate 2 caps sets a day: the booking form says so and the server refuses the booking', async () => {
    await setter.goto(`${BASE_URL}/setter`);
    const setsNow = await counter(setter, 'sets');
    await setThreshold('ramp_setter_gate2_set_cap', setsNow);
    await manager.goto(`${BASE_URL}/team/${ids.setter}`);
    await manager.locator('[data-track="setter"] [data-gate="gate2"]').getByRole('button', { name: 'Start the ramp record at this gate (the cap is enforced)' }).click();
    await manager.locator('[data-track="setter"] [data-gate="gate2"][data-active="yes"]').waitFor();

    await setter.goto(`${BASE_URL}/setter`);
    assert.equal(await setter.getByTestId('cap-sets').getAttribute('data-cap-blocked'), 'yes');
    await setter.goto(`${BASE_URL}/leads/${workLeadId}`);
    for (const test of ['Budget', 'Authority', 'Need', 'Timing']) await setter.getByLabel(test, { exact: true }).selectOption('yes');
    await setter.getByRole('button', { name: 'Save qualification' }).click();
    await setter.locator('#qualification .form-message-ok').waitFor();
    const booking = setter.locator('#booking');
    await booking.getByTestId('cap-booking').getByText(`Ramp cap, setter gate 2: ${setsNow} of ${setsNow} sets today. The cap is reached. No further appointment can be booked today.`).waitFor();
    const button = booking.getByRole('button', { name: 'Book appointment' });
    assert.equal(await button.isDisabled(), true);
    // An appointment the buyer booked themselves is not capped.
    await setter.getByLabel('Booked by').selectOption('buyer');
    assert.equal(await booking.getByTestId('cap-booking').count(), 0);
    assert.equal(await button.isDisabled(), false);
    await setter.getByLabel('Booked by').selectOption('setter');
    // Past the form: the server still refuses.
    const zone = /\(([^)]+)\)/.exec(await setter.locator('#scheduledAt-hint').innerText())[1];
    await setter.getByLabel('Book with closer').selectOption({ label: 'Casey Closer' });
    await setter.getByLabel('Appointment time').fill(localTime(zone, 1, '15:45'));
    await setter.getByLabel('Every decision maker will attend').check();
    await button.evaluate((node) => node.removeAttribute('disabled'));
    await button.click();
    await booking.locator('.form-message-error').getByText('Not booked. Ramp cap, setter gate 2').waitFor();
    assert.equal(await setter.getByTestId('appointment-summary').count(), 0);
    assert.equal((await sql(`select count(*)::int as n from appointments where lead_id = $1`, [workLeadId]))[0].n, 0);
  });

  await step('the setting ramp.enforce_caps turns enforcement off and on', async () => {
    await setEnforce(false);
    await setter.goto(`${BASE_URL}/setter`);
    const line = setter.getByTestId('cap-connects');
    assert.equal(await line.getAttribute('data-cap-blocked'), 'no');
    await line.getByText('Enforcement is switched off, so nothing is blocked.').waitFor();
    assert.equal(await setter.getByRole('button', { name: 'Take next lead' }).isDisabled(), false);
    await manager.goto(`${BASE_URL}/team/ramp`);
    await manager.getByTestId('ramp-caps-note').getByText('Cap enforcement is switched off').waitFor();
    await setEnforce(true);
    await setter.goto(`${BASE_URL}/setter`);
    assert.equal(await line.getAttribute('data-cap-blocked'), 'yes');
  });

  await step('a manager lifts the cap for one rep for today, with a reason; it is recorded and the rep can go on', async () => {
    // A rep cannot lift their own cap.
    await setter.goto(`${BASE_URL}/team/${ids.setter}`);
    await setter.getByTestId('ramp-caps').waitFor();
    assert.equal(await setter.locator('[data-form="cap-override"]').count(), 0);
    await manager.goto(`${BASE_URL}/team/${ids.setter}`);
    const form = manager.locator('[data-form="cap-override"]');
    await form.getByLabel('Reason for lifting the cap today').fill(`Covering for a colleague who is ill (${stamp}).`);
    await form.getByRole('button', { name: 'Lift the cap for today' }).click();
    await manager.getByTestId('cap-override').getByText(`by Morgan Manager`).waitFor();
    assert.ok((await manager.getByTestId('cap-override').innerText()).includes(`Covering for a colleague who is ill (${stamp}).`));
    const audit = (await sql(`select actor_id, action, reason, after from audit_log where entity = 'user' and entity_id = $1`, [ids.setter]))[0];
    assert.deepEqual([audit.actor_id, audit.action, audit.reason, audit.after.overridden], [ids.manager, 'ramp_cap_override', `Covering for a colleague who is ill (${stamp}).`, true]);
    await manager.locator('#ramp [data-testid="audit-history"]').getByText('Ramp cap lifted for the day').waitFor();

    await setter.goto(`${BASE_URL}/setter`);
    const line = setter.getByTestId('cap-connects');
    assert.equal(await line.getAttribute('data-cap-blocked'), 'no');
    await line.getByText('has been lifted for today by a manager').waitFor();
    await setter.goto(`${BASE_URL}/leads/${workLeadId}`);
    await setter.getByLabel('Outcome').selectOption('connected');
    await setter.getByLabel('Seconds').fill('30');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged.').waitFor();
    // The other reps were never affected.
    const both = await signIn(browser, 'both@example.test');
    await both.goto(`${BASE_URL}/setter`);
    assert.equal(await both.locator('[data-testid^="cap-"]').count(), 0);
    await both.context().close();
  });

  await step('the ramp list shows days since start against the deadline and flags a rep past it who is not fully ramped', async () => {
    await manager.goto(`${BASE_URL}/team/ramp`);
    const row = manager.locator(`tr[data-rep-id="${ids.setter}"][data-track="setter"]`);
    const cell = await row.locator('[data-cell="deadline"]').innerText();
    const [, days, deadline] = /^(\d+) of (\d+)/.exec(cell);
    assert.equal(Number(deadline), 60);
    assert.ok(Number(days) > 60, `days since start: ${days}`);
    assert.equal(await row.getAttribute('data-overdue'), 'yes');
    await row.getByText('Past the deadline').waitFor();
    await manager.getByTestId('ramp-deadline').getByText(/within 60 days of starting\. \d+ reps? (is|are) past it and not fully ramped\./).waitFor();
    await manager.getByTestId('ramp-deadline').getByText("source team's figure").waitFor();
    assert.match(await row.locator('[data-cell="cap"]').innerText(), /connects a day\s+Enforced/);
    // The closer track has no deadline in the playbook.
    await manager.locator(`tr[data-rep-id="${ids.closer}"][data-track="closer"] [data-cell="deadline"]`).getByText('No deadline for this track').waitFor();
    // Back to the source team's figures for whoever runs next.
    await setThreshold('ramp_setter_gate1_connect_cap', 30);
    await setThreshold('ramp_setter_gate2_set_cap', 3);
  });

  // =====================================================================
  // 3, 4, 8 and 9. Dial time, outcome tags, the booking window tile, coaching actuals
  // =====================================================================

  await step('the end-of-day report lists the four outcome tags and takes dial minutes, with a labelled suggestion', async () => {
    await setter.goto(`${BASE_URL}/daily`);
    const form = setter.locator('[data-form="report"]');
    const tags = await form.locator('[data-fieldset="outcomes"] label').allInnerTexts();
    assert.deepEqual(tags, ['Tagged closed', 'Tagged next meeting booked', 'Tagged pipeline', 'Tagged opt-out']);
    // The suggestion is the summed length of the calls logged today (40 and 30 seconds; the test lead's call is left out), and says what it is.
    const hint = await form.getByTestId('dial-suggestion').innerText();
    const suggestion = Number(/Suggestion: (\d+) minutes?/.exec(hint)[1]);
    assert.match(hint, /the summed length of the calls you logged today\. It is a suggestion only: the time between calls is not logged/);
    const dial = form.getByLabel('Dial time today, in minutes');
    assert.equal(await dial.inputValue(), suggestion > 0 ? String(suggestion) : '');
    assert.equal(await dial.getAttribute('required'), null);
    await dial.fill('330');
    await form.locator('#notes_updated-yes').check();
    await form.locator('#messages_cleared-yes').check();
    await form.getByRole('button', { name: 'Submit report' }).click();
    await setter.getByTestId('report-state').getByText(/^Submitted/).waitFor();
    assert.equal(await setter.locator('[data-form="report"]').getByLabel('Dial time today, in minutes').inputValue(), '330');
  });

  await step('the rep page shows the reported dial time, and the promotion review is prefilled with the monthly average in hours', async () => {
    await manager.goto(`${BASE_URL}/team/${ids.setter}`);
    const tile = manager.getByTestId('dial-time').locator('[data-dial-month]').last();
    assert.equal((await tile.locator('.tile-value').innerText()).trim(), '5 h 30 min');
    await tile.getByText('Average over 1 reported day.').waitFor();
    assert.equal((await manager.locator('tr[data-report-day] [data-dial-minutes]').first().innerText()).trim(), '330');
    const now = new Date();
    const quarter = `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
    await manager.goto(`${BASE_URL}/team/promotions/${ids.setter}?quarter=${quarter}`);
    const row = manager.locator('tr[data-criterion="dial-time-per-day"]');
    const month = row.locator('input[name^="m"]').nth(now.getUTCMonth() % 3);
    assert.equal(await month.inputValue(), '5.5');
    assert.equal(await month.getAttribute('data-prefilled'), 'yes');
    await manager.getByText('Dial time is the monthly average of the dial minutes the rep reported at the end of each day').waitFor();
    assert.equal(await manager.getByText('Dial time is not recorded by the app').count(), 0);
  });

  await step('the booking window tile compares the average days from booking to the call with the stored target', async () => {
    await manager.goto(`${BASE_URL}/team?period=this_week`);
    const tile = manager.locator('[data-tile="booking_window"]');
    assert.match((await tile.locator('.tile-value').innerText()).trim(), /^\d+(\.\d)? days?$/);
    await tile.getByText(/^Inbound .+ · Outbound .+$/).waitFor();
    assert.equal(await tile.getAttribute('data-standing'), 'none');
    await exec.goto(`${BASE_URL}/company/targets`);
    const form = exec.locator('form[data-form="targets"]');
    const target = form.locator('tr[data-target="booking_window_days:team:any"] input');
    await target.fill('0.1');
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
    await manager.reload();
    assert.equal(await tile.getAttribute('data-standing'), 'alert');
    assert.match(await tile.locator('[data-tile-target]').innerText(), /Target 0\.1 days · above target/);
    await target.fill('30');
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
    await manager.reload();
    assert.equal(await tile.getAttribute('data-standing'), 'ok');
    await target.fill('');
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
  });

  await step("a coaching plan's week 1 actuals are filled in from the records; a typed figure is kept", async () => {
    await manager.goto(`${BASE_URL}/team/coaching`);
    await manager.locator('tr[data-plan-id]').first().getByRole('link', { name: 'Open' }).click();
    await manager.waitForURL(/\/team\/coaching\/\d+$/);
    await manager.getByTestId('coaching-actuals-note').waitFor();
    const cell = (row, week) => manager.locator(`tr[data-target-row="${row}"] input[name="${week}_actual_${row}"]`);
    // The seed plan started three days ago: week 1 is running, week 2 has not begun.
    for (const row of ['connects', 'conversations', 'sets', 'closes-from-sets']) {
      assert.match(await cell(row, 'w1').inputValue(), /^\d+$/, row);
      assert.equal(await cell(row, 'w1').getAttribute('data-prefilled'), 'yes');
      assert.equal(await cell(row, 'w2').inputValue(), '');
    }
    // Targets are never filled in: the playbook leaves them to the manager.
    assert.equal(await manager.locator('tr[data-target-row="connects"] input[name="w1_target_connects"]').inputValue(), '');
    await cell('sets', 'w1').fill('7');
    await manager.getByRole('button', { name: 'Save coaching plan' }).click();
    await manager.getByText('Coaching plan saved.').waitFor();
    await manager.reload();
    assert.equal(await cell('sets', 'w1').inputValue(), '7');
    assert.equal(await cell('sets', 'w1').getAttribute('data-prefilled'), 'no');
  });

  // =====================================================================
  // 10. Sign-in limit per email and client address
  // =====================================================================

  await step('five wrong passwords lock one address out; the right password from another address still signs in', async () => {
    const attacker = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.50, 10.0.0.1' } });
    const page = await attacker.newPage();
    const attempt = async (password) => {
      await page.goto(`${BASE_URL}/login`);
      await page.getByLabel('Email').fill('both@example.test');
      await page.getByLabel('Password').fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
    };
    for (let i = 0; i < 5; i += 1) {
      await attempt(`wrong-password-${i}`);
      await page.locator('.form-message-error').getByText('That email and password do not match.').waitFor();
    }
    // Locked: even the right password is refused from this address.
    await attempt(PASSWORD);
    await page.locator('.form-message-error').getByText('Too many attempts. Wait 15 minutes and try again.').waitFor();
    // The same address can still sign in to another account.
    await attempt('still-wrong');
    await page.locator('.form-message-error').getByText('Too many attempts.').waitFor();
    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel('Email').fill('closer@example.test');
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(`${BASE_URL}/`);
    await attacker.close();

    // The person themselves, from an address with no failures, is not locked out.
    const owner = await signIn(browser, 'both@example.test', { address: '198.51.100.77' });
    await owner.getByRole('heading', { level: 1, name: 'Hello, Blake Both' }).waitFor();
    await owner.context().close();
    // And the first address is still locked: the other address signing in does not unlock it.
    const again = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.50' } });
    const retry = await again.newPage();
    await retry.goto(`${BASE_URL}/login`);
    await retry.getByLabel('Email').fill('both@example.test');
    await retry.getByLabel('Password').fill(PASSWORD);
    await retry.getByRole('button', { name: 'Sign in' }).click();
    await retry.locator('.form-message-error').getByText('Too many attempts.').waitFor();
    await again.close();
    // Only a keyed hash of each address is stored.
    const stored = await sql(`select distinct ip_hash from login_attempts where email = 'both@example.test'`);
    assert.ok(stored.length >= 2, 'the two addresses are told apart');
    for (const row of stored) assert.match(row.ip_hash, /^[0-9a-f]{64}$/);
  });

  // =====================================================================
  // 11. Intake limit per token and client address
  // =====================================================================

  await step('intake answers 429 with Retry-After over the limit, per token and client address', async () => {
    await exec.goto(`${BASE_URL}/admin/settings`);
    // The defaults are the app's own and labelled so.
    await exec.getByTestId('intake-limits').getByText('In force now: 60 a minute and 600 an hour.').waitFor();
    const form = exec.locator('[data-form="intake-limits"]');
    assert.equal(await form.getByText("this app's own default, not the source's").count(), 2);
    await form.getByLabel('Intake calls allowed in one minute').fill('3');
    await form.getByRole('button', { name: 'Save intake limits' }).click();
    await form.getByText('Intake limits saved.').waitFor();
    await exec.reload();
    await exec.getByTestId('intake-limits').getByText('In force now: 3 a minute and 600 an hour.').waitFor();
    const url = await exec.locator('#intake-url').inputValue();

    const post = (address, n, target = url) =>
      fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': address },
        body: JSON.stringify({ name: `Rate Limit ${n} ${stamp}`, email: `e2e.s4.intake.${n}.${stamp}@example.test` }),
      });
    for (let n = 1; n <= 3; n += 1) assert.equal((await post('203.0.113.60', n)).status, 201, `call ${n}`);
    const limited = await post('203.0.113.60', 4);
    assert.equal(limited.status, 429);
    const retryAfter = Number(limited.headers.get('retry-after'));
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60, `Retry-After: ${limited.headers.get('retry-after')}`);
    assert.equal((await limited.json()).retry_after_seconds, retryAfter);
    // Nothing was created by the refused call.
    assert.equal((await sql(`select count(*)::int as n from leads where email = $1`, [`e2e.s4.intake.4.${stamp}@example.test`]))[0].n, 0);
    // Another client address has its own allowance; a wrong token is refused before any counting.
    assert.equal((await post('203.0.113.61', 5)).status, 201);
    assert.equal((await post('203.0.113.60', 6, url.replace(/token=.*/, 'token=wrong'))).status, 401);
    assert.equal((await post('203.0.113.60', 7)).status, 429);
    // Back to the app default.
    await form.getByLabel('Intake calls allowed in one minute').fill('');
    await form.getByRole('button', { name: 'Save intake limits' }).click();
    await form.getByText('Intake limits saved.').waitFor();
    assert.equal((await post('203.0.113.60', 8)).status, 201);
  });

  // =====================================================================
  // 12. The public application form token
  // =====================================================================

  await step('the application form refuses a submission that is too fast or carries a bad token, and accepts a real one', async () => {
    await exec.goto(`${BASE_URL}/hiring/settings`);
    await exec.getByLabel('Public application form is on').check();
    await exec.getByRole('button', { name: 'Save hiring settings' }).click();
    await exec.getByText('Hiring settings saved.').waitFor();

    const fill = async (page, email) => {
      await page.getByLabel('Your name').fill(`Fay Fast ${stamp}`);
      await page.getByLabel('Email').fill(email);
      await page.getByLabel('Phone').fill('+44 20 7946 0888');
      await page.getByLabel('Years of selling experience').fill('3');
      await page.locator('#match_buyer').fill('Owners of small firms.');
      await page.locator('#match_process').fill('Six closes a week from warm leads.');
      await page.locator('#match_product').fill('A service on a monthly plan.');
      await page.locator('#video_url').fill('https://video.example.test/e2e-s4');
    };
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.70' } });
    const page = await context.newPage();
    const email = `e2e.s4.apply.${stamp}@example.test`;
    await page.goto(`${BASE_URL}/apply`);
    const token = await page.locator('input[name="form_token"]').inputValue();
    assert.match(token, /^[0-9a-z]+\.[0-9a-f]{64}$/);
    // Faster than a person, as a script would post it: refused with a neutral message, and nothing is stored.
    // (The browser's own required-field check is switched off so the post goes at once; the token is checked before anything else.)
    await page.locator('form[data-form="apply"]').evaluate((node) => node.setAttribute('novalidate', ''));
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText('We could not take this application. Please reload the page and send it again.').waitFor();
    assert.equal((await sql(`select count(*)::int as n from applicants where email = $1`, [email]))[0].n, 0);
    // A token that was not signed by this server.
    await page.goto(`${BASE_URL}/apply`);
    await fill(page, email);
    await page.locator('input[name="form_token"]').evaluate((node) => { node.value = `${node.value.split('.')[0]}.${'0'.repeat(64)}`; });
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText('We could not take this application. Please reload the page and send it again.').waitFor();
    // An empty token.
    await page.goto(`${BASE_URL}/apply`);
    await fill(page, email);
    await page.locator('input[name="form_token"]').evaluate((node) => { node.value = ''; });
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText('We could not take this application. Please reload the page and send it again.').waitFor();
    assert.equal((await sql(`select count(*)::int as n from applicants where email = $1`, [email]))[0].n, 0);
    // A page rendered a few seconds ago: accepted. The honeypot and the limits are still there.
    await page.goto(`${BASE_URL}/apply`);
    assert.equal(await page.locator('.hp input[name="website"]').count(), 1);
    await fill(page, email);
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByTestId('apply-thanks').waitFor();
    assert.equal((await sql(`select count(*)::int as n from applicants where email = $1`, [email]))[0].n, 1);
    // The limit per address still holds: this address has now used its five attempts in the hour.
    await page.goto(`${BASE_URL}/apply`);
    await fill(page, `e2e.s4.apply2.${stamp}@example.test`);
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByTestId('apply-thanks').waitFor();
    await page.goto(`${BASE_URL}/apply`);
    await fill(page, `e2e.s4.apply3.${stamp}@example.test`);
    await page.waitForTimeout(3200);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText(/too many have been sent from this connection/).waitFor();
    await context.close();
  });

  await step('the signing key is in the database and on no page, in no settings screen', async () => {
    const key = (await sql(`select value from settings where key = 'secret.form_token_key'`))[0].value;
    assert.match(key, /^[0-9a-f]{64}$/);
    const anonymous = await (await browser.newContext()).newPage();
    await anonymous.goto(`${BASE_URL}/apply`);
    assert.ok(!(await anonymous.content()).includes(key));
    await anonymous.context().close();
    for (const target of ['/admin/settings', '/hiring/settings', '/company/targets']) {
      await exec.goto(`${BASE_URL}${target}`);
      const html = await exec.content();
      assert.ok(!html.includes(key), `${target} shows the key`);
      assert.ok(!html.includes('form_token_key'), `${target} names the key`);
    }
    await exec.goto(`${BASE_URL}/hiring/settings`);
    await exec.getByLabel('Public application form is on').uncheck();
    await exec.getByRole('button', { name: 'Save hiring settings' }).click();
    await exec.getByText('Hiring settings saved.').waitFor();
  });

  console.log(`\nStage 4 smoke test passed (${stepNumber} steps). Run "npm run db:seed" before the other smoke scripts.`);
} catch (error) {
  failed = true;
  console.log('FAILED');
  console.error(error);
} finally {
  await browser.close();
  // The users, leads and applicants this script created are removed, so repeated runs leave nothing behind.
  await cleanupE2E();
}
process.exit(failed ? 1 : 0);
