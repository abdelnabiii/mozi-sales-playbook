-- Stage 2: manager tools and dashboards.

-- The team's own target for a funnel metric. No row, or a null value, means "no target set":
-- the playbook leaves every target as [TARGET], so nothing is seeded here.
create table targets (
  id         bigint generated always as identity primary key,
  metric     text not null,
  scope      text not null default 'team',
  period     text not null default 'any',
  value      numeric(12, 2),
  updated_by bigint references users (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint targets_scope_valid check (scope in ('team', 'setter', 'closer')),
  constraint targets_period_valid check (period in ('any', 'day', 'week', 'month')),
  constraint targets_value_valid check (value is null or value >= 0),
  constraint targets_unique unique (metric, scope, period)
);

-- "Your figure" beside each row of the master benchmark table (chapter 11). The source team's
-- figure and its context are read from the playbook at request time and are not copied here.
create table benchmarks_own (
  row_key    text primary key,
  value      text not null default '',
  updated_by bigint references users (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- A call review scored by script stage. `scores` is { "<criterion key>": "met" | "partly" | "not_met" }.
create table scorecards (
  id             bigint generated always as identity primary key,
  appointment_id bigint references appointments (id) on delete set null,
  recording_url  text,
  rep_id         bigint not null references users (id) on delete cascade,
  reviewer_id    bigint references users (id) on delete set null,
  scores         jsonb not null default '{}'::jsonb,
  weakest_stage  text,
  behaviour      text,
  notes          text,
  created_at     timestamptz not null default now()
);
create index scorecards_rep_idx on scorecards (rep_id, created_at desc);
create index scorecards_appointment_idx on scorecards (appointment_id);
create index scorecards_recording_idx on scorecards (recording_url);

-- The weekly one-to-one (chapter 10 template). `action_items` is [{ "owner": "rep" | "manager", "action": "...", "due": "YYYY-MM-DD" }].
create table one_to_ones (
  id                bigint generated always as identity primary key,
  rep_id            bigint not null references users (id) on delete cascade,
  manager_id        bigint references users (id) on delete set null,
  meeting_date      date not null,
  -- Part A: the rep's preparation.
  personal_note     text,
  last_focus_result text,
  rep_calls         text,
  rep_prepared_at   timestamptz,
  -- Parts B and C: the manager.
  data_notes        text,
  focus_metric      text,
  focus_behaviour   text,
  done_looks_like   text,
  expected_result   text,
  action_items      jsonb not null default '[]'::jsonb,
  status            text not null default 'scheduled',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint one_to_ones_status_valid check (status in ('scheduled', 'completed'))
);
create index one_to_ones_rep_idx on one_to_ones (rep_id, meeting_date desc);
create index one_to_ones_manager_idx on one_to_ones (manager_id, meeting_date desc);

-- The daily huddle run sheet. `shout_outs` is [{ "who": "...", "behaviour": "..." }];
-- `attendance` is [{ "user_id": 1, "present": true, "reason": "..." }].
create table huddles (
  id              bigint generated always as identity primary key,
  day             date not null,
  team            text not null default 'all',
  manager_id      bigint not null references users (id) on delete cascade,
  theme           text,
  shout_outs      jsonb not null default '[]'::jsonb,
  customer_result text,
  training_focus  text,
  role_play_notes text,
  attendance      jsonb not null default '[]'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint huddles_team_valid check (team in ('all', 'setters', 'closers')),
  constraint huddles_unique unique (day, team, manager_id)
);
create index huddles_manager_idx on huddles (manager_id, day desc);

-- Ramp gates a manager has marked cleared (chapter 09). No row means the gate is not cleared.
create table ramp_status (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references users (id) on delete cascade,
  track      text not null,
  gate       text not null,
  status     text not null default 'cleared',
  cleared_at timestamptz,
  cleared_by bigint references users (id) on delete set null,
  note       text,
  constraint ramp_status_track_valid check (track in ('setter', 'closer')),
  constraint ramp_status_status_valid check (status in ('in_progress', 'cleared')),
  constraint ramp_status_unique unique (user_id, track, gate)
);

-- Pipeline inspection: the three questions for one stalled deal, with an owner and a due date.
create table pipeline_reviews (
  id            bigint generated always as identity primary key,
  lead_id       bigint not null references leads (id) on delete cascade,
  reviewer_id   bigint references users (id) on delete set null,
  what_happened text,
  last_contact  text,
  next_step     text not null,
  owner_id      bigint references users (id) on delete set null,
  due_date      date,
  created_at    timestamptz not null default now()
);
create index pipeline_reviews_lead_idx on pipeline_reviews (lead_id, created_at desc);

-- The manager's own daily checklist: the keys of the ticked items for one manager and one day.
create table manager_checklists (
  user_id    bigint not null references users (id) on delete cascade,
  day        date not null,
  ticked     jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Dashboard queries.
create index contact_attempts_at_idx on contact_attempts (at);
create index appointments_booked_idx on appointments (booked_at);
create index appointments_held_idx on appointments (held_at) where held_at is not null;
create index appointments_recording_idx on appointments (id) where recording_url is not null;

-- Ramp gate thresholds. Each figure marked "source" is the source team's (chapter 09, "Ramp gates"
-- and "Closer ramp stages"). The ones left empty have no figure in the source.
insert into settings (key, value) values
  ('ramp.setter_gate1_connect_cap', '30'),            -- source: cap of 30 connects, read as per day
  ('ramp.setter_gate1_min_conversations', '10'),      -- source: 10 conversations from those connects
  ('ramp.setter_gate1_min_sets_week', '10'),          -- source: about 10 sets in the week
  ('ramp.setter_gate2_set_cap', '3'),                 -- source: cap of 3 sets a day
  ('ramp.setter_gate2_min_show_rate', '60'),          -- source: until show rate clears 60%
  ('ramp.setter_full_min_sets_week', '12'),           -- source: more than 12 sets a week
  ('ramp.setter_full_min_show_rate', '70'),           -- source: show rate above 70%
  ('ramp.setter_full_min_closes_week', '3'),          -- source: more than 3 closes a week from those sets
  ('ramp.setter_full_deadline_days', '60'),           -- source: within 2 months (the 60-day performance window)
  ('ramp.closer_gate1_self_set_cap', '1'),            -- source: 1 self-set a day
  ('ramp.closer_gate1_min_self_closes_week', '2'),    -- source: 2 to 3 self-set closes a week
  ('ramp.closer_gate1_weeks', '3'),                   -- source: for 3 consecutive weeks
  ('ramp.closer_min_show_rate', '60'),                -- source: 60% show rate
  ('ramp.closer_min_offer_rate', '90'),               -- source: 90% offer rate (a reading of a garbled caption)
  ('ramp.closer_min_close_rate', '30'),               -- source: close rate above 30%
  ('ramp.min_shows_for_rate', ''),                    -- no source figure: attended appointments needed before a rate counts
  ('pipeline_stalled_days', '')                       -- no source figure: days without contact before a deal is listed as stalled
on conflict (key) do nothing;
