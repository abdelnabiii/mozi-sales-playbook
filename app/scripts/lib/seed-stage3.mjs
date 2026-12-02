// Development data for stage 3: applicants at every stage of the recruiting funnel, one cohort
// mid-bootcamp, one coaching plan and one promotion review. Fixed by position, so every run gives
// the same shape. No pay plan is seeded, and the ladder is seeded with the playbook's six titles and
// every threshold empty: the playbook leaves all of those figures for the team to set.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from './pg-config.mjs';

const DAY = 24 * 60 * 60 * 1000;
const slug = (text) => text.toLowerCase().replace(/[`*_]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const dayKeyOf = (date) => date.toISOString().slice(0, 10);

/** The rows of the first table under a heading of a chapter file, so seed text is the playbook's own. */
function tableUnder(file, heading) {
  const lines = readFileSync(path.join(appRoot, 'content', file), 'utf8').split('\n');
  const start = lines.findIndex((line) => /^#{2,3}\s/.test(line) && line.replace(/^#+\s+/, '').trim() === heading);
  const rows = [];
  for (let i = start + 1; start !== -1 && i < lines.length && !/^#{2,3}\s/.test(lines[i]); i += 1) {
    if (lines[i].trim().startsWith('|')) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
    else if (rows.length > 0 && lines[i].trim() !== '') break;
  }
  return rows.slice(2);
}

const STAGE_ORDER = ['applied', 'group_call', 'skills_call', 'culture_call', 'offer', 'hired'];
// stage, days since applying, role, source, the three matches found, years.
const APPLICANTS = [
  { name: 'Aiden Mercer', stage: 'applied', ago: 1, role: 'setter', source: 'own_content', met: ['unknown', 'unknown', 'unknown'], years: 2 },
  { name: 'Bryn Okafor', stage: 'applied', ago: 3, role: 'setter', source: 'paid_advertising', met: ['yes', 'no', 'unknown'], years: 1, noVideo: true },
  { name: 'Carys Lindholm', stage: 'group_call', ago: 6, role: 'setter', source: 'employee_referral', met: ['yes', 'yes', 'no'], years: 3, referred: true },
  { name: 'Dev Raman', stage: 'skills_call', ago: 12, role: 'setter', source: 'recruiter', met: ['yes', 'yes', 'yes'], years: 4 },
  { name: 'Elin Vasquez', stage: 'culture_call', ago: 20, role: 'closer', source: 'email_list', met: ['no', 'yes', 'yes'], years: 5 },
  { name: 'Farah Whitlock', stage: 'offer', ago: 34, role: 'setter', source: 'community', met: ['yes', 'yes', 'no'], years: 2, ready: true },
  { name: 'Sam Setter', stage: 'hired', ago: 75, role: 'setter', source: 'employee_referral', met: ['yes', 'yes', 'yes'], years: 3, linkTo: 'setter@example.test' },
  { name: 'Gethin Royce', stage: 'rejected', closedFrom: 'skills_call', ago: 41, role: 'setter', source: 'paid_advertising', met: ['no', 'yes', 'no'], years: 1, reason: 'Corrections did not hold on the skills call.' },
  { name: 'Hana Brightwell', stage: 'withdrawn', closedFrom: 'group_call', ago: 48, role: 'closer', source: 'direct_outreach', met: ['yes', 'no', 'yes'], years: 6, reason: 'Left the group call after the hours were stated.' },
  { name: 'Ivo Castellan', stage: 'rejected', closedFrom: 'applied', ago: 62, role: 'setter', source: 'coaching_group', met: ['no', 'no', 'yes'], years: 0.5, reason: 'One match of three and under a year of selling.' },
];

export async function seedStage3(client, ids) {
  const setter = ids['setter@example.test'];
  const both = ids['both@example.test'];
  const manager = ids['manager@example.test'];
  const now = Date.now();

  // Records an earlier run or the stage 3 smoke script left behind.
  await client.query(`delete from applicants where email like 'seed.%@example.test' or email like 'e2e.%@example.test'`);
  await client.query(`delete from invites where email like 'e2e.%@example.test'`);
  await client.query(`delete from users where email like 'e2e.hire.%@example.test'`);
  await client.query(`delete from public_form_attempts`);
  await client.query(`delete from cohorts`);
  await client.query(`delete from coaching_plans where rep_id = any($1)`, [Object.values(ids)]);
  await client.query(`delete from promotion_reviews where rep_id = any($1)`, [Object.values(ids)]);
  await client.query(`delete from pay_plans`);
  await client.query(`delete from ladder_steps`);
  // Stage 3 settings back to how the migration leaves them.
  await client.query(
    `update settings set value = case key when 'hiring.public_form_enabled' then 'false' when 'hiring.min_years_experience' then '1' when 'bootcamp.daily_script_readings' then '25' else '' end
      where key like 'hiring.%' or key like 'promotion.%' or key in ('bootcamp.daily_script_readings', 'ladder.checks')`,
  );

  // ---------- applicants at every stage ----------
  const skillsKeys = tableUnder('07-hiring-kit.md', 'Scorecard').filter((row) => row[0].toLowerCase() !== 'total').map((row) => slug(row[0]));
  const offerKeys = tableUnder('07-hiring-kit.md', 'Stage 6: offer').map((row) => slug(row[0]));
  let n = 0;
  for (const a of APPLICANTS) {
    n += 1;
    const applied = new Date(now - a.ago * DAY);
    const reachedIndex = STAGE_ORDER.indexOf(a.closedFrom ?? a.stage);
    // Each stage is reached two days after the one before.
    const at = (index) => (index <= reachedIndex ? new Date(applied.getTime() + index * 2 * DAY) : null);
    const closedAt = a.closedFrom ? new Date(applied.getTime() + (reachedIndex * 2 + 1) * DAY) : null;
    const { rows } = await client.query(
      `insert into applicants (name, email, phone, source, referred_by_user, role_applied, video_url, cv_url, match_buyer, match_process, match_product,
                               buyer_met, process_met, product_met, years_experience, stage, applied_at, group_call_at, skills_call_at, culture_call_at, offer_at, hired_at,
                               closed_at, closed_from, closed_reason, ready_to_hire_at, ready_to_hire_by, user_id, owner_id, via_public_form, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $17) returning id`,
      [a.name, `seed.applicant${String(n).padStart(2, '0')}@example.test`, `+44 20 7946 02${String(n).padStart(2, '0')}`, a.source, a.referred ? both : null, a.role,
        a.noVideo ? null : `https://video.example.test/seed-applicant-${n}`, `https://files.example.test/seed-cv-${n}`,
        'Sample answer: the kind of buyer sold to before.', 'Sample answer: deals a week and whether the leads were warm or cold.', 'Sample answer: what was sold.',
        a.met[0], a.met[1], a.met[2], a.years, a.stage, applied, at(1), at(2), at(3), at(4), at(5), closedAt, a.closedFrom ?? null, a.reason ?? null,
        a.ready ? new Date(now - DAY) : null, a.ready ? manager : null, a.linkTo ? ids[a.linkTo] : null, manager, n % 2 === 1],
    );
    const id = rows[0].id;
    await client.query(`insert into applicant_events (applicant_id, kind, to_stage, note, at) values ($1, 'created', 'applied', $2, $3)`, [id, n % 2 === 1 ? 'Applied through the public form.' : 'Added by hand.', applied]);
    for (let i = 1; i <= reachedIndex; i += 1) {
      await client.query(`insert into applicant_events (applicant_id, kind, from_stage, to_stage, user_id, at) values ($1, 'stage', $2, $3, $4, $5)`, [id, STAGE_ORDER[i - 1], STAGE_ORDER[i], manager, at(i)]);
    }
    if (a.closedFrom) {
      await client.query(`insert into applicant_events (applicant_id, kind, from_stage, to_stage, note, user_id, at) values ($1, 'stage', $2, $3, $4, $5, $6)`, [id, a.closedFrom, a.stage, a.reason, manager, closedAt]);
    }
    // The skills scorecard exists once the skills call has been left (or ended in a rejection there).
    if (reachedIndex > 2 || (a.closedFrom === 'skills_call')) {
      const scores = Object.fromEntries(skillsKeys.map((key, i) => [key, a.closedFrom ? 2 + (i % 2) : 3 + ((i + n) % 3)]));
      const total = Object.values(scores).reduce((sum, v) => sum + v, 0);
      await client.query(
        `insert into applicant_scorecards (applicant_id, kind, scores, total, recommendation, reviewer_id, notes) values ($1, 'skills', $2::jsonb, $3, $4, $5, $6)`,
        [id, JSON.stringify({ scores, fails: a.closedFrom ? ['slow-to-learn'] : [], notes: {} }), total, a.closedFrom ? 'reject' : 'advance', manager, 'Sample scorecard.'],
      );
    }
    if (reachedIndex > 3) {
      await client.query(
        `insert into applicant_scorecards (applicant_id, kind, scores, recommendation, reviewer_id, notes) values ($1, 'culture', $2::jsonb, 'advance', $3, 'Sample culture-call form.')`,
        [id, JSON.stringify({ answers: { 1: 'Sample note on the answer.', 3: 'Sample note on the answer.', 6: 'Sample note on the answer.' }, feedback: 'Sample: pace drops when corrected.', reaction: 'Sample: took it and asked how to practise.' }), manager],
      );
    }
    if (reachedIndex >= 4) {
      const hired = a.stage === 'hired';
      const items = Object.fromEntries(offerKeys.map((key, i) => [key, hired || i < 4]));
      await client.query(`insert into offers (applicant_id, items, start_date, status, updated_by) values ($1, $2::jsonb, $3, $4, $5)`, [
        id, JSON.stringify(items), dayKeyOf(new Date(applied.getTime() + 14 * DAY)), hired ? 'accepted' : 'made', manager,
      ]);
    }
    if (a.ready) await client.query(`insert into applicant_events (applicant_id, kind, note, user_id, at) values ($1, 'ready', 'Marked ready to hire.', $2, $3)`, [id, manager, new Date(now - DAY)]);
  }

  // ---------- one cohort mid-bootcamp: today is day 5 ----------
  const start = dayKeyOf(new Date(now - 4 * DAY));
  const cohort = await client.query(`insert into cohorts (name, start_date, track, manager_id) values ('Seed cohort', $1, 'setter', $2) returning id`, [start, manager]);
  for (const [index, userId] of [setter, both].entries()) {
    const member = await client.query(`insert into cohort_members (cohort_id, user_id) values ($1, $2) returning id`, [cohort.rows[0].id, userId]);
    for (let day = 0; day <= 4; day += 1) {
      await client.query(
        `insert into bootcamp_days (member_id, day_number, attended, script_readings, one_to_one_start, one_to_one_middle, one_to_one_end, exit_check_passed, updated_by)
         values ($1, $2, true, $3, true, $4, true, $5, $6)`,
        [member.rows[0].id, day, day === 0 ? 0 : 25 + (index === 0 ? day : -day), day !== 3 || index === 0, day === 4 ? null : !(index === 1 && day === 3), manager],
      );
    }
  }

  // ---------- one coaching plan ----------
  const targetKeys = ['connects', 'conversations', 'sets', 'show-rate', 'closes-from-sets'];
  await client.query(
    `insert into coaching_plans (rep_id, manager_id, start_date, end_date, missed, behaviour, evidence, targets, commitments, check_ins)
     values ($1, $2, $3, $4, 'Sample: behind the current setter gate last week.', 'Sample: restates the answer in one sentence after the second discovery question.',
             'Sample: call of last Tuesday, minute 4.', $5::jsonb, '{"script_readings": "", "role_plays": ""}'::jsonb, '{}'::jsonb)`,
    [both, manager, dayKeyOf(new Date(now - 3 * DAY)), dayKeyOf(new Date(now + 10 * DAY)), JSON.stringify(Object.fromEntries(targetKeys.map((key) => [key, { w1_target: '', w1_actual: '', w2_target: '', w2_actual: '' }])))],
  );

  // ---------- one promotion review: last quarter, not yet eligible ----------
  const today = new Date(now);
  let year = today.getUTCFullYear();
  let quarter = Math.floor(today.getUTCMonth() / 3);
  if (quarter === 0) {
    quarter = 4;
    year -= 1;
  }
  const criteria = tableUnder('09-training.md', 'The list').map((row) => slug(row[0]));
  const results = {
    criteria: Object.fromEntries(criteria.map((key, i) => [key, i < 4 ? { m1: '', m2: '', m3: '', met: false } : { m1: 'yes', m2: 'yes', m3: 'yes', met: true }])),
    values: [0, 1, 2].map(() => ({ name: '', example: '', met: false })),
  };
  await client.query(
    `insert into promotion_reviews (rep_id, quarter, results, eligible, reviewer_id, review_date, missed) values ($1, $2, $3::jsonb, false, $4, $5, 'Sample: thresholds not yet set by top management.')`,
    [setter, `${year}-Q${quarter}`, JSON.stringify(results), manager, dayKeyOf(today)],
  );

  // ---------- the ladder: the playbook's six titles, every threshold empty ----------
  const blank = (text) => (/\[TARGET\]/.test(text) && text.replace(/`?\[TARGET\]`?( or none)?/, '').trim() === '' ? null : text.replace(/`/g, ''));
  for (const [index, row] of tableUnder('08-pay-and-career-ladder.md', 'The ladder').entries()) {
    await client.query(`insert into ladder_steps (position, title, track, how_reached, threshold, perk, pay_change_note) values ($1, $2, $3, $4, null, $5, $6)`, [
      index + 1, row[1], /closer/i.test(row[1]) ? 'closer' : 'setter', blank(row[2]), blank(row[3]), blank(row[4]),
    ]);
  }
  return { applicants: APPLICANTS.length };
}
