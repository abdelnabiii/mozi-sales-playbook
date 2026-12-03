// Stage 2 smoke test: the manager tools, the leaderboard and the top-management pages.
// Needs a migrated and freshly seeded dev database and the app already running:
//   npm run db:migrate && npm run db:seed
//   npm run build && npm run start
//   BASE_URL=http://localhost:3000 node e2e/stage2-manager.mjs
// It clears a gate, saves reviews and sets a target, so run `npm run db:seed` again before any other smoke script.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cleanupE2E } from '../scripts/lib/e2e-cleanup.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE_URL = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = 'devpassword1';
const stamp = Date.now();
const METRIC_LABELS = ['Dials made', 'Connect rate', 'Connect to conversation', 'Conversation to appointment', 'Show rate'];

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

async function expectStatus(page, path, status) {
  const response = await page.goto(`${BASE_URL}${path}`);
  assert.equal(response.status(), status, `${path} should give ${status}`);
  if (status === 403) await page.getByRole('heading', { name: 'You do not have access to this page' }).waitFor();
}

const browser = await chromium.launch();
let failed = false;
try {
  const manager = await signIn(browser, 'manager@example.test');
  const setter = await signIn(browser, 'setter@example.test');
  const ids = {};
  let oneToOneUrl = '';
  const shoutOut = `Asked for the reason behind a later slot (${stamp})`;

  await step('the manager opens the team dashboard from the navigation and sees the seven tiles', async () => {
    const nav = manager.getByRole('navigation', { name: 'Main' });
    await nav.getByRole('link', { name: 'Leaderboard', exact: true }).waitFor();
    assert.equal(await nav.getByRole('link', { name: 'Company', exact: true }).count(), 0);
    await nav.getByRole('link', { name: 'Team', exact: true }).click();
    await manager.waitForURL(`${BASE_URL}/team`);
    const tiles = await manager.locator('[data-tile]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile')));
    assert.deepEqual(tiles, ['sets', 'booking_window', 'show_rate', 'close_rate', 'sets_per_close', 'speed_to_lead', 'referral_share']);
    // No target is seeded, so nothing is in the alert style yet.
    assert.equal(await manager.locator('[data-tile][data-standing="alert"]').count(), 0);
    assert.equal(await manager.locator('[data-tile-target]').first().innerText(), 'No target set');
    for (const name of ['Sam Setter', 'Casey Closer', 'Blake Both']) {
      const row = manager.locator('tr[data-segment="all"]').filter({ hasText: name });
      ids[name] = await row.getAttribute('data-rep-id');
      assert.ok(ids[name], `${name} is in the rep table`);
      // Inbound and outbound are shown apart for each rep.
      assert.equal(await manager.locator(`tr[data-rep-id="${ids[name]}"]`).count(), 3);
    }
  });

  await step('switching the period changes the figures shown', async () => {
    await manager.getByRole('navigation', { name: 'Period' }).getByRole('link', { name: 'Last week' }).click();
    await manager.waitForURL(`${BASE_URL}/team?period=last_week`);
    await manager.getByText(/^Last week: /).waitFor();
    const sets = Number(await manager.locator('[data-tile="sets"] .tile-value').innerText());
    assert.ok(sets > 0, 'the seed history gives last week some sets');
    await manager.locator('[data-tile="sets"]').getByText(/^Inbound \d+ · Outbound \d+$/).waitFor();
    await manager.getByRole('navigation', { name: 'Period' }).getByRole('link', { name: 'This month' }).click();
    await manager.waitForURL(`${BASE_URL}/team?period=this_month`);
    await manager.getByText(/^This month: /).waitFor();
  });

  await step('opening a rep shows the diagnosis panel naming the first low metric, with the playbook section', async () => {
    await manager.goto(`${BASE_URL}/team?period=last_week`);
    await manager.getByRole('link', { name: 'Sam Setter' }).click();
    await manager.waitForURL(`${BASE_URL}/team/${ids['Sam Setter']}?period=last_week`);
    const panel = manager.locator('[data-diagnosis="setter"]');
    const focus = (await panel.getByTestId('focus-metric').innerText()).trim();
    assert.ok(METRIC_LABELS.includes(focus), `focus metric: ${focus}`);
    assert.equal(await panel.locator('tr[data-first="yes"]').count(), 1);
    assert.equal((await panel.locator('tr[data-first="yes"] td').first().innerText()).trim(), focus);
    await panel.getByRole('heading', { name: 'Root causes (playbook chapter 11)' }).waitFor();
    assert.match(await panel.getByTestId('diagnosis-section').locator('summary').innerText(), new RegExp(`^${focus}: the whole section`));
    // Week by week: eight weeks and a sparkline for each metric.
    const firstRow = manager.locator('tr[data-week-metric="dials"]');
    assert.equal(await firstRow.locator('td').count(), 10);
    assert.equal(await firstRow.locator('svg.sparkline').count(), 1);
    // Reports: the seed setter over-reported sets on some days, and those cells are highlighted.
    assert.ok((await manager.locator('tr[data-report-day] td[data-differs="yes"]').count()) > 0);
    assert.ok((await manager.locator('tr[data-report-day] td[data-differs="no"]').count()) > 0);
  });

  await step('the manager marks a ramp gate cleared, and the cap is shown as not enforced without a ramp record', async () => {
    const gate1 = manager.locator('[data-track="setter"] [data-gate="gate1"]');
    assert.equal(await gate1.getAttribute('data-cleared'), 'no');
    // The seed setter has no active ramp record, so the cap is shown and not enforced.
    await gate1.getByTestId('cap-guidance').getByText('Not enforced for this rep: there is no active ramp record at this gate').waitFor();
    await gate1.getByLabel('Note (optional)').fill('Announced in the huddle.');
    await gate1.getByRole('button', { name: 'Mark gate cleared' }).click();
    await manager.locator('[data-track="setter"] [data-gate="gate1"][data-cleared="yes"]').waitFor();
    assert.match(await gate1.getByTestId('cleared-by').innerText(), /^Cleared .+ by Morgan Manager: Announced in the huddle\.$/);
    // Gate 2 is now the current gate, with its own cap.
    await manager.locator('[data-track="setter"] [data-gate="gate2"]').getByTestId('cap-guidance').getByText(/3 sets a day/).waitFor();
    await manager.goto(`${BASE_URL}/team/ramp`);
    const row = manager.locator(`tr[data-rep-id="${ids['Sam Setter']}"][data-track="setter"]`);
    assert.equal(await row.getAttribute('data-gate'), 'gate2');
    await manager.getByTestId('ramp-caps-note').getByText('A rep with no ramp record is never capped').waitFor();
    assert.match(await row.locator('[data-cell="cap"]').innerText(), /3 sets a day\s+Not enforced: no active ramp record/);
  });

  await step('pipeline inspection lists stalled deals and saves a review with owner and due date', async () => {
    await manager.goto(`${BASE_URL}/team/pipeline`);
    assert.match(await manager.getByTestId('stalled-days').innerText(), /after 7 days without contact\. That is this app's own default, not a figure from the source/);
    const categories = await manager.locator('[data-category]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-category')));
    assert.deepEqual(categories, ['forgotten', 'missed_follow_up', 'no_referral_ask', 'no_show', 'handover']);
    const row = manager.locator('[data-category="no_referral_ask"] tr[data-lead-id]').filter({ hasText: 'Devon Shaw' });
    assert.equal(await row.getAttribute('data-needs-review'), 'yes');
    assert.match(await row.getByRole('link', { name: 'Devon Shaw' }).getAttribute('href'), /^\/leads\/\d+$/);
    await row.getByText('Review this deal').click();
    // The three questions are the playbook's own wording.
    await row.getByLabel('What happened here?').fill('Closed on the call; the referral ask was skipped.');
    await row.getByLabel('When did you last contact them?').fill('On the closing call.');
    await row.getByLabel('What is your next step?').fill(`Call to ask for a referral (${stamp}).`);
    await row.getByLabel('Owner').selectOption({ label: 'Casey Closer' });
    await row.getByLabel('Due date').fill(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
    await row.getByRole('button', { name: 'Save review' }).click();
    await row.getByText('Review saved.').waitFor();
    await manager.reload();
    const saved = manager.locator('[data-category="no_referral_ask"] tr[data-lead-id]').filter({ hasText: 'Devon Shaw' });
    assert.equal(await saved.getAttribute('data-needs-review'), 'no');
    assert.match(await saved.getByTestId('latest-review').innerText(), new RegExp(`Next step: Call to ask for a referral \\(${stamp}\\)\\. Owner: Casey Closer\\. Due `));
  });

  await step('a follow-up whose time passed with nothing recorded is listed as missed, and leaves the list once it is recorded', async () => {
    await manager.goto(`${BASE_URL}/team/pipeline`);
    const missed = manager.locator('[data-category="missed_follow_up"]');
    // The grace period is the app's own and says so.
    await missed.getByText("The 30 minutes are this app's own allowance for a call still running.").waitFor();
    // Seed data: Blair Henley's follow-up was due three hours ago and is still marked scheduled.
    const row = missed.locator('tr[data-lead-id]').filter({ hasText: 'Blair Henley' });
    assert.equal(await row.getAttribute('data-needs-review'), 'yes');
    assert.match(await row.innerText(), /Follow-up was due /);
    // Calls still to come are not missed, and nor is a call that was held or marked a no-show.
    for (const name of ['Alex Winter', 'Tatum Hughes', 'Vesper Doyle', 'Devon Shaw']) assert.equal(await missed.getByText(name).count(), 0, name);
    await row.getByRole('link', { name: 'Open the call screen' }).click();
    await manager.waitForURL(/\/appointments\/\d+$/);
    await manager.getByRole('heading', { name: 'Call with Blair Henley' }).waitFor();
    await manager.getByRole('button', { name: 'Mark no-show' }).click();
    await manager.getByTestId('appointment-facts').getByText('No-show', { exact: true }).waitFor();
    await manager.goto(`${BASE_URL}/team/pipeline`);
    assert.equal(await manager.locator('[data-category="missed_follow_up"] tr[data-lead-id]').filter({ hasText: 'Blair Henley' }).count(), 0);
    // It is now a no-show with nothing logged since, which is the next thing the inspection looks for.
    await manager.locator('[data-category="no_show"] tr[data-lead-id]').filter({ hasText: 'Blair Henley' }).waitFor();
  });

  await step('a scorecard is filled in by script stage and the weakest stage is worked out', async () => {
    await manager.goto(`${BASE_URL}/team/reviews`);
    const waiting = Number(await manager.getByTestId('waiting-count').innerText());
    assert.ok(waiting > 0, 'the seed gives calls waiting for review');
    assert.ok((await manager.locator('tr[data-queue-kind="report"]').count()) > 0, 'hardest-call links are queued');
    assert.ok((await manager.locator('tr[data-scorecard-id]').count()) >= 3, 'past scorecards are listed');
    await manager.locator('tr[data-queue-kind="appointment"]').first().getByRole('link', { name: 'Review' }).click();
    await manager.waitForURL(/\/team\/reviews\/new\?appointment=\d+$/);
    const form = manager.locator('form[data-form="scorecard"]');
    const stages = await form.locator('fieldset[data-stage]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-stage')));
    assert.deepEqual(stages, ['Introduction', 'Discovery', 'Pitch', 'Close', 'Voice']);
    assert.equal(await form.locator('.score-row').count(), 16);
    for (const stage of stages) {
      const label = stage === 'Pitch' ? 'Not met' : stage === 'Close' ? 'Partly met' : 'Met';
      for (const radio of await form.locator(`fieldset[data-stage="${stage}"]`).getByLabel(label, { exact: true }).all()) await radio.check();
    }
    assert.equal(await form.getByTestId('weakest-live').innerText(), 'Pitch');
    await form.getByLabel('One behaviour to change').fill('Ask, then stay silent until the buyer answers.');
    await form.getByLabel('Notes', { exact: true }).fill(`Smoke test ${stamp}.`);
    await form.getByRole('button', { name: 'Save scorecard' }).click();
    await manager.waitForURL(/\/team\/reviews\/\d+$/);
    assert.equal(await manager.getByTestId('weakest-stage').innerText(), 'Pitch');
    assert.equal(await manager.getByTestId('behaviour').innerText(), 'Ask, then stay silent until the buyer answers.');
    await manager.goto(`${BASE_URL}/team/reviews`);
    assert.equal(Number(await manager.getByTestId('waiting-count').innerText()), waiting - 1);
  });

  await step('the manager creates a one-to-one with last week carried over and one metric, one behaviour', async () => {
    await manager.goto(`${BASE_URL}/team/one-to-ones`);
    const create = manager.locator('form[data-form="create-one-to-one"]');
    await create.getByLabel('Rep').selectOption({ label: 'Sam Setter' });
    await create.getByRole('button', { name: 'Create one-to-one' }).click();
    await manager.waitForURL(/\/team\/one-to-ones\/\d+$/);
    oneToOneUrl = manager.url();
    // The five-part agenda follows the playbook.
    for (const title of ['1. Personal check-in', "2. Last week's focus", '3. Data', "4. This week's one focus", '5. Action items']) {
      await manager.getByRole('heading', { level: 3, name: title }).waitFor();
    }
    assert.match(await manager.getByTestId('carried-focus').innerText(), /^Carried over from .+: metric Connect to conversation, behaviour /);
    assert.equal(await manager.locator('[data-part="3"] tr[data-metric]').count(), 6);
    const form = manager.locator('form[data-form="one-to-one-manager"]');
    // One metric only: a single select, not a multiple choice.
    assert.equal(await form.locator('select[name="focus_metric"]').getAttribute('multiple'), null);
    await form.getByLabel("This week's one metric").selectOption({ label: 'Connect rate' });
    await form.getByLabel('The one behaviour that moves it').fill('Dial in the peak hour block every day.');
    await form.getByLabel('Action 1').fill('Send two calls from the peak hour.');
    await form.getByRole('button', { name: 'Save one-to-one' }).click();
    await form.getByText('Every action item needs a due date.').waitFor();
    await form.getByLabel('Due 1').fill(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));
    await form.getByRole('button', { name: 'Save one-to-one' }).click();
    await form.getByText('One-to-one saved.').waitFor();
    // The manager cannot fill in the rep's part.
    assert.equal(await manager.locator('form[data-form="one-to-one-prep"]').count(), 0);
  });

  await step('the rep opens their own one-to-one and fills in the preparation part', async () => {
    await expectStatus(setter, new URL(oneToOneUrl).pathname, 200);
    assert.equal(await setter.locator('form[data-form="one-to-one-manager"]').count(), 0);
    await setter.getByText('Dial in the peak hour block every day.').waitFor();
    const prep = setter.locator('form[data-form="one-to-one-prep"]');
    await prep.getByLabel('Anything personal I want my manager to know').fill('Nothing this week.');
    await prep.getByLabel("Last week's focus: what I actually did, and did the number move?").fill(`Did the opening drill daily (${stamp}).`);
    await prep.getByRole('button', { name: 'Save my preparation' }).click();
    await prep.getByText('Preparation saved.').waitFor();
    await manager.reload();
    await manager.getByText(`Did the opening drill daily (${stamp}).`).waitFor();
    // The rep's list shows only their own records, with no form to create one.
    await setter.goto(`${BASE_URL}/team/one-to-ones`);
    assert.equal(await setter.locator('form[data-form="create-one-to-one"]').count(), 0);
    const owners = await setter.locator('tr[data-one-to-one]').evaluateAll((nodes) => [...new Set(nodes.map((node) => node.getAttribute('data-rep-id')))]);
    assert.deepEqual(owners, [ids['Sam Setter']]);
  });

  await step("today's huddle sheet is prefilled with the weekday theme, saved, and read-only for a rep", async () => {
    await manager.goto(`${BASE_URL}/team/huddles`);
    const form = manager.locator('form[data-form="huddle"]');
    const themes = { 1: 'Introduction', 2: 'Discovery', 3: 'Pitch', 4: 'Close', 5: "The week's sticking point", 6: 'Pipeline review', 0: '' };
    assert.equal(await form.getByLabel('Day theme').inputValue(), themes[new Date().getUTCDay()]);
    assert.ok((await manager.locator('details[data-history]').count()) >= 3, 'earlier sheets are listed');
    await form.getByLabel('Who 1').fill('Sam Setter');
    await form.getByLabel('The specific behaviour 1').fill(shoutOut);
    await form.getByLabel('Customer result: who sold them and what changed').fill('A customer sold last month reported their first result.');
    await form.getByLabel('Training focus: the one issue heard this week and the fix').fill('Agenda stated, then a pause until the buyer agrees.');
    await form.getByLabel('Role-play notes: who practised, and why it matters').fill('Everyone practised once.');
    await form.getByLabel('Casey Closer attended').uncheck();
    await form.getByLabel('If absent, the reason (Casey Closer)').fill('A closing call ran over.');
    await form.getByRole('button', { name: 'Save huddle sheet' }).click();
    await manager.getByTestId('huddle-state').getByText(/^Saved\./).waitFor();

    await expectStatus(setter, '/team/huddles', 200);
    await setter.getByRole('heading', { level: 1, name: "Today's huddle" }).waitFor();
    const sheet = setter.getByTestId('huddle-sheet');
    await sheet.getByText(shoutOut).waitFor();
    await sheet.getByText('Absent: Casey Closer (A closing call ran over.)').waitFor();
    assert.equal(await setter.locator('form[data-form="huddle"]').count(), 0);
    assert.equal(await setter.locator('main input, main textarea, main button').count(), 0);
  });

  await step('the manager ticks their own daily checklist, with live counts beside it', async () => {
    await manager.goto(`${BASE_URL}/team/today`);
    const counts = await manager.locator('[data-live-count]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-live-count')));
    assert.deepEqual(counts, ['reports', 'stalled', 'reviews', 'ramp']);
    const form = manager.locator('form[data-form="manager-checklist"]');
    assert.equal(await form.locator('input[type="checkbox"]').count(), 21);
    assert.ok((await form.locator('[data-live]').count()) >= 4, 'live counts sit beside the items the app can check');
    await form.getByText(/\d+ stalled deals to review/).waitFor();
    await form.getByLabel('Inbound and outbound results read separately').check();
    await form.getByLabel('Stalled deals found; owner and next step assigned to each').check();
    await form.getByRole('button', { name: 'Save checklist' }).click();
    await form.getByText('Checklist saved.').waitFor();
    await manager.reload();
    assert.equal(await form.getByLabel('Inbound and outbound results read separately').isChecked(), true);
    assert.equal(await form.locator('input[type="checkbox"]:checked').count(), 2);
    await manager.getByText('2 of 21 ticked').waitFor();
  });

  await step('a rep opens the leaderboard: counts only, no revenue or pay', async () => {
    const nav = setter.getByRole('navigation', { name: 'Main' });
    assert.equal(await nav.getByRole('link', { name: 'Team', exact: true }).count(), 0);
    await nav.getByRole('link', { name: 'Leaderboard', exact: true }).click();
    await setter.waitForURL(`${BASE_URL}/leaderboard`);
    await setter.getByRole('heading', { name: 'Closers: closes' }).waitFor();
    await setter.getByRole('heading', { name: 'Setters: sets that closed' }).waitFor();
    assert.equal(await setter.locator('[data-refresh-seconds]').getAttribute('data-refresh-seconds'), '60');
    assert.ok((await setter.locator('[data-board="closes"] tr[data-user-id]').count()) >= 2);
    await setter.locator('[data-board="sets-closed"] tr[aria-current="true"]').getByText('Sam Setter (you)').waitFor();
    const text = await setter.locator('main').innerText();
    assert.doesNotMatch(text, /revenue|amount|commission|salary|earnings|bonus|£|\$|€/i);
    assert.doesNotMatch(await setter.content(), /4200|3600|2800/, 'no sale amount is sent to the page');
  });

  await step('a rep gets 403 on the manager and company pages and on another rep\'s page, and reads their own page', async () => {
    for (const path of ['/team', '/team/today', '/team/pipeline', '/team/reviews', '/team/ramp', `/team/${ids['Casey Closer']}`, '/company', '/company/targets', '/company/benchmarks',
      `/team/reviews/new?url=${encodeURIComponent('https://recordings.example.test/x')}&rep=${ids['Sam Setter']}`]) {
      await expectStatus(setter, path, 403);
    }
    await expectStatus(setter, `/team/${ids['Sam Setter']}`, 200);
    await setter.getByText('Your own page, read-only.').waitFor();
    await setter.locator('[data-track="setter"] [data-gate="gate1"][data-cleared="yes"]').waitFor();
    assert.equal(await setter.getByRole('button', { name: 'Mark gate cleared' }).count(), 0);
    assert.equal(await setter.getByRole('button', { name: 'Undo: mark not cleared' }).count(), 0);
    // The rep sees their own scorecards, and cannot open one that belongs to somebody else.
    await setter.locator('#scorecards-title').waitFor();
    await setter.getByRole('link', { name: 'Open' }).first().waitFor();
    await manager.goto(`${BASE_URL}/team/reviews`);
    const otherId = await manager.locator('tr[data-scorecard-id]').filter({ hasText: 'Casey Closer' }).first().getAttribute('data-scorecard-id');
    await expectStatus(setter, `/team/reviews/${otherId}`, 403);
    await expectStatus(manager, '/company', 403);
  });

  const exec = await signIn(browser, 'exec@example.test');

  await step('top management sets a target and the team tile compares against it', async () => {
    await exec.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Company', exact: true }).click();
    await exec.waitForURL(`${BASE_URL}/company`);
    await exec.getByRole('navigation', { name: 'Company' }).getByRole('link', { name: 'Targets' }).click();
    await exec.waitForURL(`${BASE_URL}/company/targets`);
    const form = exec.locator('form[data-form="targets"]');
    // Nothing is invented: every target starts empty, and thresholds carry the source label.
    const values = await form.locator('tr[data-target] input').evaluateAll((nodes) => nodes.map((node) => node.value));
    assert.ok(values.length >= 20 && values.every((value) => value === ''), 'targets start empty');
    assert.equal(await form.getByLabel('Setter gate 2: show rate to clear').inputValue(), '60');
    assert.equal(await form.getByLabel('Days without contact before a lead is listed as forgotten').inputValue(), '');
    const showRate = form.locator('tr[data-target="show_rate:team:any"]');
    assert.equal((await showRate.locator('label').innerText()).trim(), 'Show rate');
    await showRate.getByText("source team's figure").waitFor();
    await showRate.locator('input').fill('99');
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();

    await exec.goto(`${BASE_URL}/team?period=last_week`);
    const tile = exec.locator('[data-tile="show_rate"]');
    assert.equal(await tile.getAttribute('data-standing'), 'alert');
    assert.match(await tile.locator('[data-tile-target]').innerText(), /^Target 99% · below target$/);
    assert.match(await tile.getAttribute('class'), /tile-alert/);
    // The rep cells are marked against the same target.
    assert.ok((await exec.locator('td[data-metric="show_rate"][data-standing="alert"]').count()) > 0);
    // Other tiles still have no target.
    assert.equal(await exec.locator('[data-tile="close_rate"]').getAttribute('data-standing'), 'none');
  });

  await step('top management edits "your figure" on a benchmark row', async () => {
    await exec.goto(`${BASE_URL}/company/benchmarks`);
    assert.equal(await exec.locator('form[data-form="benchmarks"]').count(), 7);
    const row = exec.locator('tr[data-benchmark="setter-output.show-rate"]');
    assert.match(await row.locator('td').nth(1).innerText(), /70% or higher.*source team's figure/s);
    assert.match(await row.locator('[data-current]').innerText(), /^\d+%$/);
    await row.locator('input').fill(`64% (${stamp})`);
    await exec.getByRole('button', { name: 'Save your figures: setter output' }).click();
    await exec.locator('form[data-group="Setter output"]').getByText('Your figures saved.').waitFor();
    await exec.reload();
    assert.equal(await exec.locator('tr[data-benchmark="setter-output.show-rate"] input').inputValue(), `64% (${stamp})`);
    // Rows the app cannot compute stay empty; nothing is filled in for them.
    assert.equal((await exec.locator('tr[data-benchmark="conversation.speaking-pace"] [data-current]').innerText()).trim(), '');
    assert.equal(await exec.locator('tr[data-benchmark="conversation.speaking-pace"] input').inputValue(), '');
  });

  await step('the company dashboard shows the funnel by month for six months, and the target is cleared again', async () => {
    await expectStatus(exec, '/company', 200);
    // Seven tiles since the booking window tile was added.
    assert.equal(await exec.locator('[data-tile]').count(), 7);
    assert.equal(await exec.locator('tr[data-month-metric="sets"] td').count(), 7);
    assert.ok((await exec.locator('tr[data-month-metric]').count()) >= 12);
    await exec.locator('[data-ramp-count="in-ramp"]').waitFor();
    await exec.goto(`${BASE_URL}/company/targets`);
    const form = exec.locator('form[data-form="targets"]');
    await form.locator('tr[data-target="show_rate:team:any"] input').fill('');
    await form.getByRole('button', { name: 'Save targets and thresholds' }).click();
    await form.getByText('Targets and thresholds saved.').waitFor();
    await exec.goto(`${BASE_URL}/team?period=last_week`);
    assert.equal(await exec.locator('[data-tile="show_rate"]').getAttribute('data-standing'), 'none');
  });

  console.log(`\nStage 2 smoke test passed (${stepNumber} steps).`);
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
