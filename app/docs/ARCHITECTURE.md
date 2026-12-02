# Sales system: architecture and build rules

A web app that runs the sales playbook in `../playbook/`. Generic: no company or product is hard-coded; placeholders such as `[PRODUCT]` are filled from a settings table.

## Decisions (fixed)

- Users: setter, closer, manager, exec (exec = top management). A user can hold several roles; one person may be both setter and closer.
- Only an exec invites users and sets roles. No public sign-up. No email is sent by the app: an invite produces a link the exec copies.
- One team and one product in version one.
- The app does not place calls or send messages. It shows the right template when due; the rep sends it and marks it sent.
- Calls and bookings are logged by hand. Call recordings are stored as links.
- English, desktop first, usable on a phone.
- Pay: calculators only, exec only. Reps never see pay rates or calculators (playbook chapters 07 and 08 are exec and manager only; chapter 08 exec only).
- Hiring and training tracking are for managers and top management. A new starter sees only their own bootcamp page. The hiring budget, the pay calculators and the ladder editor are top management only.
- Hosting: Vercel (Next.js) and Neon (Postgres). Local development uses the local Postgres.

## Stack

- Next.js (latest stable, App Router, TypeScript, `src/` directory), React, Server Components and Server Actions. Check the installed Next version's own docs before using an API you are unsure of; do not assume older behaviour (for example `params` and `cookies()` are async).
- `pg` with a single pooled `Pool` from `DATABASE_URL`. SQL is written by hand with parameters. No ORM.
- `bcryptjs` for passwords, `zod` for validating action input, `marked` for rendering playbook Markdown.
- Styling: one global stylesheet, `src/app/globals.css`, with CSS variables. No Tailwind, no component library, no icon set, no emojis. Look: clean and quiet, navy accent `#1f2a44`, Inter or system sans, tables with horizontal rules only.
- Tests: `node --test` for pure logic in `src/lib/**`. One Playwright smoke script per stage in `e2e/` (Playwright is installed globally; `require('playwright')` works, do not install it).

## Local environment

- Postgres is running locally. Dev database: `postgres://salesapp:salesapp@localhost:5432/salesapp_dev`. Test database: `postgres://salesapp:salesapp@localhost:5432/salesapp_test`.
- If Postgres is not running: `service postgresql start`.
- `.env.local` (not committed) holds `DATABASE_URL` and `SESSION_SECRET`. `.env.example` is committed.

## Layout

```
app/
  db/migrations/NNN_name.sql     plain SQL, applied in order, recorded in schema_migrations
  scripts/migrate.mjs            applies pending migrations (npm run db:migrate)
  scripts/seed-dev.mjs           dev data: one user per role, sample leads (npm run db:seed)
  content/                       copies of ../playbook/NN-*.md, synced by scripts/sync-content.mjs
  src/lib/                       db.ts, auth.ts, roles.ts, settings.ts, content.ts, plus pure logic modules
  src/components/                shared UI (Nav, PageHeader, Table, Field, Badge, ScriptPanel ...)
  src/app/                       routes
  e2e/                           Playwright smoke scripts
```

## Access rules

- Every page and action calls `requireUser()` or `requireRole(...)` from `src/lib/auth.ts`. Never rely on hiding a link.
- Reps (setter, closer) see only leads they own, plus unassigned leads in their queue. Managers see their team. Execs see everything.
- Playbook chapters by role: setter 03 plus the shared sections; closer 04, 05, 06; manager adds 01, 02, 07, 09, 10, 11; exec all. Chapter 08 exec only. Chapter 00 and 12 for everyone.

## Data model (stage 1)

All ids are `bigint generated always as identity`. All timestamps `timestamptz`. Enumerations are `text` with a `check` constraint.

- `users(id, email unique, name, password_hash, roles text[], manager_id -> users, active bool, created_at)`
- `sessions(id, user_id, token_hash, expires_at, created_at)`; cookie `sid` holds the raw token, httpOnly, sameSite lax, secure in production.
- `invites(id, email, name, roles text[], manager_id, token_hash, expires_at, accepted_at, created_by, created_at)`
- `settings(key primary key, value text, updated_at)`: placeholders (`placeholder.PRODUCT` and so on) and configuration (cadence, booking window, intake token). Defaults are inserted by a migration. Every default taken from the playbook's source figures is labelled as such in the settings screen.
- `leads(id, name, email, phone, company, source, source_detail, tier, status, setter_id, closer_id, referred_by_lead_id, opted_in_at, do_not_contact bool, notes, created_by, created_at, updated_at)`
  - `source`: `opt_in`, `cold_list`, `referral`, `walk_in`, `import`
  - `status`: `new`, `working`, `set`, `won`, `lost`, `pipeline`, `unqualified`, `opted_out`
- `contact_attempts(id, lead_id, user_id, channel, outcome, duration_seconds, note, at)`
  - `channel`: `call`, `text`, `email`; a call attempt is a double dial by rule
  - `outcome`: `no_answer`, `connected`, `conversation`, `wrong_number`, `opted_out`, `sent`
  - A conversation is a call of 180 seconds or more (setting `conversation_min_seconds`, source team's figure).
- `qualifications(lead_id primary key, budget, authority, need, timing, deal_breaker, notes, user_id, updated_at)`; each test is `yes`, `no` or `unknown`.
- `appointments(id, lead_id, setter_id, closer_id, kind, booked_by, scheduled_at, booked_at, confirmed_at, decision_makers_confirmed, status, outcome, offer_made, recording_url, created_at)`
  - `kind`: `first`, `follow_up`; `booked_by`: `setter`, `buyer`, `closer`
  - `status`: `scheduled`, `held`, `no_show`, `cancelled`
  - `outcome`: `closed`, `next_meeting`, `pipeline`, `opted_out` (the four CRM outcome tags in playbook chapter 06)
- `call_notes(id, lead_id, appointment_id, author_id, situation, goal, obstacle, objections, next_step, approach, created_at)`: the six-line note in chapter 06.
- Migration 004 adds: `appointments.held_at` and `outcome_at`; `call_notes.updated_at`; `sales.amount` may be null; `reset_tokens(id, user_id, token_hash, expires_at, used_at, created_by, created_at)` for one-time password reset links.
- `sales(id, lead_id, appointment_id, closer_id, setter_id, amount, self_generated, closed_at)`
- `referral_asks(id, customer_lead_id, closer_id, on_call, asked_at, names_received)`
- `message_log(id, lead_id, appointment_id, user_id, template_key, sent_at)`
- `daily_checklists(user_id, day, study, role_play, call_review, exercise, dial_block, primary key (user_id, day))`
- `eod_reports(id, user_id, day, calls_scheduled, calls_held, sets_made, shows, closes, referrals_asked, referrals_received, notes_updated, messages_cleared, hardest_call_url, blockers, submitted_at, unique (user_id, day))`

Never edit an applied migration; add a new one.

## Data model (stage 2, migration 005)

- `targets(metric, scope, period, value, updated_by, updated_at)`: the team's own target for a funnel metric; nothing is seeded.
- `benchmarks_own(row_key, value)`: "your figure" beside a row of chapter 11's benchmark table.
- `scorecards(appointment_id, recording_url, rep_id, reviewer_id, scores jsonb, weakest_stage, behaviour, notes)`: a call review by script stage.
- `one_to_ones(rep_id, manager_id, meeting_date, the rep's preparation, the manager's notes, action_items jsonb, status)`.
- `huddles(day, team, manager_id, theme, shout_outs jsonb, customer_result, training_focus, role_play_notes, attendance jsonb)`.
- `ramp_status(user_id, track, gate, status, cleared_at, cleared_by, note)`: gates a manager has marked cleared.
- `pipeline_reviews(lead_id, reviewer_id, what_happened, last_contact, next_step, owner_id, due_date)`.
- `manager_checklists(user_id, day, ticked jsonb)`.

## Data model (stage 3, migration 006)

Hiring (chapter 07; manager and top management only, since these hold applicants' personal data):

- `applicants(name, email, phone, source, referred_by_user, role_applied, video_url, cv_url, match_buyer / match_process / match_product (the applicant's answers), buyer_met / process_met / product_met (what the reviewer found: yes, no, unknown), years_experience, stage, a date per stage, closed_from, closed_reason, ready_to_hire_at / _by, invite_id, user_id, owner_id, notes, via_public_form)`
  - `stage`: `applied`, `group_call`, `skills_call`, `culture_call`, `offer`, `hired`, `rejected`, `withdrawn`
  - `source`: the playbook's eight candidate sources in its order, or `other`
- `applicant_events(applicant_id, kind, from_stage, to_stage, note, user_id, at)`: stage changes and notes.
- `applicant_scorecards(applicant_id, kind skills | culture, scores jsonb, total, recommendation, reviewer_id, notes)`: one of each kind per applicant.
- `offers(applicant_id, items jsonb, start_date, status)`.
- `public_form_attempts(kind apply | survey, ip_hash, email, accepted, at)`: the limits on the two public forms.

Training (chapter 09):

- `cohorts(name, start_date, track setter | closer, manager_id, survey_buckets jsonb)`; `cohort_members(cohort_id, user_id, status, survey_token_hash)`.
- `bootcamp_days(member_id, day_number, attended, script_readings, one_to_one_start / _middle / _end, exit_check_passed, notes)`.
- `graduation_tests(member_id, attempt, results jsonb, passed, assessor_id, test_date, practise_item, retest_date)`.
- `cohort_surveys(member_id, answer_1 .. answer_5, submitted_at)`: private to the cohort's manager.
- `coaching_plans(rep_id, manager_id, start_date, end_date, missed, required, actual_last_week, behaviour, evidence, targets jsonb, commitments jsonb, check_ins jsonb, outcome, extended_to)`.
- `promotion_reviews(rep_id, quarter, results jsonb, eligible, reviewer_id, review_date, missed, restart_from, told_on)`: one per rep per quarter.

Pay and ladder (chapter 08; top management only):

- `pay_plans(name, inputs jsonb, results jsonb, created_by, updated_at)`: a saved calculator run. No rate is seeded.
- `ladder_steps(position, title, track, how_reached, threshold, perk, pay_change_note)`: nothing is inserted by the migration. Everyone reads the ladder at `/ladder` without `pay_change_note`.

## Public routes

Three routes work without a session: `/apply` (only while `hiring.public_form_enabled` is true), `/training/survey/[token]` (the token is the credential; only its hash is stored) and the existing `/api/intake`. Each validates its input with zod, limits attempts in the database, and shows nothing about applicants, users or the playbook.

## Playbook content in the app

- `content/` holds copies of the chapter files. `src/lib/content.ts` exposes `getChapter(num)` and `getSection(num, heading)` (the `## heading` block up to the next `## `), renders Markdown to HTML with `marked`, and replaces placeholders with values from `settings` (leaving the bracketed placeholder visible, lightly highlighted, when no value is set).
- Workflow screens show the relevant section beside the form in a collapsible `ScriptPanel`, for example the setter script beside the call log, the objection library beside the closer's call note. Do not retype playbook text into components; load it from `content/`.

## Playbook rules the app enforces or prompts (stage 1)

- Contact cadence for a new lead: 7 call attempts over 4 days (3, 2, 1, 1), text at once on opt-in, email and text on days 1 and 3. All numbers are settings; defaults are the source team's figures. `src/lib/cadence.ts` is pure: given lead, attempts and now, return what is due.
- Booking: default today or tomorrow; warn beyond tomorrow; block beyond `booking_max_days` (4) unless a manager overrides; require the four qualification tests and decision-maker confirmation to be recorded before booking; block booking when budget is `no`.
- Opt-out: a lead marked opted out or `do_not_contact` never appears in any queue.
- Closer priority list (chapter 06): 1 new appointments not yet spoken to; 2 booked follow-ups; 3 pipeline, newest first, back `pipeline_days` (60); daily block: customers not yet asked for a referral, then leads who opted in and never booked.
- Message templates (confirmation, no-show, between-call nurture, re-engagement) are shown when due according to the timings in chapter 06; the rep marks each as sent.

## Conventions

- British spelling in all UI text. Plain labels: setter, closer, manager, top management.
- No invented numbers. Any default that is the source team's figure is shown with the label "source team's figure" in settings and can be changed.
- Server Actions validate input with zod, check the role, then write. Return typed errors; show them inline.
- Dates are stored in UTC and shown in the team's time zone (setting `timezone`, default `UTC`).
- Keep components small and server-rendered; use client components only for interactivity that needs them.
- Every feature ships with: migration (if needed), page(s), actions, a logic test where there is logic, and a step in the stage's Playwright smoke script.
- `npm run build` and `npm test` must pass before handing back.
