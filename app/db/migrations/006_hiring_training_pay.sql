-- Stage 3: hiring, bootcamp and training tracking, and the top-management calculators.
-- No pay rate, ladder threshold or hiring figure is inserted here: the playbook leaves them for the
-- team to set. The source's illustrations are read from the chapter files when a button asks for them.

-- ---------- hiring (chapter 07) ----------

create table applicants (
  id               bigint generated always as identity primary key,
  name             text not null,
  email            text not null,
  phone            text,
  -- The playbook's candidate sources, in its order; 'other' when the applicant names something else.
  source           text,
  referred_by_user bigint references users (id) on delete set null,
  role_applied     text not null default 'setter',
  video_url        text,
  cv_url           text,
  -- The applicant's own answers on the three matches, and what the reviewer found.
  match_buyer      text,
  match_process    text,
  match_product    text,
  buyer_met        text not null default 'unknown',
  process_met      text not null default 'unknown',
  product_met      text not null default 'unknown',
  years_experience numeric(4, 1),
  stage            text not null default 'applied',
  applied_at       timestamptz not null default now(),
  group_call_at    timestamptz,
  skills_call_at   timestamptz,
  culture_call_at  timestamptz,
  offer_at         timestamptz,
  hired_at         timestamptz,
  closed_at        timestamptz,
  closed_from      text,
  closed_reason    text,
  -- A manager marks the applicant ready; top management completes the hire.
  ready_to_hire_at timestamptz,
  ready_to_hire_by bigint references users (id) on delete set null,
  invite_id        bigint references invites (id) on delete set null,
  user_id          bigint references users (id) on delete set null,
  owner_id         bigint references users (id) on delete set null,
  notes            text,
  via_public_form  boolean not null default false,
  created_at       timestamptz not null default now(),
  constraint applicants_source_valid check (source is null or source in
    ('employee_referral', 'own_content', 'email_list', 'recruiter', 'paid_advertising', 'community', 'coaching_group', 'direct_outreach', 'other')),
  constraint applicants_role_valid check (role_applied in ('setter', 'closer', 'manager')),
  constraint applicants_stage_valid check (stage in
    ('applied', 'group_call', 'skills_call', 'culture_call', 'offer', 'hired', 'rejected', 'withdrawn')),
  constraint applicants_matches_valid check (
    buyer_met in ('yes', 'no', 'unknown') and process_met in ('yes', 'no', 'unknown') and product_met in ('yes', 'no', 'unknown')),
  constraint applicants_years_valid check (years_experience is null or years_experience >= 0)
);
create index applicants_stage_idx on applicants (stage, created_at desc);
create index applicants_email_idx on applicants (lower(email));
create index applicants_invite_idx on applicants (invite_id);

create table applicant_events (
  id           bigint generated always as identity primary key,
  applicant_id bigint not null references applicants (id) on delete cascade,
  kind         text not null,
  from_stage   text,
  to_stage     text,
  note         text,
  user_id      bigint references users (id) on delete set null,
  at           timestamptz not null default now(),
  constraint applicant_events_kind_valid check (kind in ('created', 'stage', 'note', 'ready', 'hired', 'linked'))
);
create index applicant_events_applicant_idx on applicant_events (applicant_id, at);

-- One skills scorecard and one culture form per applicant.
-- skills:  scores = { "scores": { "<criterion key>": 1..5 }, "fails": ["<fail key>", ...] }
-- culture: scores = { "answers": { "<question no>": "note" }, "feedback": "...", "reaction": "..." }
create table applicant_scorecards (
  id             bigint generated always as identity primary key,
  applicant_id   bigint not null references applicants (id) on delete cascade,
  kind           text not null,
  scores         jsonb not null default '{}'::jsonb,
  total          integer,
  recommendation text,
  reviewer_id    bigint references users (id) on delete set null,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint applicant_scorecards_kind_valid check (kind in ('skills', 'culture')),
  constraint applicant_scorecards_recommendation_valid check (recommendation is null or recommendation in ('advance', 'hold', 'reject')),
  constraint applicant_scorecards_unique unique (applicant_id, kind)
);

-- The offer checklist: `items` is { "<item key>": true }.
create table offers (
  id           bigint generated always as identity primary key,
  applicant_id bigint not null unique references applicants (id) on delete cascade,
  items        jsonb not null default '{}'::jsonb,
  start_date   date,
  status       text not null default 'draft',
  updated_by   bigint references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint offers_status_valid check (status in ('draft', 'made', 'accepted', 'declined'))
);

-- Attempts on the public forms, for the per-address and per-email limits. Only a keyed hash of the address is kept.
create table public_form_attempts (
  id       bigint generated always as identity primary key,
  kind     text not null,
  ip_hash  text not null,
  email    text,
  accepted boolean not null default false,
  at       timestamptz not null default now(),
  constraint public_form_attempts_kind_valid check (kind in ('apply', 'survey'))
);
create index public_form_attempts_ip_idx on public_form_attempts (kind, ip_hash, at);
create index public_form_attempts_email_idx on public_form_attempts (kind, email, at);

-- ---------- bootcamp and training (chapter 09) ----------

-- `survey_buckets` is the manager's sorting of the day-8 survey:
-- [{ "bucket": "pattern" | "single" | "praise", "point": "...", "action": "..." }].
create table cohorts (
  id             bigint generated always as identity primary key,
  name           text not null,
  start_date     date not null,
  track          text not null default 'setter',
  manager_id     bigint references users (id) on delete set null,
  survey_buckets jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now(),
  constraint cohorts_track_valid check (track in ('setter', 'closer'))
);
create index cohorts_manager_idx on cohorts (manager_id, start_date desc);

create table cohort_members (
  id                bigint generated always as identity primary key,
  cohort_id         bigint not null references cohorts (id) on delete cascade,
  user_id           bigint not null references users (id) on delete cascade,
  status            text not null default 'active',
  -- The private survey link: only the token's hash is stored.
  survey_token_hash text,
  joined_at         timestamptz not null default now(),
  constraint cohort_members_status_valid check (status in ('active', 'graduated', 'extended', 'left')),
  constraint cohort_members_unique unique (cohort_id, user_id)
);
create index cohort_members_user_idx on cohort_members (user_id);
create unique index cohort_members_token_idx on cohort_members (survey_token_hash) where survey_token_hash is not null;

create table bootcamp_days (
  id                bigint generated always as identity primary key,
  member_id         bigint not null references cohort_members (id) on delete cascade,
  day_number        integer not null,
  attended          boolean,
  script_readings   integer not null default 0,
  one_to_one_start  boolean not null default false,
  one_to_one_middle boolean not null default false,
  one_to_one_end    boolean not null default false,
  exit_check_passed boolean,
  notes             text,
  updated_by        bigint references users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  constraint bootcamp_days_day_valid check (day_number between 0 and 30),
  constraint bootcamp_days_readings_valid check (script_readings between 0 and 500),
  constraint bootcamp_days_unique unique (member_id, day_number)
);

-- `results` is { "lines": { "<line key>": "pass" | "fail" }, "objections": ["name", ...] }.
create table graduation_tests (
  id            bigint generated always as identity primary key,
  member_id     bigint not null references cohort_members (id) on delete cascade,
  attempt       integer not null,
  results       jsonb not null default '{}'::jsonb,
  passed        boolean not null,
  assessor_id   bigint references users (id) on delete set null,
  test_date     date not null,
  practise_item text,
  retest_date   date,
  created_at    timestamptz not null default now(),
  constraint graduation_tests_attempt_valid check (attempt >= 1),
  constraint graduation_tests_unique unique (member_id, attempt)
);

create table cohort_surveys (
  id           bigint generated always as identity primary key,
  member_id    bigint not null unique references cohort_members (id) on delete cascade,
  answer_1     text not null default '',
  answer_2     text not null default '',
  answer_3     text not null default '',
  answer_4     text not null default '',
  answer_5     text not null default '',
  submitted_at timestamptz not null default now()
);

-- The two-week coaching plan. `targets` is { "<row key>": { "w1_target", "w1_actual", "w2_target", "w2_actual" } };
-- `commitments` is { "script_readings", "role_plays" }; `check_ins` is
-- { "week1": { "date", "on_track", "note" }, "week2": { "date", "targets_met" } }.
create table coaching_plans (
  id               bigint generated always as identity primary key,
  rep_id           bigint not null references users (id) on delete cascade,
  manager_id       bigint references users (id) on delete set null,
  start_date       date not null,
  end_date         date not null,
  window_day       integer,
  window_days      integer,
  missed           text,
  required         text,
  actual_last_week text,
  behaviour        text not null,
  evidence         text,
  targets          jsonb not null default '{}'::jsonb,
  commitments      jsonb not null default '{}'::jsonb,
  check_ins        jsonb not null default '{}'::jsonb,
  outcome          text,
  extended_to      date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint coaching_plans_outcome_valid check (outcome is null or outcome in ('met', 'extended', 'not_met'))
);
create index coaching_plans_rep_idx on coaching_plans (rep_id, start_date desc);

-- The promotion checklist for one rep and one quarter. `results` is
-- { "criteria": { "<key>": { "m1", "m2", "m3", "met" } }, "values": [{ "name", "example", "met" }] }.
create table promotion_reviews (
  id           bigint generated always as identity primary key,
  rep_id       bigint not null references users (id) on delete cascade,
  quarter      text not null,
  results      jsonb not null default '{}'::jsonb,
  eligible     boolean not null default false,
  reviewer_id  bigint references users (id) on delete set null,
  review_date  date not null,
  missed       text,
  restart_from date,
  told_on      date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint promotion_reviews_quarter_valid check (quarter ~ '^\d{4}-Q[1-4]$'),
  constraint promotion_reviews_unique unique (rep_id, quarter)
);

-- ---------- pay and career ladder (chapter 08, top management only) ----------

-- A saved calculator run. `inputs` is what was typed; `results` is worked out again on the server when saved.
create table pay_plans (
  id         bigint generated always as identity primary key,
  name       text not null,
  inputs     jsonb not null default '{}'::jsonb,
  results    jsonb not null default '{}'::jsonb,
  created_by bigint references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The career ladder. No step is inserted here: top management starts from the playbook's six
-- titles on the ladder page, with every threshold empty.
create table ladder_steps (
  id              bigint generated always as identity primary key,
  position        integer not null unique,
  title           text not null,
  -- Which lifetime count the threshold is read against: sales from own appointments, or closed sales.
  track           text not null default 'setter',
  how_reached     text,
  threshold       integer,
  perk            text,
  pay_change_note text,
  updated_at      timestamptz not null default now(),
  constraint ladder_steps_track_valid check (track in ('setter', 'closer')),
  constraint ladder_steps_threshold_valid check (threshold is null or threshold >= 0)
);

-- ---------- settings ----------
-- Only two carry a figure, and both are the source team's (labelled so on the settings screens):
-- one year of selling experience (chapter 07) and 25 script readings a day (chapter 09).
insert into settings (key, value) values
  ('hiring.public_form_enabled', 'false'),
  ('hiring.page.vision', ''),
  ('hiring.page.who_for', ''),
  ('hiring.page.expectations', ''),
  ('hiring.page.pay_summary', ''),
  ('hiring.page.location', ''),
  ('hiring.skills_pass_mark', ''),           -- no source figure: "set the pass mark from your own hires' results"
  ('hiring.min_years_experience', '1'),      -- source: at least one year of selling experience
  ('bootcamp.daily_script_readings', '25'),  -- source: 25 readings a day
  ('promotion.dial_hours_per_day', ''),      -- the playbook leaves each threshold as [TARGET]
  ('promotion.closed_sets_per_month', ''),
  ('promotion.show_rate', ''),
  ('promotion.close_rate_on_sets', ''),
  ('ladder.checks', '')
on conflict (key) do nothing;
