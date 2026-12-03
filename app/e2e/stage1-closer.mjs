// Stage 1 smoke test for the closer workspace, the daily routine and password reset.
// Needs a migrated and freshly seeded dev database and the app already running:
//   npm run db:migrate && npm run db:seed
//   npm run build && npm run start
//   BASE_URL=http://localhost:3000 node e2e/stage1-closer.mjs
// It changes the seed data (appointments, a seed user's password), so run
// `npm run db:seed` again before any other smoke script.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'devpassword1';
const NEW_PASSWORD = 'a-new-password-42';
const stamp = Date.now();

let stepNumber = 0;
async function step(name, fn) {
  stepNumber += 1;
  process.stdout.write(`${String(stepNumber).padStart(2)}. ${name} ... `);
  await fn();
  console.log('ok');
}

async function signIn(browser, email, password = PASSWORD) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${BASE_URL}/`);
  return page;
}

/** The names listed in one group of the priority list. */
async function namesIn(page, group) {
  return page.locator(`[data-group="${group}"] tbody tr td:first-child a`).allInnerTexts();
}
const row = (page, group, name) => page.locator(`[data-group="${group}"] tbody tr`).filter({ hasText: name });

/** Open the call screen for a named buyer from the closer list. */
async function openCall(page, group, name) {
  await page.goto(`${BASE_URL}/closer`);
  await row(page, group, name).getByRole('link', { name: 'Open call screen' }).click();
  await page.waitForURL(/\/appointments\/\d+$/);
  await page.getByRole('heading', { name: `Call with ${name}` }).waitFor();
}

async function saveNote(page) {
  await page.locator('#call-note-objections').fill('Wants to speak to a partner first.');
  await page.locator('#call-note-approach').fill('Needs reassurance; bring the matching customer story.');
  await page.getByRole('button', { name: /call note/i }).click();
  await page.getByText(/^Note (updated|saved)\.$/).waitFor();
  await page.getByTestId('note-state').getByText('Saved for this call').waitFor();
}

const counter = async (page, name) => Number(await page.locator(`[data-counter="${name}"]`).innerText());

const browser = await chromium.launch();
let failed = false;
try {
  const closer = await signIn(browser, 'closer@example.test');
  let before = { held: 0, closes: 0 };

  await step('the closer sees the Closer list and Daily in the navigation', async () => {
    const nav = closer.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('link', { name: 'Daily', exact: true }).waitFor();
    await nav.getByRole('link', { name: 'Closer list', exact: true }).click();
    await closer.waitForURL(`${BASE_URL}/closer`);
    assert.equal(await nav.getByRole('link', { name: 'Setter queue', exact: true }).count(), 0);
  });

  await step('the priority list shows the six groups in order, each with the right buyers', async () => {
    const groups = await closer.locator('[data-group]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-group')));
    assert.deepEqual(groups, ['p1_buyer', 'p1_setter', 'p2', 'p3', 'block_referrals', 'block_unbooked']);
    const p1Buyer = await namesIn(closer, 'p1_buyer');
    assert.ok(p1Buyer.includes('Quincy Abbott') && p1Buyer.includes('Reese Calder'), `buyer-booked: ${p1Buyer}`);
    const p1Setter = await namesIn(closer, 'p1_setter');
    assert.ok(p1Setter.includes('Alex Winter') && p1Setter.includes('Shiloh Bennett'), `setter-booked: ${p1Setter}`);
    assert.deepEqual(await namesIn(closer, 'p2'), ['Tatum Hughes']);
    // Pipeline, newest contact first; the buyer last contacted 90 days ago is beyond the look-back.
    assert.deepEqual(await namesIn(closer, 'p3'), ['Vesper Doyle', 'Umber Collins', 'Indigo Marsh']);
    assert.deepEqual(await namesIn(closer, 'block_referrals'), ['Devon Shaw']);
    assert.deepEqual(await namesIn(closer, 'block_unbooked'), ['Yara Kemp', 'Zane Lindqvist']);
    // Opted out, and booked with another closer: in no group.
    for (const name of ['Ash Morrow', 'Wren Ibarra', 'Xavi Jensen', 'Charlie Frost']) {
      assert.equal(await closer.locator('[data-group] tbody').getByText(name).count(), 0, name);
    }
  });

  await step('each row says what is due now, and the counter strip shows the cap', async () => {
    await row(closer, 'p1_buyer', 'Reese Calder').getByText('Call now').first().waitFor();
    await row(closer, 'p1_buyer', 'Reese Calder').getByText(/Pull forward/).waitFor();
    await row(closer, 'p1_buyer', 'Quincy Abbott').getByText(/T1: text after the unanswered double dial/).waitFor();
    await row(closer, 'p1_setter', 'Alex Winter').getByText(/Reply in the handover thread/).waitFor();
    await row(closer, 'p2', 'Tatum Hughes').getByText(/Nurture/).waitFor();
    await row(closer, 'p3', 'Indigo Marsh').getByText(/Re-engagement 1: value/).waitFor();
    await row(closer, 'p3', 'Umber Collins').getByText(/Re-engagement starts once more than 14 days/).waitFor();
    await row(closer, 'p3', 'Vesper Doyle').getByText(/No-show message/).waitFor();
    assert.equal((await closer.locator('.counter-of').innerText()).trim(), 'of 20');
    await closer.getByText("source team's figure").first().waitFor();
    before = { held: await counter(closer, 'held'), closes: await counter(closer, 'closes') };
    // The pull-forward wordings come from the playbook, with the scarcity note.
    await closer.getByText('Pull forward: wordings for the ask').click();
    await closer.locator('[data-group="p1_buyer"]').getByText('Wording C claims an opening. Use only when true.').waitFor();
  });

  // ---------- a scheduled appointment: note, held, next meeting ----------

  await step('the call screen opens with the setter note, the qualification and the scripts in call order', async () => {
    await openCall(closer, 'p1_setter', 'Alex Winter');
    await closer.getByTestId('note-state').getByText(/Written by Sam Setter/).waitFor();
    assert.match(await closer.locator('#call-note-situation').inputValue(), /Sample note/);
    await closer.getByTestId('qualification-summary').getByText('Budget: yes').waitFor();
    await closer.getByRole('heading', { name: 'Contact timeline' }).waitFor();
    const panels = await closer.locator('aside > details > summary > span:first-child').allInnerTexts();
    assert.deepEqual(panels, ['The six-line note', '1. Introduction', '2. Discovery', '3. Pitch', '4. The ask', 'Objection library', 'Referral ask', 'Booking the next meeting']);
    // No outcome can be recorded before the call is held.
    assert.equal(await closer.locator('[data-form="outcome"]').count(), 0);
  });

  await step('the objection selector shows the chosen section', async () => {
    await closer.locator('[data-panel="objections"] > summary').click();
    const library = closer.locator('[data-panel="objections"]');
    await library.locator('summary', { hasText: 'The first loop: confirm value' }).waitFor();
    await library.locator('summary', { hasText: 'The bridge: acknowledge, associate, ask' }).waitFor();
    await library.locator('summary', { hasText: 'Universal responses' }).waitFor();
    assert.equal(await closer.locator('[data-objection="stalling"]').isVisible(), false);
    await closer.getByLabel('Specific objection').selectOption({ label: 'Stalling' });
    await closer.locator('[data-objection="stalling"] summary', { hasText: 'Stalling' }).waitFor();
    await closer.locator('[data-objection="stalling"]').getByText(/Core argument/).first().waitFor();
    assert.equal(await closer.locator('[data-objection="time"]').isVisible(), false);
    await closer.getByLabel('Specific objection').selectOption({ label: 'Money' });
    await closer.locator('[data-objection="money"] summary', { hasText: 'Money: the buyer truly does not have it' }).waitFor();
  });

  await step('the closer completes the call note, marks confirmed and marks the call held', async () => {
    await saveNote(closer);
    await closer.getByRole('button', { name: 'Mark confirmed' }).click();
    await closer.getByTestId('appointment-facts').getByText('Confirmed', { exact: true }).waitFor();
    await closer.getByRole('button', { name: 'Mark held' }).click();
    await closer.getByTestId('appointment-facts').getByText('Held', { exact: true }).waitFor();
    await closer.locator('[data-form="outcome"]').waitFor();
    // Exactly the four outcome tags.
    const tags = await closer.locator('[data-form="outcome"] input[name="outcome"]').evaluateAll((nodes) => nodes.map((node) => node.value));
    assert.deepEqual(tags, ['closed', 'next_meeting', 'pipeline', 'opted_out']);
  });

  await step('outcome next meeting books the follow-up in the same form, with the two-time wording', async () => {
    const form = closer.locator('[data-form="outcome"]');
    await form.getByLabel('Next meeting', { exact: true }).check();
    await form.getByText('Offer two times: the either/or rule').waitFor();
    await form.getByText(/End by offering a choice between two specific times/).waitFor();
    const when = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await form.getByLabel('Next meeting date and time').fill(`${when}T11:00`);
    await form.getByLabel('An offer was made on this call').check();
    await form.getByRole('button', { name: 'Record outcome' }).click();
    await closer.getByTestId('outcome').getByText('Next meeting').waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    const p2 = await namesIn(closer, 'p2');
    assert.ok(p2.includes('Alex Winter') && p2.includes('Tatum Hughes'), `priority 2: ${p2}`);
    assert.ok(!(await namesIn(closer, 'p1_setter')).includes('Alex Winter'));
    await row(closer, 'p2', 'Alex Winter').getByText(/Nurture 1: after the call/).waitFor();
    assert.equal(await counter(closer, 'held'), before.held + 1);
  });

  // ---------- confirmation templates ----------

  await step('a confirmation template is marked sent and the next step appears', async () => {
    await openCall(closer, 'p1_buyer', 'Quincy Abbott');
    const t1 = closer.locator('[data-template="confirm_t1"]');
    await t1.getByText(/Looking forward to our call/).waitFor();
    // The buyer's and the closer's names are filled into the playbook wording.
    await t1.locator('.ph-set', { hasText: 'Quincy Abbott' }).first().waitFor();
    await t1.locator('.ph-set', { hasText: 'Casey Closer' }).first().waitFor();
    assert.equal(await closer.locator('[data-template="confirm_t2_t4"]').count(), 0);
    await t1.getByRole('button', { name: /^Mark sent: T1/ }).click();
    const next = closer.locator('[data-template="confirm_t2_t4"]');
    await next.getByText(/Quick question before we speak/).waitFor();
    assert.equal(await closer.locator('[data-template="confirm_t1"]').count(), 0);
    await closer.locator('.timeline').getByText('Message marked as sent · T1: after an unanswered double dial').waitFor();
  });

  // ---------- closed, with the referral ask ----------

  let referralName = '';
  await step('an outcome is refused until the call note is saved for the call', async () => {
    await closer.getByRole('button', { name: 'Mark held' }).click();
    const form = closer.locator('[data-form="outcome"]');
    await form.getByText(/Save or update the call note above first/).waitFor();
    await form.getByLabel('Closed', { exact: true }).check();
    await form.getByRole('button', { name: 'Record outcome' }).click();
    await form.getByText(/Save or update the call note for this call first/).waitFor();
    await closer.getByTestId('outcome').getByText('Not recorded').waitFor();
    await saveNote(closer);
  });

  await step('outcome closed with an amount creates the sale and makes the lead a customer', async () => {
    const form = closer.locator('[data-form="outcome"]');
    await form.getByLabel('Closed', { exact: true }).check();
    await form.getByLabel('Sale amount').fill('3500');
    await form.getByLabel('Recording link').fill('https://recordings.example.test/quincy');
    await form.getByRole('button', { name: 'Record outcome' }).click();
    await closer.getByTestId('outcome').getByText('Closed').waitFor();
    await closer.getByText(/Sale: 3500\.00/).waitFor();
    await closer.getByRole('link', { name: 'Call recording' }).waitFor();
    await closer.getByTestId('referral-prompt').waitFor();
  });

  await step('the referral ask is logged with one name and the referred person becomes a lead', async () => {
    const ask = closer.locator('[data-form="referral-ask"]');
    await ask.getByLabel('Names received').fill('1');
    await ask.getByRole('button', { name: 'Log referral ask' }).click();
    await closer.getByTestId('referral-asks').getByText(/Asked on the call .*: 1 name received/).waitFor();
    referralName = `Rafa Referred ${stamp}`;
    const add = closer.locator('[data-form="referred-lead"]');
    await add.getByLabel("Referred person's name").fill(referralName);
    await add.getByLabel("Referred person's email").fill(`e2e.referral.${stamp}@example.test`);
    await add.getByRole('button', { name: 'Add referral lead' }).click();
    await closer.getByTestId('referred-leads').getByRole('link', { name: referralName }).click();
    await closer.waitForURL(/\/leads\/\d+$/);
    await closer.getByRole('heading', { name: referralName }).waitFor();
    const facts = closer.getByTestId('lead-facts');
    await facts.getByText(/^Referral\b/).first().waitFor();
    await facts.getByText('Quincy Abbott').first().waitFor();
    await facts.getByText('Casey Closer').waitFor();
  });

  await step('the customer leaves the referral block once asked, and the counters move', async () => {
    await closer.goto(`${BASE_URL}/closer`);
    assert.deepEqual(await namesIn(closer, 'block_referrals'), ['Devon Shaw']);
    assert.ok(!(await namesIn(closer, 'p1_buyer')).includes('Quincy Abbott'));
    assert.equal(await counter(closer, 'held'), before.held + 2);
    assert.equal(await counter(closer, 'closes'), before.closes + 1);
  });

  await step('a follow-up referral ask can be logged on a customer lead page', async () => {
    await row(closer, 'block_referrals', 'Devon Shaw').getByRole('link', { name: 'Open lead' }).click();
    await closer.waitForURL(/\/leads\/\d+/);
    await closer.getByRole('heading', { name: 'Log referral ask' }).waitFor();
    const ask = closer.locator('[data-form="referral-ask"]');
    await ask.getByRole('button', { name: 'Log referral ask' }).click();
    await closer.getByTestId('referral-asks').getByText(/Asked in follow-up .*: 0 names received/).waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    assert.deepEqual(await namesIn(closer, 'block_referrals'), []);
  });

  // ---------- no-show ----------

  await step('a no-show is marked and the no-show message is offered', async () => {
    await openCall(closer, 'p1_setter', 'Shiloh Bennett');
    await closer.getByRole('button', { name: 'Mark no-show' }).click();
    await closer.getByTestId('appointment-facts').getByText('No-show', { exact: true }).waitFor();
    const card = closer.locator('[data-template="noshow_d0"]');
    await card.getByText(/I think we got our times mixed up today/).waitFor();
    await card.getByText(/Double dial first/).waitFor();
    await closer.goto(`${BASE_URL}/closer`);
    await row(closer, 'p3', 'Shiloh Bennett').getByText('No-show being recovered').waitFor();
    // The lead page shows the same due step, with mark-as-sent.
    await row(closer, 'p3', 'Shiloh Bennett').getByRole('link', { name: 'Open lead' }).click();
    await closer.waitForURL(/\/leads\/\d+/);
    const onLead = closer.locator('#closer [data-template="noshow_d0"]');
    await onLead.getByRole('button', { name: /^Mark sent: No-show message/ }).click();
    await closer.locator('#closer').getByText(/no-show message is sent/).waitFor();
  });

  await step('the lead page links a closer to the current appointment', async () => {
    await closer.goto(`${BASE_URL}/closer`);
    await row(closer, 'p2', 'Tatum Hughes').getByRole('link', { name: 'Tatum Hughes' }).click();
    await closer.waitForURL(/\/leads\/\d+$/);
    await closer.getByTestId('current-appointment').getByRole('link', { name: 'Open the call screen' }).click();
    await closer.waitForURL(/\/appointments\/\d+$/);
    await closer.getByRole('heading', { name: 'Call with Tatum Hughes' }).waitFor();
    await closer.locator('[data-template^="nurture_"]').first().waitFor();
  });

  await step('a template that claims scarcity carries the playbook note next to the button', async () => {
    await closer.goto(`${BASE_URL}/closer`);
    await row(closer, 'p3', 'Indigo Marsh').getByRole('link', { name: 'Open lead' }).click();
    await closer.waitForURL(/\/leads\/\d+/);
    for (const stepNo of [1, 2, 3]) {
      const card = closer.locator(`#closer [data-template="reengage_${stepNo}"]`);
      assert.equal(await card.locator('.caution').count(), 0);
      await card.getByRole('button', { name: /^Mark sent: Re-engagement/ }).click();
      await closer.locator(`#closer [data-template="reengage_${stepNo + 1}"]`).waitFor();
    }
    const reoffer = closer.locator('#closer [data-template="reengage_4"]');
    await reoffer.locator('[data-caution="reengage_4"]').getByText(/use only when true/).waitFor();
  });

  // ---------- daily ----------

  await step('the closer fills the daily checklist', async () => {
    await closer.goto(`${BASE_URL}/daily`);
    const form = closer.locator('[data-form="checklist"]');
    const labels = await form.locator('.check label').allInnerTexts();
    assert.deepEqual(labels, ['Study', 'Role-play', 'Call review or shadowing', 'Exercise', 'Dial block']);
    await form.getByText("optional: the source team's practice").waitFor();
    await form.getByLabel('Study').check();
    await form.getByLabel('Role-play').check();
    await form.getByLabel('Exercise').check();
    await form.getByRole('button', { name: 'Save checklist' }).click();
    await form.getByText('Checklist saved.').waitFor();
    await closer.reload();
    assert.equal((await closer.getByTestId('checklist-progress').innerText()).trim(), '2 of 4');
    assert.equal(await closer.locator('[data-form="checklist"]').getByLabel('Study').isChecked(), true);
    assert.equal(await closer.locator('[data-form="checklist"]').getByLabel('Dial block').isChecked(), false);
    await closer.getByText('End-of-day checklist').first().waitFor();
    await closer.getByText(/Tag every call's outcome in the CRM/).waitFor();
  });

  await step("the end-of-day report is prefilled from today's records and submitted", async () => {
    const form = closer.locator('[data-form="report"]');
    assert.equal(Number(await form.getByLabel('Calls held today').inputValue()), before.held + 2);
    assert.equal(Number(await form.getByLabel('Closes today').inputValue()), before.closes + 1);
    assert.equal(await form.getByLabel('Referrals asked for').inputValue(), '2');
    assert.equal(await form.getByLabel('Referrals received').inputValue(), '1');
    await form.getByLabel('Sets made today').fill('1');
    await form.locator('#notes_updated-yes').check();
    await form.locator('#messages_cleared-no').check();
    await form.getByLabel('Link to the hardest call of the day').fill('https://recordings.example.test/hardest');
    await form.getByLabel('Blockers your manager should know about').fill(`Leads slow to answer ${stamp}`);
    await form.getByRole('button', { name: 'Submit report' }).click();
    await closer.getByTestId('report-state').getByText(/^Submitted/).waitFor();
    // One report a day: it can be corrected, not duplicated.
    const again = closer.locator('[data-form="report"]');
    assert.equal(await again.getByLabel('Sets made today').inputValue(), '1');
    await again.getByLabel('Sets made today').fill('2');
    await again.getByRole('button', { name: 'Update report' }).click();
    await again.getByText(/End-of-day report submitted/).waitFor();
    // A rep has no team page.
    const response = await closer.goto(`${BASE_URL}/daily/team`);
    assert.equal(response.status(), 403);
  });

  await step("the manager sees who has submitted today at /daily/team", async () => {
    const manager = await signIn(browser, 'manager@example.test');
    await manager.goto(`${BASE_URL}/daily`);
    await manager.getByRole('link', { name: 'Who has submitted today' }).click();
    await manager.waitForURL(`${BASE_URL}/daily/team`);
    const mine = manager.locator('tbody tr').filter({ hasText: 'Casey Closer' });
    assert.equal(await mine.getAttribute('data-submitted'), 'yes');
    await mine.getByText(/^Submitted \d\d:\d\d$/).waitFor();
    await mine.getByText('2 of 4').waitFor();
    await mine.getByText(`Leads slow to answer ${stamp}`).waitFor();
    const other = manager.locator('tbody tr').filter({ hasText: 'Sam Setter' });
    assert.equal(await other.getAttribute('data-submitted'), 'no');
    // A manager can open the list of a closer who reports to them.
    await manager.goto(`${BASE_URL}/closer`);
    await manager.getByRole('navigation', { name: 'Closer' }).getByRole('link', { name: 'Casey Closer' }).click();
    await manager.locator('[data-group="p2"]').getByText('Alex Winter').waitFor();
    await manager.context().close();
  });

  // ---------- access ----------

  await step('a closer cannot open an appointment belonging to another closer (403)', async () => {
    const both = await signIn(browser, 'both@example.test');
    await both.goto(`${BASE_URL}/closer`);
    const theirs = await both.locator('[data-group] tbody tr').filter({ hasText: 'Charlie Frost' }).getAttribute('data-appointment-id');
    assert.match(theirs ?? '', /^\d+$/);
    const allowed = await both.goto(`${BASE_URL}/appointments/${theirs}`);
    assert.equal(allowed.status(), 200);
    await both.context().close();
    const refused = await closer.goto(`${BASE_URL}/appointments/${theirs}`);
    assert.equal(refused.status(), 403);
    assert.equal((await closer.goto(`${BASE_URL}/appointments/999999999`)).status(), 404);
  });

  await step('the setter of an appointment can read its call screen but not record what happened', async () => {
    await closer.goto(`${BASE_URL}/closer`);
    const id = await row(closer, 'p1_buyer', 'Reese Calder').getAttribute('data-appointment-id');
    const setter = await signIn(browser, 'setter@example.test');
    const response = await setter.goto(`${BASE_URL}/appointments/${id}`);
    assert.equal(response.status(), 200);
    await setter.getByRole('heading', { name: 'Call with Reese Calder' }).waitFor();
    assert.equal(await setter.getByRole('button', { name: 'Mark held' }).count(), 0);
    assert.equal(await setter.getByRole('button', { name: /^Mark sent/ }).count(), 0);
    assert.equal((await setter.goto(`${BASE_URL}/closer`)).status(), 403);
    await setter.context().close();
  });

  // ---------- passwords ----------

  await step('a signed-in person changes their own password, with the current one required', async () => {
    await closer.goto(`${BASE_URL}/account`);
    await closer.getByLabel('Current password').fill('not-the-password');
    await closer.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await closer.getByLabel('Repeat the new password').fill(NEW_PASSWORD);
    await closer.getByRole('button', { name: 'Change password' }).click();
    await closer.getByText('That is not your current password.').waitFor();
    await closer.getByLabel('Current password').fill(PASSWORD);
    await closer.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await closer.getByLabel('Repeat the new password').fill(NEW_PASSWORD);
    await closer.getByRole('button', { name: 'Change password' }).click();
    await closer.getByText(/^Password changed/).waitFor();
    // Still signed in here, and the new password works in a fresh browser.
    await closer.goto(`${BASE_URL}/closer`);
    await closer.getByRole('heading', { name: 'Closer list' }).waitFor();
    const fresh = await signIn(browser, 'closer@example.test', NEW_PASSWORD);
    await fresh.context().close();
  });

  await step('top management generates a one-time reset link; it sets a new password and signs the person in', async () => {
    const exec = await signIn(browser, 'exec@example.test');
    await exec.goto(`${BASE_URL}/admin/users`);
    await exec.getByRole('link', { name: 'Blake Both', exact: true }).click();
    await exec.waitForURL(/\/admin\/users\/\d+$/);
    await exec.getByRole('button', { name: 'Generate reset link' }).click();
    const link = await exec.locator('#reset-link').inputValue();
    assert.match(link, /\/reset\/[A-Za-z0-9_-]{20,}$/);
    await exec.context().close();
    const path = new URL(link).pathname;

    // Generating the link does not lock the account: the old password still works.
    const stillIn = await signIn(browser, 'both@example.test');
    await stillIn.context().close();

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${BASE_URL}${path}`);
    await page.getByRole('heading', { name: 'Set a new password' }).waitFor();
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('Repeat the new password').fill('something-else-1');
    await page.getByRole('button', { name: 'Set new password' }).click();
    await page.getByText('The two passwords do not match.').waitFor();
    await page.getByLabel('New password', { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel('Repeat the new password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Set new password' }).click();
    await page.waitForURL(`${BASE_URL}/`);
    await page.getByRole('heading', { name: 'Hello, Blake Both' }).waitFor();
    await context.close();

    // The link works once.
    const reuse = await browser.newContext();
    const again = await reuse.newPage();
    await again.goto(`${BASE_URL}${path}`);
    await again.getByRole('heading', { name: 'This reset link is not valid' }).waitFor();
    // The old password no longer signs in; the new one does.
    await again.goto(`${BASE_URL}/login`);
    await again.getByLabel('Email').fill('both@example.test');
    await again.getByLabel('Password').fill(PASSWORD);
    await again.getByRole('button', { name: 'Sign in' }).click();
    await again.getByText('That email and password do not match.').waitFor();
    await reuse.close();
    const withNew = await signIn(browser, 'both@example.test', NEW_PASSWORD);
    await withNew.context().close();
  });

  await step('settings show the closer rules with their source figures, and the two the source leaves open', async () => {
    const exec = await signIn(browser, 'exec@example.test');
    await exec.goto(`${BASE_URL}/admin/settings`);
    const form = exec.locator('[data-form="closer-rules"]');
    assert.equal(await form.getByLabel('Re-engagement starts after (days since the last call)').inputValue(), '14');
    await form.getByText(/The source says "more than two weeks"/).waitFor();
    assert.equal(await form.getByLabel('Cap on scheduled calls a day').inputValue(), '20');
    assert.equal(await form.getByLabel('T7: hours before the call, cancel and rebook').inputValue(), '12');
    assert.equal(await form.getByLabel('Days between re-engagement steps').inputValue(), '');
    assert.equal(await form.getByLabel('No-show: contacts in the lighter second period').inputValue(), '');
    assert.equal((await form.locator('.source-figure').allInnerTexts()).length, 9);
    assert.equal(await form.getByText('The source gives no figure: leave it empty or set your own.').count(), 2);
    await form.getByRole('button', { name: 'Save closer rules' }).click();
    await form.getByText('Closer rules saved.').waitFor();
    await exec.context().close();
  });

  await step('a rep cannot generate reset links or open the admin pages', async () => {
    assert.equal((await closer.goto(`${BASE_URL}/admin/users`)).status(), 403);
  });

  await closer.context().close();
  console.log(`\nAll ${stepNumber} steps passed. Run "npm run db:seed" before the other smoke scripts.`);
} catch (err) {
  failed = true;
  console.log('FAILED');
  console.error(err);
} finally {
  await browser.close();
  // The users, leads and applicants this script created are removed, so repeated runs leave nothing behind.
  await cleanupE2E();
}
process.exit(failed ? 1 : 0);
