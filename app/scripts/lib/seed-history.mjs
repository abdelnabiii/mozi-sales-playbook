// Development data for the manager tools: eight weeks of dials, appointments and outcomes for the
// seed reps, plus a few scorecards, one-to-ones, huddles, reports and cleared gates.
// Everything is fixed by position (no random numbers), so every run gives the same shape.
// Nothing is dated today or later (the newest call is yesterday), and no lead is left in a state the setter queue or the closer
// list shows, so the stage 1 smoke scripts see exactly what they saw before.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { appRoot } from './pg-config.mjs';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const FIRST = ['Ada', 'Bram', 'Cleo', 'Dara', 'Ezra', 'Faye', 'Gwen', 'Hugo', 'Isla', 'Joss', 'Kira', 'Lars', 'Mina', 'Nico', 'Orla', 'Pia'];
const LAST = ['Ashby', 'Birch', 'Corrin', 'Dalby', 'Easton', 'Farrow', 'Garrick', 'Holt', 'Ingram', 'Jarvis', 'Kell', 'Lomax', 'Marlow'];
const SOURCES = ['opt_in', 'opt_in', 'cold_list', 'walk_in', 'import', 'referral'];
const TIERS = ['1', '2', '3', null];

const dayKeyOf = (date) => date.toISOString().slice(0, 10);
const slug = (text) => text.toLowerCase().replace(/[`*_]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The rows of the first table under a `### ` or `## ` heading of a chapter file. Used so seed text is the playbook's own. */
function tableUnder(file, heading) {
  const lines = readFileSync(path.join(appRoot, 'content', file), 'utf8').split('\n');
  const start = lines.findIndex((line) => /^#{2,3}\s/.test(line) && line.replace(/^#+\s+/, '').trim() === heading);
  const rows = [];
  for (let i = start + 1; start !== -1 && i < lines.length && !/^#{2,3}\s/.test(lines[i]); i += 1) {
    if (lines[i].trim().startsWith('|')) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim()));
  }
  return rows.slice(2);
}

export async function seedHistory(client, ids) {
  const setter = ids['setter@example.test'];
  const both = ids['both@example.test'];
  const closer = ids['closer@example.test'];
  const manager = ids['manager@example.test'];
  const reps = [setter, both, closer];
  const now = Date.now();
  const todayStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());

  // Records the smoke scripts or an earlier run left behind.
  for (const table of ['scorecards', 'one_to_ones', 'ramp_status']) {
    await client.query(`delete from ${table} where ${table === 'ramp_status' ? 'user_id' : 'rep_id'} = any($1)`, [reps]);
  }
  await client.query(`delete from huddles where manager_id = any($1)`, [Object.values(ids)]);
  await client.query(`delete from manager_checklists where user_id = any($1)`, [Object.values(ids)]);
  // Targets and "your figure" start empty: the playbook leaves every one for the team to set.
  await client.query(`delete from targets`);
  await client.query(`delete from benchmarks_own`);
  await client.query(`update settings set value = '' where key = 'pipeline_stalled_days'`);
  // The seed reps started ten weeks ago, so the ramp gates have completed weeks to judge.
  await client.query(`update users set created_at = $2 where id = any($1)`, [reps, new Date(now - 70 * DAY)]);

  const insertLead = async (n, owner, closerId, status, created) => {
    const source = SOURCES[n % SOURCES.length];
    const { rows } = await client.query(
      `insert into leads (name, email, phone, source, source_detail, tier, status, setter_id, closer_id, opted_in_at, created_by, created_at, updated_at)
       values ($1, $2, $3, $4, 'Seed history', $5, $6, $7, $8, $9, $10, $11, $11) returning id`,
      [`${FIRST[n % FIRST.length]} ${LAST[(n * 7 + Math.floor(n / FIRST.length)) % LAST.length]}`, `seed.hist${String(n).padStart(4, '0')}@example.test`,
        `+44 20 7946 1${String(n).padStart(3, '0')}`, source, TIERS[n % TIERS.length], status, owner, closerId, source === 'opt_in' ? created : null, manager, created],
    );
    return rows[0].id;
  };
  const attempt = (leadId, userId, outcome, seconds, at) =>
    client.query(`insert into contact_attempts (lead_id, user_id, channel, outcome, duration_seconds, at) values ($1, $2, 'call', $3, $4, $5)`, [leadId, userId, outcome, seconds, at]);

  // What each rep would have counted on each day, for the end-of-day reports.
  const daily = new Map();
  const tally = (userId, at, field) => {
    const key = `${userId}:${dayKeyOf(at)}`;
    const entry = daily.get(key) ?? { calls_scheduled: 0, calls_held: 0, sets_made: 0, shows: 0, closes: 0, referrals_asked: 0, referrals_received: 0 };
    entry[field] += 1;
    daily.set(key, entry);
  };

  let n = 0;
  let leads = 0;
  const counters = { [setter]: { sets: 0, held: 0 }, [both]: { sets: 0, held: 0 } };
  const recorded = [];
  for (let back = 57; back >= 2; back -= 1) {
    const dayStart = todayStart - back * DAY;
    if (new Date(dayStart).getUTCDay() === 0) continue;
    for (const owner of [setter, both]) {
      const at = (hours) => new Date(dayStart + hours * HOUR);
      // Three leads that never book: no answer; a short connect; a conversation with no set.
      const a = await insertLead((n += 1), owner, null, 'lost', at(9));
      for (const h of [9.2, 11, 15]) await attempt(a, owner, 'no_answer', null, at(h));
      const b = await insertLead((n += 1), owner, null, 'lost', at(9.5));
      await attempt(b, owner, 'no_answer', null, at(9.7));
      await attempt(b, owner, 'connected', 60, at(14));
      const c = await insertLead((n += 1), owner, null, 'unqualified', at(10));
      await attempt(c, owner, 'connected', 80, at(10.4));
      await attempt(c, owner, 'conversation', 230, at(16));
      // The fourth lead books on some days. The seed setter books on one day in three, the other rep on two in three,
      // so the diagnosis has a real difference to find.
      n += 1;
      const books = owner === setter ? back % 3 === 0 : back % 3 !== 0;
      if (!books) {
        const d = await insertLead(n, owner, null, 'lost', at(10.5));
        await attempt(d, owner, 'connected', 45, at(11.5));
        leads += 4;
        continue;
      }
      const count = (counters[owner].sets += 1);
      const self = owner === both && count % 2 === 1;
      const closerId = owner === setter ? closer : self ? both : closer;
      const shows = owner === setter ? count % 5 > 1 : count % 5 !== 0;
      const when = new Date(dayStart + DAY + (10 + (count % 6)) * HOUR);
      const held = shows ? (counters[owner].held += 1) : 0;
      const closes = shows && (closerId === closer ? held % 3 === 0 : held % 2 === 0);
      const d = await insertLead(n, owner, closerId, closes ? 'won' : 'lost', at(10.5));
      await attempt(d, owner, 'conversation', 300 + (count % 5) * 30, at(11.5));
      tally(owner, at(11.5), 'sets_made');
      tally(closerId, when, 'calls_scheduled');
      const recording = shows && count % 4 === 0 ? `https://recordings.example.test/call-${n}` : null;
      const { rows } = await client.query(
        `insert into appointments (lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at, decision_makers_confirmed,
                                   status, outcome, offer_made, held_at, outcome_at, recording_url)
         values ($1, $2, $3, 'first', $4, $5, $6, true, $7, $8, $9, $10, $10, $11) returning id`,
        [d, owner, closerId, self ? 'closer' : 'setter', when, at(11.6), shows ? 'held' : 'no_show', shows ? (closes ? 'closed' : 'pipeline') : null,
          shows ? held % 10 !== 0 : null, shows ? when : null, recording],
      );
      if (recording) recorded.push({ appointmentId: rows[0].id, closerId });
      if (shows) {
        tally(closerId, when, 'calls_held');
        for (const person of new Set([owner, closerId])) tally(person, when, 'shows');
      } else {
        // The closer followed the no-show up, so it is not left on the inspection list.
        await attempt(d, closerId, 'no_answer', null, new Date(when.getTime() + 2 * HOUR));
      }
      if (closes) {
        await client.query(
          `insert into sales (lead_id, appointment_id, closer_id, setter_id, amount, self_generated, closed_at) values ($1, $2, $3, $4, $5, $6, $7)`,
          [d, rows[0].id, closerId, owner, 2400 + (count % 5) * 600, self, when],
        );
        await client.query(
          `insert into referral_asks (customer_lead_id, closer_id, on_call, asked_at, names_received) values ($1, $2, true, $3, $4)`,
          [d, closerId, when, count % 2],
        );
        for (const person of new Set([owner, closerId])) tally(person, when, 'closes');
        tally(closerId, when, 'referrals_asked');
        if (count % 2 === 1) tally(closerId, when, 'referrals_received');
      }
      leads += 4;
    }
  }

  // End-of-day reports and checklists for the last 12 days, never today. The seed setter over-reports
  // sets on some days so the rep page has a difference to highlight; a few reports carry a hardest-call link.
  for (let back = 12; back >= 1; back -= 1) {
    const date = new Date(todayStart - back * DAY);
    if (date.getUTCDay() === 0) continue;
    const day = dayKeyOf(date);
    for (const userId of reps) {
      const c = daily.get(`${userId}:${day}`) ?? { calls_scheduled: 0, calls_held: 0, sets_made: 0, shows: 0, closes: 0, referrals_asked: 0, referrals_received: 0 };
      const padded = userId === setter && back % 4 === 0 ? 1 : 0;
      const link = back % 3 === 0 && back > 2 ? `https://recordings.example.test/hardest-${userId}-${day}` : null;
      await client.query(
        `insert into eod_reports (user_id, day, calls_scheduled, calls_held, sets_made, shows, closes, referrals_asked, referrals_received,
                                  notes_updated, messages_cleared, hardest_call_url, blockers, submitted_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10, $11, $12, $13)
         on conflict (user_id, day) do nothing`,
        [userId, day, c.calls_scheduled, c.calls_held, c.sets_made + padded, c.shows, c.closes, c.referrals_asked, c.referrals_received,
          back % 5 !== 0, link, back % 6 === 0 ? 'Several numbers on the cold list were out of service.' : null, new Date(date.getTime() + 18 * HOUR)],
      );
      await client.query(
        `insert into daily_checklists (user_id, day, study, role_play, call_review, exercise, dial_block) values ($1, $2, true, $3, $4, $5, true)
         on conflict (user_id, day) do nothing`,
        [userId, day, back % 3 !== 0, userId !== setter || back % 2 === 0, back % 2 === 0],
      );
    }
  }

  // Scorecards: keys and stages are read from the playbook's own table, so they match what the app parses.
  const criteria = [];
  const perStage = new Map();
  for (const [stage, , score] of tableUnder('10-management-rhythm.md', 'Call review scorecard by script stage')) {
    if (!/\[SCORE\]/.test(score ?? '')) continue;
    perStage.set(stage, (perStage.get(stage) ?? 0) + 1);
    criteria.push({ key: `${slug(stage)}-${perStage.get(stage)}`, stage });
  }
  const stages = [...perStage.keys()];
  const scorecard = async (repId, weakIndex, behaviour, appointmentId, url, daysAgo) => {
    const weak = stages[weakIndex % Math.max(stages.length, 1)] ?? null;
    const scores = Object.fromEntries(criteria.map((c, i) => [c.key, c.stage === weak ? (i % 2 === 0 ? 'not_met' : 'partly') : i % 5 === 0 ? 'partly' : 'met']));
    await client.query(
      `insert into scorecards (appointment_id, recording_url, rep_id, reviewer_id, scores, weakest_stage, behaviour, notes, created_at)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, 'Sample scorecard from the seed data.', $8)`,
      [appointmentId, url, repId, manager, JSON.stringify(scores), weak, behaviour, new Date(now - daysAgo * DAY)],
    );
  };
  const firstRecorded = recorded.find((r) => r.closerId === closer);
  if (firstRecorded) {
    await scorecard(closer, 1, 'When the buyer gives a goal without a number, ask for the number before moving on.', firstRecorded.appointmentId,
      `https://recordings.example.test/reviewed-${firstRecorded.appointmentId}`, 9);
    await client.query(`update appointments set recording_url = $2 where id = $1`, [firstRecorded.appointmentId, `https://recordings.example.test/reviewed-${firstRecorded.appointmentId}`]);
  }
  await scorecard(both, 3, 'After asking for the decision, stay silent until the buyer answers.', null, 'https://recordings.example.test/reviewed-both', 6);
  await scorecard(setter, 0, 'State the reason for the call and ask for the time before anything else.', null, 'https://recordings.example.test/reviewed-setter', 4);

  // One-to-ones: one completed last week and one scheduled for each rep.
  const due = (days) => dayKeyOf(new Date(now + days * DAY));
  const meetings = [
    [setter, 'conversation_rate', 'Ask the opening question and wait for the answer before saying anything else.'],
    [both, 'show_rate', 'Offer today or tomorrow first and ask for the reason behind any later slot.'],
    [closer, 'close_rate', 'Ask again after every objection is answered.'],
  ];
  for (const [repId, metric, behaviour] of meetings) {
    await client.query(
      `insert into one_to_ones (rep_id, manager_id, meeting_date, personal_note, last_focus_result, rep_calls, rep_prepared_at, data_notes,
                                focus_metric, focus_behaviour, done_looks_like, expected_result, action_items, status)
       values ($1, $2, $3, 'All well.', 'Did the drill on most days; the number moved a little.', 'One call from Tuesday.', $4,
               'Largest gap against the team average is on this metric.', $5, $6, 'Heard on three recordings in a row.', 'Above the team average by the next meeting.',
               $7::jsonb, 'completed')`,
      [repId, manager, due(-8), new Date(now - 8.1 * DAY), metric, behaviour,
        JSON.stringify([{ owner: 'rep', action: 'Send two calls that show the behaviour.', due: due(-2) }, { owner: 'manager', action: 'Review both calls and reply.', due: due(-1) }])],
    );
    await client.query(`insert into one_to_ones (rep_id, manager_id, meeting_date, status) values ($1, $2, $3, 'scheduled')`, [repId, manager, due(2)]);
  }

  // Huddle sheets for the last working days, with the playbook's theme for each weekday.
  const themes = new Map(tableUnder('10-management-rhythm.md', 'Weekday themes').map(([day, theme]) => [day, theme]));
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  for (let back = 7; back >= 1; back -= 1) {
    const date = new Date(todayStart - back * DAY);
    const theme = themes.get(WEEKDAYS[date.getUTCDay()]);
    if (!theme) continue;
    await client.query(
      `insert into huddles (day, team, manager_id, theme, shout_outs, customer_result, training_focus, role_play_notes, attendance)
       values ($1, 'all', $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb) on conflict do nothing`,
      [dayKeyOf(date), manager, theme,
        JSON.stringify([{ who: 'Blake Both', behaviour: 'Finished a booking and dialled the next number before logging anything else.' }]),
        'A customer sold last month sent their first result this week.', `One issue heard on calls for this theme, and the fix, modelled by the manager.`,
        'Everyone practised once; two redid the opening line more slowly.',
        JSON.stringify(reps.map((id, i) => ({ user_id: id, present: !(back === 3 && i === 0), reason: back === 3 && i === 0 ? 'A closing call ran over.' : '' })))],
    );
  }

  // The second seed rep has cleared both setter gates; the seed setter is still at gate 1.
  for (const [gate, daysAgo] of [['gate1', 40], ['gate2', 26]]) {
    await client.query(
      `insert into ramp_status (user_id, track, gate, status, cleared_at, cleared_by, note) values ($1, 'setter', $2, 'cleared', $3, $4, 'Announced in the huddle.')`,
      [both, gate, new Date(now - daysAgo * DAY), manager],
    );
  }
  return leads;
}
