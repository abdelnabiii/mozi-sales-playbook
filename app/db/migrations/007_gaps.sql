-- Stage 4: closing known gaps. Additive only: new tables, new nullable or defaulted columns,
-- new settings, and one check constraint widened. Safe on a live database with 001 to 006 applied.

-- ---------- audit log ----------
-- Every correction of a recorded fact: who, when, which record, what it was, what it became, and why.
create table audit_log (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  actor_id  bigint references users (id) on delete set null,
  entity    text not null,
  entity_id bigint not null,
  action    text not null,
  before    jsonb,
  after     jsonb,
  reason    text,
  constraint audit_log_entity_valid check (entity in ('appointment', 'lead', 'user'))
);
create index audit_log_entity_idx on audit_log (entity, entity_id, at desc);
create index audit_log_at_idx on audit_log (at desc);

-- ---------- leads: test records and the status held before an opt-out ----------
alter table leads add column is_test boolean not null default false;
-- Written when the lead opts out, so a reversal can put the lead back where it was.
alter table leads add column status_before_opt_out text;
create index leads_test_idx on leads (id) where is_test;

-- ---------- appointments: when the status was first recorded, and which call booked a follow-up ----------
-- The closer's 24 hours for correcting a call count from the first recording, not from a later correction.
alter table appointments add column status_at timestamptz;
-- The held call whose "next meeting" outcome created this follow-up.
alter table appointments add column created_from_id bigint references appointments (id) on delete set null;
create index appointments_created_from_idx on appointments (created_from_id) where created_from_id is not null;

-- ---------- end-of-day report: dial time and the four outcome tags ----------
-- All nullable: reports submitted before this migration have no value for them.
alter table eod_reports add column dial_minutes integer;
alter table eod_reports add column outcome_closed integer;
alter table eod_reports add column outcome_next_meeting integer;
alter table eod_reports add column outcome_pipeline integer;
alter table eod_reports add column outcome_opted_out integer;
alter table eod_reports add constraint eod_reports_gaps_valid check (
  (dial_minutes is null or (dial_minutes >= 0 and dial_minutes <= 1440))
  and (outcome_closed is null or outcome_closed >= 0)
  and (outcome_next_meeting is null or outcome_next_meeting >= 0)
  and (outcome_pipeline is null or outcome_pipeline >= 0)
  and (outcome_opted_out is null or outcome_opted_out >= 0)
);

-- ---------- ramp caps: a manager's override for one rep and one day ----------
create table ramp_cap_overrides (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references users (id) on delete cascade,
  day        date not null,
  granted_by bigint references users (id) on delete set null,
  reason     text,
  created_at timestamptz not null default now(),
  constraint ramp_cap_overrides_unique unique (user_id, day)
);

-- ---------- sign-in limit per email and client address ----------
-- Only a keyed hash of the address is kept. Rows written before this migration have none.
alter table login_attempts add column ip_hash text;
create index login_attempts_email_ip_idx on login_attempts (email, ip_hash, at desc);

-- ---------- intake limit ----------
-- The intake endpoint records its calls in the same table as the public forms. For kind 'intake'
-- the ip_hash column holds a keyed hash of the token and the client address together.
alter table public_form_attempts drop constraint public_form_attempts_kind_valid;
alter table public_form_attempts add constraint public_form_attempts_kind_valid check (kind in ('apply', 'survey', 'intake'));

-- ---------- settings ----------
-- None of these has a figure in the source. An empty value means "use the app's own default",
-- which every screen that shows it labels as the app's own.
insert into settings (key, value) values
  ('closer_pool_enabled', 'true'),           -- a manager can switch the closer lead pool off
  ('closer_pool_idle_hours', ''),            -- hours without setter activity before a closer may take a lead; app default 24
  ('ramp.enforce_caps', 'true'),             -- the ramp gate caps are enforced for reps with an active ramp record
  ('intake.limit_per_minute', ''),           -- intake calls per token and client address in one minute; app default 60
  ('intake.limit_per_hour', '')              -- intake calls per token and client address in one hour; app default 600
on conflict (key) do nothing;
-- The key that signs the public form token is not inserted here: the app generates it on first use
-- under settings key 'secret.form_token_key', which no settings screen reads or writes.
