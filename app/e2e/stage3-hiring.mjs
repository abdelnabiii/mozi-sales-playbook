// Stage 3 smoke test: the hiring pipeline and the public application form, bootcamp and training
// tracking, coaching plans and promotion reviews, and the top-management calculators.
// Needs a migrated and freshly seeded dev database and the app already running:
//   npm run db:migrate && npm run db:seed
//   npm run build && npm run start
//   BASE_URL=http://localhost:3000 node e2e/stage3-hiring.mjs
// It switches the public form on, creates an applicant, a user, a cohort, plans and a ladder
// threshold, so run `npm run db:seed` again before any other smoke script.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'devpassword1';
const stamp = Date.now();
const applicant = { name: `Nia Newstart ${stamp}`, email: `e2e.hire.${stamp}@example.test`, password: 'a-long-test-password' };
const appDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// ---------- what must never reach a manager or a rep: the text of chapter 08 ----------
// Every sentence-length line and table cell of the chapter, except the title, "how reached" and
// perk cells of its ladder table: those are what the ladder page shows everyone, by design.
function chapter08Texts() {
  const lines = readFileSync(path.join(appDir, 'content', '08-pay-and-career-ladder.md'), 'utf8').split('\n');
  const plain = (text) => text.replace(/[`*]/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  const out = new Set();
  let heading = '';
  for (const line of lines) {
    if (/^#{1,3}\s/.test(line)) {
      heading = line.replace(/^#+\s+/, '').trim();
      continue;
    }
    if (/^\s*(```|<!--)/.test(line) || line.trim() === '') continue;
    const cells = line.trim().startsWith('|') ? line.trim().replace(/^\||\|$/g, '').split('|') : [line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '')];
    cells.forEach((cell, index) => {
      if (heading === 'The ladder' && index >= 1 && index <= 3) return;
      const text = plain(cell);
      if (text.length >= 45) out.add(text.slice(0, 45));
    });
  }
  // A phrase the chapter shares with another chapter (a common opening such as "Constructed, not from
  // the source") proves nothing, so only wording unique to chapter 08 is kept.
  const others = readdirSync(path.join(appDir, 'content'))
    .filter((file) => /^\d{2}-.+\.md$/.test(file) && !file.startsWith('08-'))
    .map((file) => plain(readFileSync(path.join(appDir, 'content', file), 'utf8').replace(/\|/g, ' ')))
    .join(' ');
  return [...out].filter((text) => !others.includes(text));
}
const FORBIDDEN = [...chapter08Texts(), 'Rate per sale', 'Fixed pay per year', 'Blended average per sale', 'Starting pay plan', 'Moves to the closer pay plan', 'Pay change', '83.33'];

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

async function expectStatus(page, target, status) {
  const response = await page.goto(`${BASE_URL}${target}`);
  assert.equal(response.status(), status, `${target} should give ${status}`);
  if (status === 403) await page.getByRole('heading', { name: 'You do not have access to this page' }).waitFor();
}

/** Open a page and check that no chapter 08 text is on it. */
async function expectNoPayText(page, target, who) {
  const response = await page.goto(`${BASE_URL}${target}`);
  assert.equal(response.status(), 200, `${who}: ${target} should open`);
  // Collapsed playbook panels are in the page too, so read the markup's text, not only what is visible.
  const text = (await page.locator('body').evaluate((node) => node.textContent ?? '')).replace(/\s+/g, ' ');
  for (const phrase of FORBIDDEN) assert.ok(!text.includes(phrase), `${who}: ${target} shows chapter 08 text: "${phrase}"`);
}

async function fillApplication(page, email) {
  await page.getByLabel('Your name').fill(applicant.name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill('+44 20 7946 0999');
  await page.getByLabel('Role you are applying for').selectOption('setter');
  await page.getByLabel('Years of selling experience').fill('2');
  await page.locator('#match_buyer').fill('Owners of small trade businesses, by phone.');
  await page.locator('#match_process').fill('Around eight closes a week from paid advertising leads.');
  await page.locator('#match_product').fill('A booking service on a monthly plan.');
  await page.locator('#video_url').fill('https://video.example.test/e2e-application');
  await page.locator('#cv_url').fill('https://files.example.test/e2e-cv');
  await page.getByLabel('How did you hear about this role?').selectOption({ index: 1 });
  // The form carries a signed, time-stamped token: a submission within three seconds of the page
  // being rendered is refused as a bot. A person takes longer; the script waits.
  await page.waitForTimeout(3200);
}

const moveTo = async (page, label, stage) => {
  await page.getByRole('button', { name: `Move to ${label}` }).click();
  await page.getByTestId('applicant-stage').filter({ hasText: stage }).waitFor();
};

const browser = await chromium.launch();
let failed = false;
try {
  const exec = await signIn(browser, 'exec@example.test');
  const manager = await signIn(browser, 'manager@example.test');
  const seedSetter = await signIn(browser, 'setter@example.test');
  let applicantUrl = '';
  let inviteLink = '';
  let cohortUrl = '';
  let memberUrl = '';
  let newUserId = '';
  let coachingUrl = '';
  let hire;

  await step('the public form is off by default: /apply takes no application', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    // The server keeps settings in memory for ten seconds, so a seed run just before this script may not be seen at once.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await page.goto(`${BASE_URL}/apply`);
      assert.equal(response.status(), 200);
      if ((await page.getByRole('heading', { name: 'Applications are not open' }).count()) > 0) break;
      await page.waitForTimeout(2000);
    }
    await page.getByRole('heading', { name: 'Applications are not open' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Send application' }).count(), 0);
    await context.close();
  });

  await step('top management switches the public form on; the page text fields start empty beside the playbook outline', async () => {
    const nav = exec.getByRole('navigation', { name: 'Main' });
    for (const label of ['Hiring', 'Training', 'Ladder', 'Company']) await nav.getByRole('link', { name: label, exact: true }).waitFor();
    await nav.getByRole('link', { name: 'Hiring', exact: true }).click();
    await exec.waitForURL(`${BASE_URL}/hiring`);
    await exec.getByRole('navigation', { name: 'Hiring' }).getByRole('link', { name: 'Application page and settings' }).click();
    await exec.waitForURL(`${BASE_URL}/hiring/settings`);
    for (const label of ['Sales team vision', 'Who this is for', 'What we expect from you', 'Pay summary', 'Location']) assert.equal(await exec.getByLabel(label, { exact: true }).inputValue(), '', `${label} starts empty`);
    assert.equal(await exec.getByLabel(/Skills-call pass mark/).inputValue(), '');
    await exec.getByText('Playbook outline:').first().waitFor();
    const toggle = exec.getByLabel('Public application form is on');
    assert.equal(await toggle.isChecked(), false);
    await toggle.check();
    await exec.getByRole('button', { name: 'Save hiring settings' }).click();
    await exec.getByText('Hiring settings saved.').waitFor();
  });

  await step('an applicant applies at /apply in a fresh context, with nothing but the form on the page', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/apply`);
    // The page text is empty, so only the form shows: no section, no navigation, no playbook text.
    assert.equal(await page.locator('[data-page-section]').count(), 0);
    assert.equal(await page.getByRole('navigation').count(), 0);
    assert.equal(await page.locator('.script-panel').count(), 0);
    assert.equal(await page.locator('#video_url').getAttribute('required'), '');
    await fillApplication(page, applicant.email);
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByTestId('apply-thanks').waitFor();
    await context.close();
  });

  await step('a second application from the same email is refused quickly, and a missing video is refused by the server', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/apply`);
    await fillApplication(page, applicant.email.toUpperCase());
    const started = Date.now();
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText(/We could not take this application/).waitFor();
    assert.ok(Date.now() - started < 5000, 'the refusal comes back quickly');
    assert.equal(await page.getByTestId('apply-thanks').count(), 0);
    // The server validates too: post the form without the video link, past the browser's own check.
    await page.goto(`${BASE_URL}/apply`);
    await fillApplication(page, `e2e.other.${stamp}@example.test`);
    await page.locator('#video_url').evaluate((node) => { node.removeAttribute('required'); node.value = ''; });
    await page.getByRole('button', { name: 'Send application' }).click();
    await page.getByText(/The 60-second video link is required/).waitFor();
    await context.close();
  });

  await step('the manager sees the application in the pipeline at stage applied', async () => {
    await manager.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Hiring', exact: true }).click();
    await manager.waitForURL(`${BASE_URL}/hiring`);
    // No settings tab for a manager, and seed applicants sit at every stage.
    assert.equal(await manager.getByRole('navigation', { name: 'Hiring' }).getByRole('link', { name: 'Application page and settings' }).count(), 0);
    for (const stage of ['applied', 'group_call', 'skills_call', 'culture_call', 'offer', 'hired', 'rejected', 'withdrawn']) {
      assert.ok(Number(await manager.locator(`[data-stage-count="${stage}"] .tile-value`).innerText()) >= 1, `an applicant at ${stage}`);
    }
    assert.equal(await manager.locator(`[data-stage="applied"] tr`).filter({ hasText: applicant.name }).count(), 1);
    assert.equal(await manager.locator('tr').filter({ hasText: `e2e.other.${stamp}@example.test` }).count(), 0);
    // Filters by role and source.
    await manager.getByLabel('Role').selectOption('closer');
    await manager.getByRole('button', { name: 'Filter' }).click();
    await manager.waitForURL(/role=closer/);
    assert.equal(await manager.locator('tr').filter({ hasText: applicant.name }).count(), 0);
    await manager.goto(`${BASE_URL}/hiring`);
    await manager.getByRole('link', { name: applicant.name }).click();
    await manager.waitForURL(/\/hiring\/\d+$/);
    applicantUrl = manager.url();
    await manager.getByTestId('applicant-stage').filter({ hasText: 'Applied' }).waitFor();
    await manager.getByRole('cell', { name: /Around eight closes a week/ }).waitFor();
    // The weighting note comes from the playbook panel.
    await manager.locator('.script-panel').filter({ hasText: 'Three matches: how to weigh them' }).getByText(/If forced to choose one match, choose this one/).waitFor();
  });

  await step('group call: the agenda and the facilitator script are shown at that stage', async () => {
    await moveTo(manager, 'group call', 'Group call');
    const agenda = manager.locator('.script-panel').filter({ hasText: 'Group call: agenda' });
    await agenda.getByText('Expectation-setting').first().waitFor();
    const script = manager.locator('.script-panel').filter({ hasText: 'Group call: facilitator script' });
    await script.getByText(/ROUND-ROBIN/).waitFor();
    // The manager's name is filled into the script.
    await script.getByText('Morgan Manager').first().waitFor();
  });

  await step('skills call: the scorecard shows the total and the fail criteria, with no verdict while no pass mark is set', async () => {
    await moveTo(manager, 'skills call', 'Skills call');
    // The stage's own record is needed before moving on.
    await manager.getByRole('button', { name: 'Move to culture call' }).click();
    await manager.getByText('Save the skills-call scorecard first.').waitFor();
    const section = manager.locator('[data-section="skills"]');
    assert.equal(await section.locator('tr[data-criterion]').count(), 7);
    for (const name of ['Slow to learn', 'Ego flares when corrected', 'Late or unprepared']) await section.getByLabel(name).waitFor();
    for (const select of await section.locator('tr[data-criterion] select').all()) await select.selectOption('4');
    await section.getByRole('button', { name: 'Save scorecard' }).click();
    await manager.getByText('Scorecard saved. Total 28 of 35.').waitFor();
    const total = await manager.getByTestId('skills-total').innerText();
    assert.match(total, /Total 28 of 35/);
    assert.match(total, /No pass mark is set, so no verdict is given/);
    assert.doesNotMatch(total, /At or above the pass mark|Below the pass mark/);
  });

  await step('culture call: the six questions, the candid feedback and the reaction are recorded', async () => {
    await moveTo(manager, 'culture call', 'Culture call');
    const section = manager.locator('[data-section="culture"]');
    assert.equal(await section.locator('textarea[id^="answer_"]').count(), 6);
    await section.getByLabel(/Why this company\?/).fill('Had watched three of our customer calls before applying.');
    await section.getByLabel(/largest challenge/).fill('Talks too fast when nervous; has a plan to drill pace.');
    await section.getByLabel('The candid feedback given').fill('Pace rose after each correction in the role-play.');
    await section.getByLabel('How the candidate reacted').fill('Thanked us and asked for a drill to slow down.');
    await section.getByLabel('Recommendation').selectOption('advance');
    await section.getByRole('button', { name: 'Save culture-call form' }).click();
    await manager.getByText('Culture-call form saved.').waitFor();
  });

  await step('offer: the checklist from the playbook is ticked, and the manager marks the applicant ready to hire but cannot hire', async () => {
    await moveTo(manager, 'offer', 'Offer');
    const section = manager.locator('[data-section="offer"]');
    assert.equal(await section.locator('.checklist li').count(), 9);
    for (const item of ['Offer terms', 'Company video', 'Start date', 'Next step']) await section.locator('.checklist').getByLabel(item, { exact: true }).check();
    await section.getByLabel('Start date', { exact: true }).last().fill('2027-01-11');
    await section.getByLabel('Offer status').selectOption('accepted');
    await section.getByRole('button', { name: 'Save offer checklist' }).click();
    await manager.getByText('Offer checklist saved.').waitFor();
    assert.equal(await manager.getByRole('button', { name: 'Hire and create the invite' }).count(), 0);
    await manager.getByText('Top management completes the hire and creates the invite.').waitFor();
    await manager.getByRole('button', { name: 'Mark ready to hire' }).click();
    await manager.getByTestId('ready-to-hire').waitFor();
  });

  await step('top management hires: an invite is created with the chosen role and manager', async () => {
    await exec.goto(applicantUrl);
    await exec.getByTestId('ready-to-hire').waitFor();
    await exec.getByLabel('Role', { exact: true }).selectOption('setter');
    await exec.getByLabel('Reports to').selectOption({ label: 'Morgan Manager' });
    await exec.getByRole('button', { name: 'Hire and create the invite' }).click();
    await exec.getByText(/^Hired\. An invite was created for/).waitFor();
    inviteLink = await exec.locator('#hire-link').inputValue();
    assert.match(inviteLink, /\/invite\/[\w-]{20,}$/);
    await exec.getByTestId('applicant-stage').filter({ hasText: 'Hired' }).waitFor();
    await exec.getByText('Invite not yet accepted').first().waitFor();
    // The invite is an ordinary one: Admin, Users lists it.
    await exec.goto(`${BASE_URL}/admin/users`);
    await exec.getByText(applicant.email).first().waitFor();
  });

  await step('the new hire opens the invite link and creates the account; the applicant is linked to it', async () => {
    const context = await browser.newContext();
    hire = await context.newPage();
    await hire.goto(inviteLink);
    await hire.getByRole('heading', { name: 'Set up your account' }).waitFor();
    assert.equal(await hire.getByLabel('Your name').inputValue(), applicant.name);
    await hire.getByLabel('Choose a password').fill(applicant.password);
    await hire.getByLabel('Repeat the password').fill(applicant.password);
    await hire.getByRole('button', { name: 'Create my account' }).click();
    await hire.waitForURL(`${BASE_URL}/`);
    await hire.getByRole('heading', { name: `Hello, ${applicant.name}` }).waitFor();
    // Not in a cohort yet: no Bootcamp link. The ladder is there for everyone.
    const nav = hire.getByRole('navigation', { name: 'Main' });
    assert.equal(await nav.getByRole('link', { name: 'Bootcamp', exact: true }).count(), 0);
    await nav.getByRole('link', { name: 'Ladder', exact: true }).waitFor();
    for (const label of ['Hiring', 'Training', 'Company']) assert.equal(await nav.getByRole('link', { name: label, exact: true }).count(), 0);
    await manager.goto(applicantUrl);
    await manager.getByText('Invite accepted: account created', { exact: true }).waitFor();
    await manager.getByTestId('applicant-events').getByText('Account created', { exact: true }).waitFor();
  });

  await step('the funnel page counts the stages by month and shows the playbook benchmark as text', async () => {
    await manager.goto(`${BASE_URL}/hiring/funnel`);
    assert.ok(Number(await manager.locator('[data-funnel-now="hired"] .tile-value').innerText()) >= 2);
    const lastCell = (stage) => manager.locator(`tr[data-funnel-stage="${stage}"] td.num`).last().innerText();
    assert.ok(Number(await lastCell('applied')) >= 1, 'this month has applicants');
    assert.ok(Number(await lastCell('hired')) >= 1, 'this month has a hire');
    assert.equal(await manager.locator('tr[data-funnel-conversion]').count(), 5);
    assert.match(await manager.getByTestId('group-call-benchmark').innerText(), /One or two people should leave the call/);
  });

  await step('the manager creates a cohort, adds the new starter, records a day and a passed graduation test', async () => {
    await manager.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Training', exact: true }).click();
    await manager.waitForURL(`${BASE_URL}/training`);
    await manager.locator('tr[data-cohort-id]').filter({ hasText: 'Seed cohort' }).waitFor();
    assert.match(await manager.getByTestId('readings-minimum').innerText(), /25/);
    // Started a week ago, so today is day 8: the survey day.
    const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await manager.getByLabel('Cohort name').fill(`E2E cohort ${stamp}`);
    await manager.getByLabel('Start date (day 1)').fill(start);
    await manager.getByRole('button', { name: 'Create cohort' }).click();
    await manager.waitForURL(/\/training\/\d+$/);
    cohortUrl = manager.url();
    // The agenda: days 0 to 7 from the source, days 8 to 14 marked as constructed.
    assert.equal(await manager.locator('tr[data-agenda-row]').count(), 15);
    assert.equal(await manager.locator('tr[data-agenda-row][data-constructed="yes"]').count(), 7);
    assert.equal(await manager.locator('tr[data-agenda-row="7"]').getAttribute('data-constructed'), 'no');
    await manager.locator('tr[data-agenda-row="8"]').getByText('Constructed').waitFor();
    await manager.getByLabel('Add a member').selectOption({ label: applicant.name });
    await manager.getByRole('button', { name: 'Add to cohort' }).click();
    await manager.getByText(`${applicant.name} added to the cohort.`).waitFor();
    const row = manager.locator('tr[data-member-row]').filter({ hasText: applicant.name });
    await row.waitFor();
    await row.getByLabel(`${applicant.name} attended`).check();
    await row.getByLabel(`${applicant.name} script readings`).fill('26');
    for (const meeting of ['start of day', 'middle of day', 'end of day']) await row.getByLabel(`${applicant.name} one-to-one ${meeting}`).check();
    await row.getByLabel(`${applicant.name} exit check`).selectOption('pass');
    await manager.getByRole('button', { name: /^Save day \d+$/ }).click();
    await manager.getByText(/^Day \d+ saved for 1 member\.$/).waitFor();
    await manager.reload();
    await manager.locator('tr[data-member-row]').filter({ hasText: applicant.name }).getByText('at or above the minimum').waitFor();

    await manager.locator('tr[data-member-id]').getByRole('link', { name: 'Test and record' }).click();
    await manager.waitForURL(/\/training\/\d+\/members\/\d+$/);
    memberUrl = manager.url();
    const test = manager.locator('[data-section="graduation-test"]');
    assert.equal(await test.locator('tr[data-line]').count(), 8);
    for (const title of ['Script adherence', 'Tone', 'Recap', 'Five most common objections']) await test.getByText(new RegExp(`\\d\\. ${title}`)).waitFor();
    // One line failed: the attempt is a fail and needs the one item to practise.
    for (const radio of await test.locator('input[type="radio"][value="pass"]').all()) await radio.check();
    await test.getByLabel('Tone: fail').check();
    await test.getByRole('button', { name: 'Save attempt' }).click();
    await manager.getByText('After a fail, name the one item to practise before the retest.').waitFor();
    await test.getByLabel(/one item to practise/).fill('Bring the voice down on the price line.');
    await test.getByRole('button', { name: 'Save attempt' }).click();
    await manager.getByText('Attempt 1 saved: FAIL.').waitFor();
    await manager.reload();
    for (const radio of await test.locator('input[type="radio"][value="pass"]').all()) await radio.check();
    await test.getByRole('button', { name: 'Save attempt' }).click();
    await manager.getByText('Attempt 2 saved: PASS.').waitFor();
    await test.locator('tr[data-attempt="2"]').getByText('PASS').waitFor();
    await manager.goto(cohortUrl);
    await manager.locator('tr[data-member-id]').filter({ hasText: applicant.name }).getByText('Passed').waitFor();
    await manager.locator('tr[data-member-id]').filter({ hasText: applicant.name }).getByText('attempt 2').waitFor();
  });

  await step('the new starter opens their own bootcamp page, adds a reading and answers the survey', async () => {
    await hire.goto(`${BASE_URL}/`);
    await hire.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Bootcamp', exact: true }).click();
    await hire.waitForURL(`${BASE_URL}/bootcamp`);
    await hire.getByText(/Today is day 8\./).waitFor();
    await hire.locator('[data-agenda-day="8"]').getByText(/Survey, then live calls/).waitFor();
    assert.equal(await hire.getByTestId('readings-count').innerText(), '26');
    await hire.getByRole('button', { name: 'Add one reading' }).click();
    await hire.getByTestId('readings-count').filter({ hasText: '27' }).waitFor();
    await hire.locator('[data-section="checks"]').getByText('PASS').first().waitFor();
    // The chapters for a setter only; nothing from the manager's or top management's chapters is linked.
    await hire.getByRole('link', { name: /^03\. / }).waitFor();
    for (const chapter of ['07', '08', '09']) assert.equal(await hire.getByRole('link', { name: new RegExp(`^${chapter}\\. `) }).count(), 0);
    const survey = hire.locator('[data-section="survey"]');
    assert.equal(await survey.locator('textarea').count(), 5);
    await survey.locator('#answer_1').fill(`More live call listening in week one (${stamp}).`);
    await survey.locator('#answer_4').fill('The three one-to-ones each day.');
    await survey.getByRole('button', { name: 'Send my answers' }).click();
    // The form gives way to the confirmation, and the survey cannot be answered twice.
    await hire.getByTestId('survey-done').waitFor();
    await hire.reload();
    await hire.getByTestId('survey-done').waitFor();
    assert.equal(await survey.locator('textarea').count(), 0);
    // Someone not in a running cohort has no bootcamp page content and no link.
    await exec.goto(`${BASE_URL}/bootcamp`);
    await exec.getByText('You are not in a bootcamp cohort at the moment').waitFor();
  });

  await step('a private survey link works without a session, once, and shows nothing but the questions', async () => {
    // The seed cohort's member answers through a link the manager creates.
    await manager.goto(`${BASE_URL}/training`);
    await manager.getByRole('link', { name: 'Seed cohort' }).click();
    await manager.waitForURL(/\/training\/\d+$/);
    await manager.locator('tr[data-member-id]').filter({ hasText: 'Sam Setter' }).getByRole('link', { name: 'Test and record' }).click();
    await manager.getByRole('button', { name: 'Create a private survey link' }).click();
    await manager.getByText(/^Survey link created for Sam Setter/).waitFor();
    const link = await manager.locator('#survey-link-link').inputValue();
    assert.match(link, /\/training\/survey\/[\w-]{20,}$/);
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(link);
    await page.getByRole('heading', { name: 'Week-one survey' }).waitFor();
    const body = await page.locator('body').innerText();
    assert.ok(!body.includes('Sam Setter') && !body.includes('Seed cohort'), 'the public survey page names nobody');
    assert.equal(await page.getByRole('navigation').count(), 0);
    await page.locator('#answer_3').fill('Nothing to cut.');
    await page.getByRole('button', { name: 'Send my answers' }).click();
    await page.getByTestId('survey-thanks').waitFor();
    await page.goto(link);
    await page.getByRole('heading', { name: 'This survey link is not valid' }).waitFor();
    await page.goto(`${BASE_URL}/training/survey/${'x'.repeat(43)}`);
    await page.getByRole('heading', { name: 'This survey link is not valid' }).waitFor();
    await context.close();
  });

  await step('the manager reads the response and sorts it into the three groups by hand', async () => {
    await manager.goto(`${cohortUrl}/survey`);
    await manager.locator('[data-section="survey-responses"]').getByText(`More live call listening in week one (${stamp}).`).waitFor();
    const buckets = manager.locator('[data-section="survey-buckets"]');
    for (const group of ['Pattern', 'Single case', 'Praise']) await buckets.getByRole('cell', { name: group, exact: true }).waitFor();
    await buckets.getByLabel('Point 1', { exact: true }).fill('More live call listening');
    await buckets.getByLabel('Group for point 1', { exact: true }).selectOption('single');
    await buckets.getByLabel('Action for point 1', { exact: true }).fill('Raise it in the one-to-one.');
    await buckets.getByLabel('Point 2', { exact: true }).fill('Three one-to-ones a day');
    await buckets.getByLabel('Group for point 2', { exact: true }).selectOption('praise');
    await buckets.getByRole('button', { name: 'Save the sorting' }).click();
    await manager.getByText('Saved 2 points.').waitFor();
    await manager.reload();
    assert.equal(await buckets.getByLabel('Group for point 2', { exact: true }).inputValue(), 'praise');
    // The answers are private: the member cannot open the page, nor can another rep.
    await expectStatus(hire, new URL(`${cohortUrl}/survey`).pathname, 403);
    await expectStatus(seedSetter, new URL(`${cohortUrl}/survey`).pathname, 403);
  });

  await step('the manager creates a two-week coaching plan from the rep page; the rep reads it, read-only', async () => {
    await manager.goto(memberUrl);
    await manager.getByRole('link', { name: 'Rep page' }).click();
    await manager.waitForURL(/\/team\/\d+$/);
    newUserId = manager.url().split('/').pop();
    await manager.getByRole('link', { name: 'Start a two-week coaching plan' }).click();
    await manager.waitForURL(new RegExp(`/team/coaching/new\\?rep=${newUserId}$`));
    assert.equal(await manager.getByLabel('Rep', { exact: true }).inputValue(), newUserId);
    // The form follows the playbook's template: five target rows, each with week 1 and week 2 target and actual.
    assert.equal(await manager.locator('tr[data-target-row]').count(), 5);
    for (const label of ['Connects', 'Conversations', 'Sets', 'Show rate', 'Closes from sets']) await manager.getByRole('rowheader', { name: label, exact: true }).waitFor();
    // One behaviour is required.
    await manager.getByLabel('The one behaviour to change').fill(`Restates the buyer's answer after the second question (${stamp})`);
    await manager.getByLabel('Connects: week 1 target').fill('120');
    await manager.getByLabel('Connects: week 2 target').fill('150');
    await manager.getByLabel('Rep: script readings per day').fill('25');
    await manager.getByRole('button', { name: 'Create coaching plan' }).click();
    await manager.waitForURL(/\/team\/coaching\/\d+$/);
    coachingUrl = manager.url();
    await manager.getByLabel('Connects: week 1 actual').fill('131');
    await manager.getByLabel('On track?').selectOption('yes');
    await manager.getByRole('button', { name: 'Save coaching plan' }).click();
    await manager.getByText('Coaching plan saved.').waitFor();
    await manager.goto(`${BASE_URL}/team/coaching`);
    await manager.locator('tr[data-plan-id]').filter({ hasText: applicant.name }).getByText('Running').waitFor();
    // The rep sees their own plan and cannot change it; another rep cannot open it.
    await hire.goto(`${BASE_URL}/team/coaching`);
    assert.equal(await hire.locator('tr[data-plan-id]').count(), 1);
    await hire.getByRole('link', { name: 'Open' }).click();
    await hire.waitForURL(coachingUrl);
    assert.equal(await hire.getByLabel('Connects: week 1 actual').inputValue(), '131');
    assert.equal(await hire.getByLabel('Connects: week 1 actual').isDisabled(), true);
    assert.equal(await hire.getByRole('button', { name: 'Save coaching plan' }).count(), 0);
    await expectStatus(seedSetter, new URL(coachingUrl).pathname, 403);
    await expectStatus(hire, '/team/coaching/new', 403);
  });

  await step('the manager fills a promotion review: thresholds empty by default, eligible only when every box is ticked', async () => {
    await manager.goto(`${BASE_URL}/team/promotions`);
    await manager.getByTestId('not-a-guarantee').getByText(/It does not create a seat/).waitFor();
    await manager.locator('tr[data-review-id]').filter({ hasText: 'Sam Setter' }).waitFor();
    await manager.getByLabel('Rep', { exact: true }).selectOption({ label: 'Sam Setter' });
    const quarter = await manager.getByLabel('Quarter reviewed').inputValue();
    await manager.getByRole('button', { name: 'Open the checklist' }).click();
    await manager.waitForURL(new RegExp(`/team/promotions/\\d+\\?quarter=${quarter}$`));
    assert.equal(await manager.locator('tr[data-criterion]').count(), 6);
    assert.equal(await manager.locator('[data-threshold="unset"]').count(), 4);
    assert.equal(await manager.locator('[data-threshold="set"]').count(), 0);
    await manager.getByTestId('not-a-guarantee').waitFor();
    // Tick the two yes/no criteria only: not every box, so not eligible.
    for (const row of await manager.locator('tr[data-criterion]').all()) {
      const selects = await row.locator('select').all();
      for (const select of selects) await select.selectOption('yes');
      if (selects.length === 3) await row.locator('input[type="checkbox"]').check();
    }
    await manager.getByRole('button', { name: 'Save checklist' }).click();
    await manager.getByText(/^Saved\. Result: NOT YET\./).waitFor();
    // Tick everything: a numeric box needs its three months, and each value needs a name and an example.
    for (const row of await manager.locator('tr[data-criterion]').all()) {
      for (const input of await row.locator('input.small-input').all()) if ((await input.inputValue()) === '') await input.fill('7');
      await row.locator('input[type="checkbox"]').check();
    }
    for (const i of [0, 1, 2]) {
      const row = manager.locator(`tr[data-value-row="${i}"]`);
      await row.getByLabel(`Value ${i + 1}`, { exact: true }).fill(`Value ${i + 1}`);
      await row.getByLabel(`Value ${i + 1}: shown`).check();
    }
    await manager.getByRole('button', { name: 'Save checklist' }).click();
    await manager.getByText(/Value 1: name the value and give one observed example/).waitFor();
    for (const i of [0, 1, 2]) await manager.getByLabel(`Value ${i + 1}: observed example`).fill('Stayed late to drill a colleague on the booking script.');
    await manager.getByRole('button', { name: 'Save checklist' }).click();
    await manager.getByText(/^Saved\. Result: ELIGIBLE\./).waitFor();
    await manager.reload();
    await manager.getByTestId('promotion-result').getByText('Eligible').waitFor();
    await manager.goto(`${BASE_URL}/team/promotions`);
    await manager.locator('tr[data-review-id]').filter({ hasText: 'Sam Setter' }).filter({ hasText: 'Eligible' }).waitFor();
  });

  await step("top management runs the pay calculator with the source's illustration: 83.33 a sale, tier total 4,250 and a blend of 85", async () => {
    await exec.goto(`${BASE_URL}/company`);
    await exec.getByRole('navigation', { name: 'Company' }).getByRole('link', { name: 'Pay', exact: true }).click();
    await exec.waitForURL(`${BASE_URL}/company/pay`);
    // Nothing is a default: every input starts empty and no rate is shown.
    assert.equal(await exec.locator('#closer-onTargetEarnings').inputValue(), '');
    assert.equal(await exec.locator('[data-result="B17"]').innerText(), '–');
    await exec.getByRole('button', { name: "Load the source's illustration (closer)" }).click();
    assert.equal(await exec.locator('#closer-onTargetEarnings').inputValue(), '100000');
    assert.equal(await exec.locator('#closer-showRate').inputValue(), '6/9');
    assert.equal(await exec.locator('[data-calculator="closer"] [data-result="B16"]').innerText(), '12');
    assert.equal(await exec.locator('[data-calculator="closer"] [data-result="B17"]').innerText(), '83.33');
    assert.equal(await exec.locator('[data-calculator="closer"] [data-result="B19"]').innerText(), '50,000');
    assert.equal(await exec.locator('[data-calculator="closer"] [data-result="B20"]').innerText(), 'Yes');
    await exec.getByRole('button', { name: "Load the source's illustration (tiers)" }).click();
    assert.equal(await exec.locator('[data-result="F7"]').innerText(), '4,250');
    assert.equal(await exec.locator('[data-result="F8"]').innerText(), '85');
    assert.equal(await exec.locator('[data-result="H5"]').innerText(), '2%');
    assert.match(await exec.locator('[data-result="H6"]').innerText(), /Set a tolerance/);
    await exec.getByLabel(/^H4:/).fill('5');
    assert.match(await exec.locator('[data-result="H6"]').innerText(), /^Met/);
    // A weaker month: 20 sales stay in the first tier.
    await exec.getByLabel('H2: Sales in the period').fill('20');
    assert.equal(await exec.locator('[data-result="F7"]').innerText(), '1,500');
    await exec.getByLabel('H2: Sales in the period').fill('50');
    // The setter calculator with the user's own figures.
    for (const [field, value] of [['onTargetEarnings', '60000'], ['fixedShare', '50%'], ['appointmentsPerMonth', '40'], ['showRate', '75'], ['closeRate', '25%']]) await exec.locator(`#setter-${field}`).fill(value);
    assert.equal(await exec.locator('[data-calculator="setter"] [data-result="E14"]').innerText(), '333.33');
    assert.equal(await exec.locator('[data-calculator="setter"] [data-result="E17"]').innerText(), 'Yes');
  });

  await step('the plan is saved and named, and shown in plain English in the one-page layout', async () => {
    await exec.getByLabel('Plan name').fill(`E2E closer plan ${stamp}`);
    await exec.getByLabel('Fixed pay is paid (for example monthly)').fill('monthly');
    await exec.getByRole('button', { name: 'Save plan' }).click();
    await exec.waitForURL(/\/company\/pay\/\d+$/);
    const summary = await exec.getByTestId('pay-plan-summary').innerText();
    assert.match(summary, /PAY PLAN: Closer at/);
    assert.match(summary, /100,000 per year for a rep who meets target/);
    assert.match(summary, /50,000 per year, paid monthly/);
    assert.match(summary, /83\.33 for each closed sale/);
    assert.match(summary, /based on 12 closed sales per week/);
    assert.match(summary, /Sales 1 to 30 in the period:\s+75 each/);
    assert.equal(await exec.getByTestId('plan-rate').innerText(), '83.33');
    await exec.goto(`${BASE_URL}/company/pay`);
    await exec.locator('tr[data-plan-id]').filter({ hasText: `E2E closer plan ${stamp}` }).getByText('83.33').waitFor();
  });

  await step('the hiring budget gives a ceiling from the playbook formula', async () => {
    await exec.getByRole('navigation', { name: 'Company' }).getByRole('link', { name: 'Hiring budget' }).click();
    await exec.waitForURL(`${BASE_URL}/company/hiring-budget`);
    assert.equal(await exec.locator('[data-result="ceiling"]').innerText(), '–');
    await exec.getByRole('button', { name: "Load the source's illustration" }).click();
    assert.equal(await exec.locator('[data-result="expected"]').innerText(), '125,000');
    assert.equal(await exec.locator('[data-result="ceiling"]').innerText(), '41,667');
    await exec.getByTestId('ceiling-note').getByText(/a ceiling, not a target/).waitFor();
    await exec.getByLabel('Gross profit per productive rep per year').fill('90000');
    await exec.getByLabel('Share of hires who become productive').fill('2/3');
    assert.equal(await exec.locator('[data-result="ceiling"]').innerText(), '20,000');
  });

  await step('top management edits the ladder; everyone reads it without the pay notes, with their own lifetime sales', async () => {
    await exec.getByRole('navigation', { name: 'Company' }).getByRole('link', { name: 'Career ladder' }).click();
    await exec.waitForURL(`${BASE_URL}/company/ladder`);
    const titles = await exec.locator('input[id^="title_"]').evaluateAll((nodes) => nodes.map((node) => node.value).filter(Boolean));
    assert.deepEqual(titles, ['Junior setter', 'Setter', 'Senior setter', 'Junior closer', 'Closer', 'Senior closer']);
    for (const input of await exec.locator('input[id^="threshold_"]').all()) assert.equal(await input.inputValue(), '', 'every threshold starts empty');
    assert.equal(await exec.locator('li[data-check]').count(), 8);
    await exec.locator('#threshold_2').fill('40');
    await exec.locator('#threshold_4').fill('60');
    await exec.locator('#pay_change_note_2').fill(`Confidential rise ${stamp}`);
    await exec.locator('#check_0').selectOption('yes');
    await exec.getByRole('button', { name: 'Save ladder' }).click();
    await exec.getByText('Ladder saved: 6 steps.').waitFor();
    // A setter sees the steps, the threshold and where they stand, and no pay note.
    await seedSetter.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Ladder', exact: true }).click();
    await seedSetter.waitForURL(`${BASE_URL}/ladder`);
    assert.equal(await seedSetter.locator('tr[data-ladder-step]').count(), 6);
    const lifetime = Number(await seedSetter.locator('[data-lifetime="setter"] .tile-value').innerText());
    assert.ok(lifetime > 0, 'the seed setter has sales from their appointments');
    const standing = await seedSetter.locator('tr[data-ladder-step="3"] [data-standing]').innerText();
    assert.ok(standing === 'Threshold reached' || standing.startsWith(`${lifetime} of 40`), `standing: ${standing}`);
    assert.equal((await seedSetter.locator('tr[data-ladder-step="5"] [data-standing]').innerText()).trim(), 'Not your track');
    const text = await seedSetter.locator('body').innerText();
    assert.ok(!text.includes(`Confidential rise ${stamp}`) && !text.includes('Pay change'), 'no pay note on the ladder for a rep');
    assert.equal(await seedSetter.getByRole('link', { name: 'Edit the ladder' }).count(), 0);
  });

  await step('the company dashboard counts applicants and cohorts', async () => {
    await exec.goto(`${BASE_URL}/company`);
    assert.ok(Number(await exec.locator('[data-applicants="applied"] .tile-value').innerText()) >= 2);
    assert.ok(Number(await exec.locator('[data-applicants="hired"] .tile-value').innerText()) >= 2);
    assert.ok(Number(await exec.locator('[data-cohorts="running"] .tile-value').innerText()) >= 2);
    assert.ok(Number(await exec.locator('[data-cohorts="members"] .tile-value').innerText()) >= 3);
    assert.equal(await exec.getByText('Applicants and interview stages are not recorded').count(), 0);
  });

  await step('a manager gets 403 on pay, the ladder editor, the hiring budget and the hiring settings', async () => {
    for (const target of ['/company/pay', '/company/ladder', '/company/hiring-budget', '/hiring/settings']) await expectStatus(manager, target, 403);
    await exec.goto(`${BASE_URL}/company/pay`);
    const plan = await exec.locator('tr[data-plan-id]').first().getAttribute('data-plan-id');
    await expectStatus(manager, `/company/pay/${plan}`, 403);
    await expectStatus(manager, `/company/pay?plan=${plan}`, 403);
  });

  await step('a rep gets 403 on hiring, training, promotions and every top-management page', async () => {
    const applicantPath = new URL(applicantUrl).pathname;
    const cohortPath = new URL(cohortUrl).pathname;
    for (const page of [hire, seedSetter]) {
      for (const target of ['/hiring', '/hiring/new', '/hiring/funnel', '/hiring/settings', applicantPath, '/training', cohortPath, new URL(memberUrl).pathname, '/team/promotions', `/team/promotions/${newUserId}`, '/company/pay', '/company/ladder', '/company/hiring-budget']) {
        await expectStatus(page, target, 403);
      }
    }
    // A manager who does not run a cohort cannot open it either: top management's own cohort.
    await exec.goto(`${BASE_URL}/training`);
    await exec.getByLabel('Cohort name').fill(`E2E exec cohort ${stamp}`);
    await exec.getByLabel('Start date (day 1)').fill(new Date().toISOString().slice(0, 10));
    await exec.getByRole('button', { name: 'Create cohort' }).click();
    await exec.waitForURL(/\/training\/\d+$/);
    await expectStatus(manager, new URL(exec.url()).pathname, 403);
  });

  await step('chapter 08 text appears on no page a manager or a rep can open, nor on the public pages', async () => {
    assert.ok(FORBIDDEN.length > 100, 'the chapter was read');
    const reviewPath = `/team/promotions/${newUserId}`;
    const managerPages = ['/', '/hiring', '/hiring/new', '/hiring/funnel', new URL(applicantUrl).pathname, '/training', new URL(cohortUrl).pathname, new URL(memberUrl).pathname, `${new URL(cohortUrl).pathname}/survey`,
      '/team/coaching', '/team/coaching/new', new URL(coachingUrl).pathname, '/team/promotions', reviewPath, `/team/${newUserId}`, '/ladder', '/bootcamp'];
    for (const target of managerPages) await expectNoPayText(manager, target, 'manager');
    // An applicant at the offer stage, where the checklist and the offer panel are open.
    await manager.goto(`${BASE_URL}/hiring`);
    await manager.locator('[data-stage="offer"]').getByRole('link').first().click();
    await manager.waitForURL(/\/hiring\/\d+$/);
    await expectNoPayText(manager, new URL(manager.url()).pathname, 'manager');
    for (const target of ['/', '/bootcamp', '/ladder', '/team/coaching', new URL(coachingUrl).pathname, `/team/${newUserId}`]) await expectNoPayText(hire, target, 'rep');
    for (const target of ['/bootcamp', '/ladder']) await expectNoPayText(seedSetter, target, 'rep');
    const context = await browser.newContext();
    const anonymous = await context.newPage();
    await expectNoPayText(anonymous, '/apply', 'public');
    await expectNoPayText(anonymous, '/training/survey/thanks', 'public');
    await context.close();
    // The check itself works: top management's pay page does show the chapter's text.
    await exec.goto(`${BASE_URL}/company/pay`);
    assert.ok((await exec.locator('body').evaluate((node) => node.textContent ?? '')).includes('Rate per sale'));
  });

  console.log(`\nStage 3 smoke test passed (${stepNumber} steps).`);
} catch (err) {
  failed = true;
  console.error('\nFAILED:', err.message ?? err);
  for (const context of browser.contexts()) {
    for (const [index, page] of context.pages().entries()) {
      await page.screenshot({ path: path.join(appDir, 'e2e', 'output', `stage3-failure-${browser.contexts().indexOf(context)}-${index}.png`), fullPage: true }).catch(() => {});
    }
  }
} finally {
  await browser.close();
  // The users, leads and applicants this script created are removed, so repeated runs leave nothing behind.
  await cleanupE2E();
}
process.exit(failed ? 1 : 0);
