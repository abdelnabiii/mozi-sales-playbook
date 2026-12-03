// Stage 1 smoke test. Needs a migrated and seeded dev database and the app
// already running:  BASE_URL=http://localhost:3000 node e2e/stage1-foundation.mjs
// Later stages add their own script beside this one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'devpassword1';
const stamp = Date.now();
const invited = { email: `e2e-${stamp}@example.test`, name: `Ed Tester ${stamp}`, password: 'a-long-test-password' };

let stepNumber = 0;
async function step(name, fn) {
  stepNumber += 1;
  process.stdout.write(`${String(stepNumber).padStart(2)}. ${name} ... `);
  await fn();
  console.log('ok');
}

async function signIn(page, email, password) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const browser = await chromium.launch();
let failed = false;
try {
  const execContext = await browser.newContext();
  const exec = await execContext.newPage();
  let inviteLink = '';

  await step('a signed-out visitor is sent to the sign-in page', async () => {
    await exec.goto(`${BASE_URL}/admin/users`);
    await exec.waitForURL(`${BASE_URL}/login`);
  });

  await step('a wrong password gives one message that does not say whether the email exists', async () => {
    await signIn(exec, 'exec@example.test', 'not-the-password');
    const known = await exec.locator('.form-message-error').innerText();
    await signIn(exec, `nobody-${stamp}@example.test`, 'not-the-password');
    const unknown = await exec.locator('.form-message-error').innerText();
    assert.equal(known, unknown);
  });

  await step('top management signs in and lands on home', async () => {
    await signIn(exec, 'exec@example.test', PASSWORD);
    await exec.waitForURL(`${BASE_URL}/`);
    await exec.getByRole('heading', { level: 1, name: /Hello, / }).waitFor();
    const nav = exec.getByRole('navigation', { name: 'Main' });
    // Every module is switched on in the nav config now (Team, Leaderboard and Company came with stage 2).
    for (const label of ['Home', 'Playbook', 'Team', 'Leaderboard', 'Company', 'Admin']) await nav.getByRole('link', { name: label, exact: true }).waitFor();
  });

  await step('the session cookie is httpOnly', async () => {
    const sid = (await execContext.cookies()).find((cookie) => cookie.name === 'sid');
    assert.ok(sid, 'sid cookie is set');
    assert.equal(sid.httpOnly, true);
    assert.equal(sid.sameSite, 'Lax');
  });

  await step('top management creates an invite and gets a link to copy', async () => {
    await exec.goto(`${BASE_URL}/admin/users`);
    await exec.getByLabel('Email').fill(invited.email);
    await exec.getByLabel('Name', { exact: true }).fill(invited.name);
    await exec.getByLabel('Setter', { exact: true }).check();
    await exec.getByLabel('Reports to').selectOption({ label: 'Morgan Manager' });
    await exec.getByRole('button', { name: 'Create invite' }).click();
    const link = exec.locator('#invite-link');
    await link.waitFor();
    inviteLink = await link.inputValue();
    assert.match(inviteLink, new RegExp(`^${BASE_URL}/invite/[A-Za-z0-9_-]{20,}$`));
    await exec.getByRole('cell', { name: invited.email }).first().waitFor();
  });

  await step('settings show the source figures and the intake address', async () => {
    await exec.goto(`${BASE_URL}/admin/settings`);
    assert.equal(await exec.getByLabel('Call attempts per day').inputValue(), '3,2,1,1');
    // The cadence and numbers form; the closer rules added later have their own form and their own labels.
    const rules = exec.locator('form').filter({ has: exec.getByRole('button', { name: 'Save rules' }) });
    const labels = await rules.locator('.source-figure').allInnerTexts();
    assert.equal(labels.length, 7);
    assert.ok(labels.every((text) => text === "source team's figure"));
    assert.match(await exec.locator('#intake-url').inputValue(), /\/api\/intake\?token=[0-9a-f]{32,}$/);
  });

  // A fresh browser context: the invited person has no session.
  const repContext = await browser.newContext();
  const rep = await repContext.newPage();

  await step('the invite page rejects a short password', async () => {
    await rep.goto(inviteLink);
    await rep.getByRole('heading', { name: 'Set up your account' }).waitFor();
    assert.equal(await rep.getByLabel('Your name').inputValue(), invited.name);
    // Remove the browser's own length check so the server's answer is what is tested.
    await rep.getByLabel('Choose a password').evaluate((el) => el.removeAttribute('minlength'));
    await rep.getByLabel('Choose a password').fill('short');
    await rep.getByLabel('Repeat the password').fill('short');
    await rep.getByRole('button', { name: 'Create my account' }).click();
    await rep.getByText('Use at least 10 characters.').waitFor();
  });

  await step('the invited person sets a password and lands on home, signed in', async () => {
    await rep.getByLabel('Choose a password').fill(invited.password);
    await rep.getByLabel('Repeat the password').fill(invited.password);
    await rep.getByRole('button', { name: 'Create my account' }).click();
    await rep.waitForURL(`${BASE_URL}/`);
    await rep.getByRole('heading', { level: 1, name: `Hello, ${invited.name}` }).waitFor();
    const nav = rep.getByRole('navigation', { name: 'Main' });
    assert.equal(await nav.getByRole('link', { name: 'Admin', exact: true }).count(), 0);
  });

  await step('the invite link cannot be used twice', async () => {
    const other = await browser.newContext();
    const page = await other.newPage();
    await page.goto(inviteLink);
    await page.getByRole('heading', { name: 'This invite link is not valid' }).waitFor();
    await other.close();
  });

  await step('the setter opens the playbook and sees only their chapters', async () => {
    await rep.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Playbook', exact: true }).click();
    await rep.waitForURL(`${BASE_URL}/playbook`);
    const rows = await rep.locator('tbody tr td:first-child').allInnerTexts();
    assert.deepEqual(rows.map((text) => text.trim()), ['00', '03', '12']);
    await rep.getByRole('link', { name: 'Leads: contact, qualify, book' }).click();
    await rep.waitForURL(`${BASE_URL}/playbook/03`);
    await rep.getByRole('heading', { level: 2, name: 'Contact cadence' }).waitFor();
    await rep.getByRole('navigation', { name: 'Sections in this chapter' }).getByRole('link', { name: 'The booking script' }).waitFor();
    // Unset team placeholders stay visible and marked.
    assert.ok((await rep.locator('.prose .ph-unset').count()) > 0);
    assert.ok((await rep.locator('.prose table').count()) > 0);
    assert.ok((await rep.locator('.prose pre').count()) > 0);
  });

  await step('the setter cannot open chapter 08 (403)', async () => {
    for (const path of ['/playbook/08', '/playbook/08-pay-and-career-ladder', '/playbook/07']) {
      const response = await rep.goto(`${BASE_URL}${path}`);
      assert.equal(response.status(), 403, path);
      await rep.getByRole('heading', { name: 'You do not have access to this page' }).waitFor();
      assert.equal(await rep.getByText('On-target earnings').count(), 0);
    }
  });

  await step('the setter cannot open /admin/users or /admin/settings (403)', async () => {
    for (const path of ['/admin/users', '/admin/settings', '/admin']) {
      const response = await rep.goto(`${BASE_URL}${path}`);
      assert.equal(response.status(), 403, path);
      await rep.getByRole('heading', { name: 'You do not have access to this page' }).waitFor();
    }
  });

  await step('top management can open chapter 08', async () => {
    const response = await exec.goto(`${BASE_URL}/playbook/08`);
    assert.equal(response.status(), 200);
    await exec.getByRole('heading', { level: 1, name: /^08\. / }).waitFor();
  });

  await step('top management cannot deactivate themselves or drop their own role', async () => {
    await exec.goto(`${BASE_URL}/admin/users`);
    const ownRow = exec.locator('tr[data-email="exec@example.test"]');
    assert.equal(await ownRow.getByRole('button', { name: 'Deactivate' }).count(), 0);
    await ownRow.getByRole('link', { name: 'Edit' }).click();
    await exec.getByRole('button', { name: 'Save changes' }).waitFor();
    assert.equal(await exec.getByLabel('Top management').isDisabled(), true);
    assert.equal(await exec.getByLabel('Active (can sign in)').isDisabled(), true);
  });

  await step('deactivating the new person signs them out', async () => {
    await exec.goto(`${BASE_URL}/admin/users`);
    const row = exec.locator(`tr[data-email="${invited.email}"]`);
    await row.getByRole('button', { name: 'Deactivate' }).click();
    await row.getByText('Deactivated').waitFor();
    await rep.goto(`${BASE_URL}/playbook`);
    await rep.waitForURL(`${BASE_URL}/login`);
    await signIn(rep, invited.email, invited.password);
    await rep.locator('.form-message-error').waitFor();
  });

  await step('top management signs out', async () => {
    await exec.getByRole('button', { name: 'Sign out' }).click();
    await exec.waitForURL(`${BASE_URL}/login`);
    await exec.goto(`${BASE_URL}/`);
    await exec.waitForURL(`${BASE_URL}/login`);
  });

  console.log(`\nStage 1 smoke test passed (${stepNumber} steps).`);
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
