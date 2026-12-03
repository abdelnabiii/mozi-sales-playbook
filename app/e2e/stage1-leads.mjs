// Stage 1 smoke test for the leads module and the setter workspace. Needs a
// migrated and seeded dev database and the app already running:
//   npm run db:migrate && npm run db:seed
//   npm run build && npm run start
//   BASE_URL=http://localhost:3000 node e2e/stage1-leads.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';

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

async function signIn(browser, email) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`${BASE_URL}/`);
  return page;
}

async function counters(page) {
  await page.goto(`${BASE_URL}/setter`);
  const read = async (name) => Number(await page.locator(`[data-counter="${name}"]`).innerText());
  return { connects: await read('connects'), conversations: await read('conversations'), sets: await read('sets') };
}

/** A wall-clock time `days` calendar days from today in the zone, as a datetime-local value. */
function localTime(zone, days, time = '12:00') {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  return `${new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)}T${time}`;
}

const browser = await chromium.launch();
let failed = false;
try {
  // ---------- intake ----------
  let intakeUrl = '';
  let intakeId = 0;
  const intakeLead = { name: `Ina Take ${stamp}`, email: `e2e.intake.${stamp}@example.test`, phone: `+44 20 ${String(stamp).slice(-8)}` };

  await step('top management reads the intake address from settings', async () => {
    const exec = await signIn(browser, 'exec@example.test');
    await exec.goto(`${BASE_URL}/admin/settings`);
    intakeUrl = await exec.locator('#intake-url').inputValue();
    assert.match(intakeUrl, /\/api\/intake\?token=[0-9a-f]{32,}$/);
    // Use this run's origin whatever the settings page printed.
    intakeUrl = `${BASE_URL}/api/intake?token=${new URL(intakeUrl).searchParams.get('token')}`;
    await exec.context().close();
  });

  const post = (url, body, type = 'application/json') =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body: type === 'application/json' ? JSON.stringify(body) : body });

  await step('intake refuses a bad or missing token (401)', async () => {
    for (const url of [`${BASE_URL}/api/intake?token=not-the-token`, `${BASE_URL}/api/intake`, `${intakeUrl}0`]) {
      const response = await post(url, intakeLead);
      assert.equal(response.status, 401, url);
    }
  });

  await step('intake refuses invalid input (400) and an oversized body (413)', async () => {
    assert.equal((await post(intakeUrl, { email: intakeLead.email })).status, 400);
    assert.equal((await post(intakeUrl, { name: 'No Contact' })).status, 400);
    assert.equal((await post(intakeUrl, { name: 'Bad Email', email: 'nope' })).status, 400);
    assert.equal((await post(intakeUrl, '{not json')).status, 400);
    assert.equal((await post(intakeUrl, { name: 'Big', email: 'big@example.test', company: 'x'.repeat(40_000) })).status, 413);
  });

  await step('intake creates an opt-in lead (201), then returns the same id (200)', async () => {
    const created = await post(intakeUrl, { ...intakeLead, company: 'Take and Co', source_detail: 'e2e form' });
    assert.equal(created.status, 201);
    intakeId = (await created.json()).id;
    assert.ok(Number.isInteger(intakeId) && intakeId > 0);
    const again = await post(intakeUrl, { ...intakeLead, name: 'Someone Else' });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).id, intakeId);
    // Form-encoded, matched on the phone number alone, written differently.
    const form = new URLSearchParams({ name: 'Phone Match', phone: intakeLead.phone.replace(/ /g, '-') });
    const byPhone = await post(intakeUrl, form.toString(), 'application/x-www-form-urlencoded');
    assert.equal(byPhone.status, 200);
    assert.equal((await byPhone.json()).id, intakeId);
  });

  // ---------- the setter ----------
  const setter = await signIn(browser, 'setter@example.test');
  let leadId = 0;
  let leadName = '';
  let before = { connects: 0, conversations: 0, sets: 0 };
  const queueRow = () => setter.locator(`tr[data-lead-id="${leadId}"]`);

  await step('the setter sees Leads and the Setter queue in the navigation, and the counter strip', async () => {
    const nav = setter.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('link', { name: 'Leads', exact: true }).waitFor();
    await nav.getByRole('link', { name: 'Setter queue', exact: true }).click();
    await setter.waitForURL(`${BASE_URL}/setter`);
    before = await counters(setter);
    // No lead that is set, won, lost or opted out is in the seeded queue.
    const names = (await setter.locator('tr[data-lead-id] td:first-child a').allInnerTexts()).join('|');
    for (const name of ['Alex Winter', 'Devon Shaw', 'Emery Nash', 'Harper Quinn']) assert.ok(!names.includes(name), name);
    assert.ok(names.includes('Taylor Brooks'));
  });

  await step('the setter takes the next lead and lands on it', async () => {
    await setter.getByRole('button', { name: 'Take next lead' }).click();
    await setter.waitForURL(/\/leads\/\d+$/);
    leadId = Number(setter.url().split('/').pop());
    leadName = await setter.getByRole('heading', { level: 1 }).innerText();
    await setter.getByTestId('lead-facts').getByText('Sam Setter').waitFor();
    // The setter script sits beside the forms.
    await setter.locator('.split-side').getByText('Setter script skeleton').waitFor();
    await setter.locator('.split-side').getByText('The booking script').waitFor();
    await setter.locator('.split-side').getByText('Responses to a later date').waitFor();
  });

  let callsBefore = 0;
  await step('the taken lead is in the queue', async () => {
    await setter.goto(`${BASE_URL}/setter`);
    await queueRow().waitFor();
    callsBefore = Number((await queueRow().locator('[data-cell="calls-total"]').innerText()).split(' of ')[0]);
  });

  await step('logging a no-answer call updates the queue', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    await setter.getByLabel('Outcome').selectOption('no_answer');
    await setter.getByLabel('Attempt note').fill('Double dial, no answer.');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged.').waitFor();
    await setter.locator('#timeline').getByText('Call · No answer').first().waitFor();
    await setter.goto(`${BASE_URL}/setter`);
    await queueRow().waitFor();
    assert.match(await queueRow().locator('[data-cell="calls-total"]').innerText(), new RegExp(`^${callsBefore + 1} of \\d+$`));
    assert.match(await queueRow().locator('[data-cell="last-attempt"]').innerText(), /Call: No answer/);
    assert.deepEqual(await counters(setter), before);
  });

  await step('a 4-minute call is counted as a conversation', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    await setter.getByLabel('Outcome').selectOption('connected');
    await setter.getByLabel('Minutes').fill('4');
    await setter.getByLabel('Seconds').fill('0');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged as a conversation').waitFor();
    await setter.locator('#timeline').getByText('Call · Conversation · 4 min 00 s').waitFor();
    const after = await counters(setter);
    assert.equal(after.conversations, before.conversations + 1);
    assert.equal(after.connects, before.connects + 1);
    assert.match(await queueRow().locator('[data-cell="last-attempt"]').innerText(), /Call: Conversation/);
  });

  await step('a short connected call is a connect and not a conversation', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    await setter.getByLabel('Outcome').selectOption('conversation');
    await setter.getByLabel('Minutes').fill('1');
    await setter.getByRole('button', { name: 'Log attempt' }).click();
    await setter.locator('#log .form-message-ok').getByText('Logged as connected').waitFor();
    const after = await counters(setter);
    assert.equal(after.conversations, before.conversations + 1);
    assert.equal(after.connects, before.connects + 2);
  });

  await step('booking is blocked until the qualification tests are recorded', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    const zone = /\(([^)]+)\)/.exec(await setter.locator('#scheduledAt-hint').innerText())[1];
    await setter.getByLabel('Book with closer').selectOption({ label: 'Casey Closer' });
    await setter.getByLabel('Appointment time').fill(localTime(zone, 1));
    await setter.getByLabel('Every decision maker will attend').check();
    await setter.getByRole('button', { name: 'Book appointment' }).click();
    await setter.locator('#booking .form-message-error').getByText('Record all four qualification tests before booking').waitFor();
  });

  await step('the setter records the qualification', async () => {
    for (const test of ['Budget', 'Authority', 'Need', 'Timing']) await setter.getByLabel(test, { exact: true }).selectOption('yes');
    await setter.getByLabel('Deal breaker').fill('None found. Logistics checked.');
    await setter.getByLabel('Qualification notes').fill('Decides alone. Funds available now.');
    await setter.getByRole('button', { name: 'Save qualification' }).click();
    await setter.locator('#qualification .form-message-ok').waitFor();
    const summary = setter.getByTestId('qualification-summary');
    for (const test of ['Budget', 'Authority', 'Need', 'Timing']) await summary.getByText(`${test}: yes`).waitFor();
  });

  let zone = 'UTC';
  await step('booking 6 days out is blocked', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    zone = /\(([^)]+)\)/.exec(await setter.locator('#scheduledAt-hint').innerText())[1];
    await setter.getByLabel('Book with closer').selectOption({ label: 'Casey Closer' });
    await setter.getByLabel('Appointment time').fill(localTime(zone, 6));
    // The form says so before anything is sent.
    await setter.locator('#booking .notice-bad').getByText('This is 6 days out').waitFor();
    assert.equal(await setter.getByLabel(/Override the/).count(), 0);
    await setter.getByLabel('Every decision maker will attend').check();
    await setter.getByRole('button', { name: 'Book appointment' }).click();
    await setter.locator('#booking .form-message-error').getByText('Not booked.').waitFor();
    await setter.locator('#booking .form-message-error').getByText('not booked more than 4 days out').waitFor();
    assert.equal(await setter.getByTestId('appointment-summary').count(), 0);
    await setter.goto(`${BASE_URL}/setter`);
    await queueRow().waitFor();
  });

  await step('booking tomorrow with a closer sets the lead', async () => {
    await setter.goto(`${BASE_URL}/leads/${leadId}`);
    await setter.getByLabel('Book with closer').selectOption({ label: 'Casey Closer' });
    await setter.getByLabel('Appointment time').fill(localTime(zone, 1, '10:30'));
    assert.equal(await setter.locator('#booking .notice-bad').count(), 0);
    await setter.getByLabel('Every decision maker will attend').check();
    await setter.getByRole('button', { name: 'Book appointment' }).click();
    const summary = setter.getByTestId('appointment-summary');
    await summary.waitFor();
    assert.match(await summary.innerText(), /Booked with Casey Closer for .+10:30.+by the setter/);
    await setter.getByTestId('lead-facts').getByText('Set', { exact: true }).waitFor();
    await setter.getByTestId('lead-facts').getByText('Casey Closer').waitFor();
    await setter.locator('#timeline').getByText(/Appointment booked for .+ with Casey Closer/).waitFor();
  });

  await step('the handover template is shown and marked as sent', async () => {
    const card = setter.locator('[data-template="setter_handover"]');
    await card.waitFor();
    const text = await card.innerText();
    assert.ok(text.includes(leadName), 'the buyer is named in the template');
    assert.ok(text.includes('Casey Closer'), 'the closer is named in the template');
    assert.ok(text.includes('10:30'), 'the time is in the template');
    await card.getByRole('button', { name: 'Mark handover message as sent' }).click();
    await setter.locator('#handover .notice-good').getByText('Handover message marked as sent').waitFor();
    assert.equal(await card.count(), 0);
    await setter.locator('#timeline').getByText("Message marked as sent · Setter's handover message").waitFor();
  });

  await step('the setter writes the six-line call note', async () => {
    await setter.getByLabel('1. Situation').fill('Two sites, decides alone, funding confirmed.');
    await setter.getByLabel('2. Goal').fill('Wants it solved this quarter.');
    await setter.getByLabel('6. Next step').fill('Call booked for tomorrow 10:30; asset sent.');
    await setter.getByRole('button', { name: 'Save call note' }).click();
    await setter.locator('.note-list').getByText('Two sites, decides alone, funding confirmed.').waitFor();
    await setter.locator('.note-list').getByText('not established').first().waitFor();
  });

  await step('the lead has left the setter queue and the set is counted', async () => {
    const after = await counters(setter);
    assert.equal(after.sets, before.sets + 1);
    assert.equal(await queueRow().count(), 0);
    // It is still in the leads list, under Set.
    await setter.goto(`${BASE_URL}/leads?status=set`);
    await setter.locator(`tr[data-lead-id="${leadId}"]`).waitFor();
  });

  await step("a setter cannot open another setter's lead, or the import page (403)", async () => {
    const both = await signIn(browser, 'both@example.test');
    await both.goto(`${BASE_URL}/leads?q=Jules+Barker`);
    const otherId = await both.locator('tr[data-lead-id]').first().getAttribute('data-lead-id');
    assert.ok(otherId);
    assert.equal((await both.goto(`${BASE_URL}/leads/${otherId}`)).status(), 200);
    await both.context().close();

    const response = await setter.goto(`${BASE_URL}/leads/${otherId}`);
    assert.equal(response.status(), 403);
    await setter.getByRole('heading', { name: 'You do not have access to this page' }).waitFor();
    assert.equal(await setter.getByText('Jules Barker').count(), 0);
    await setter.goto(`${BASE_URL}/leads?q=Jules+Barker`);
    assert.equal(await setter.locator('tr[data-lead-id]').count(), 0);
    assert.equal((await setter.goto(`${BASE_URL}/leads/import`)).status(), 403);
    assert.equal((await setter.goto(`${BASE_URL}/leads/999999999`)).status(), 404);
  });

  await step('a closer has no setter queue (403)', async () => {
    const closer = await signIn(browser, 'closer@example.test');
    assert.equal((await closer.goto(`${BASE_URL}/setter`)).status(), 403);
    // The closer can open the lead just booked with them.
    assert.equal((await closer.goto(`${BASE_URL}/leads/${leadId}`)).status(), 200);
    await closer.context().close();
  });

  // ---------- the manager ----------
  const manager = await signIn(browser, 'manager@example.test');
  const importTag = `e2e.import.${stamp}`;

  await step('the manager previews a CSV with a bad row and a duplicate', async () => {
    await manager.goto(`${BASE_URL}/leads`);
    await manager.getByRole('link', { name: 'Import CSV' }).click();
    await manager.waitForURL(`${BASE_URL}/leads/import`);
    const csv = [
      'Full Name,E-mail,Mobile,Organisation,Source,Tier,Comments',
      `"Import, Ada",${importTag}.a@example.test,,Ada and Co,cold list,2,"Said ""call after five"""`,
      `Ben Import,${importTag}.b@example.test,+44 161 ${String(stamp).slice(-8)},,,,`,
      `Bad Row,not-an-email,,,,,`,
      `Dup Row,${intakeLead.email},,,,,`,
    ].join('\r\n');
    await manager.locator('#file').setInputFiles({ name: 'leads.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await manager.getByRole('button', { name: /^Preview/ }).click();
    const summary = manager.getByTestId('import-summary');
    await summary.waitFor();
    assert.match(await summary.innerText(), /4 rows: 3 ready to import, 1 with errors/);
    await manager.getByRole('cell', { name: 'Import, Ada' }).waitFor();
    await manager.getByText('Email is not valid.').waitFor();
  });

  await step('the manager imports; the duplicate and the bad row are skipped and counted', async () => {
    await manager.getByRole('button', { name: 'Import 3 leads' }).click();
    await manager.locator('.form-message-ok').getByText('Imported 2 leads. Skipped 1 as duplicates and 1 with errors.').waitFor();
    await manager.goto(`${BASE_URL}/leads?q=${importTag}`);
    assert.equal(await manager.locator('tr[data-lead-id]').count(), 2);
    await manager.getByRole('link', { name: 'Import, Ada' }).waitFor();
    assert.match(await manager.locator('[data-status="all"]').innerText(), /All\s*2/);
    assert.match(await manager.locator('[data-status="new"]').innerText(), /New\s*2/);
  });

  await step('the list filters by status, source and owner', async () => {
    await manager.goto(`${BASE_URL}/leads?source=cold_list&q=${importTag}`);
    assert.equal(await manager.locator('tr[data-lead-id]').count(), 1);
    await manager.goto(`${BASE_URL}/leads?status=won&q=${importTag}`);
    await manager.getByText('No leads match').waitFor();
    await manager.goto(`${BASE_URL}/leads?owner=unassigned&q=${importTag}`);
    assert.equal(await manager.locator('tr[data-lead-id]').count(), 2);
    // The manager sees the lead the setter booked, and the intake lead.
    await manager.goto(`${BASE_URL}/leads?q=${encodeURIComponent(intakeLead.email)}`);
    await manager.locator(`tr[data-lead-id="${intakeId}"]`).waitFor();
  });

  await step('a manager can override the booking window; a lead marked opted out leaves every queue', async () => {
    await manager.goto(`${BASE_URL}/leads?q=${importTag}.b`);
    await manager.getByRole('link', { name: 'Ben Import' }).click();
    await manager.waitForURL(/\/leads\/\d+$/);
    await manager.getByLabel('Appointment time').fill(localTime(zone, 6));
    await manager.getByLabel(/Override the 4-day booking limit/).waitFor();
    // Opt-out asks for confirmation.
    await manager.getByRole('button', { name: 'Mark opted out' }).click();
    await manager.getByText('Tick the box to confirm.').waitFor();
    await manager.getByLabel(/I confirm this lead asked not to be contacted/).check();
    await manager.getByRole('button', { name: 'Mark opted out' }).click();
    await manager.getByTestId('lead-facts').getByText('Opted out').waitFor();
    await manager.getByTestId('lead-facts').getByText('Do not contact').waitFor();
    assert.equal(await manager.getByRole('button', { name: 'Log attempt' }).count(), 0);
    assert.equal(await manager.getByRole('button', { name: 'Book appointment' }).count(), 0);
  });

  await step('the manager adds a referral by hand and assigns a setter', async () => {
    await manager.goto(`${BASE_URL}/leads/new`);
    await manager.getByLabel('Name', { exact: true }).fill(`Refa Rral ${stamp}`);
    await manager.getByLabel('Email').fill(`e2e.manual.${stamp}@example.test`);
    await manager.getByLabel('Source', { exact: true }).selectOption('referral');
    await manager.getByLabel('Referred by').fill('Devon Sh');
    await manager.getByRole('button', { name: 'Devon Shaw' }).click();
    await manager.getByLabel('Assign to setter').selectOption({ label: 'Sam Setter' });
    await manager.getByRole('button', { name: 'Add lead' }).click();
    await manager.waitForURL(/\/leads\/\d+$/);
    const facts = manager.getByTestId('lead-facts');
    await facts.getByText('Devon Shaw').waitFor();
    await facts.getByText('Sam Setter').waitFor();
    // The same email again is refused.
    await manager.goto(`${BASE_URL}/leads/new`);
    await manager.getByLabel('Name', { exact: true }).fill('Twice Added');
    await manager.getByLabel('Email').fill(`e2e.manual.${stamp}@example.test`);
    await manager.getByRole('button', { name: 'Add lead' }).click();
    await manager.locator('.form-message-error').getByText('already exists').waitFor();
  });

  console.log(`\nStage 1 leads smoke test passed (${stepNumber} steps).`);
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
