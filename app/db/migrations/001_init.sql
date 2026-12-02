-- Stage 1 schema. Never edit this file once applied; add a new migration.

create table users (
  id            bigint generated always as identity primary key,
  email         text not null,
  name          text not null,
  password_hash text not null,
  roles         text[] not null,
  manager_id    bigint references users (id) on delete set null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  constraint users_email_unique unique (email),
  constraint users_email_lower check (email = lower(email)),
  constraint users_roles_valid check (
    roles <@ array['setter', 'closer', 'manager', 'exec']::text[] and cardinality(roles) >= 1
  ),
  constraint users_not_own_manager check (manager_id is null or manager_id <> id)
);
create index users_manager_idx on users (manager_id);
create index users_roles_idx on users using gin (roles);

create table sessions (
  id         bigint generated always as identity primary key,
  user_id    bigint not null references users (id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint sessions_token_unique unique (token_hash)
);
create index sessions_user_idx on sessions (user_id);
create index sessions_expires_idx on sessions (expires_at);

create table invites (
  id          bigint generated always as identity primary key,
  email       text not null,
  name        text not null,
  roles       text[] not null,
  manager_id  bigint references users (id) on delete set null,
  token_hash  text not null,
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  created_by  bigint references users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint invites_token_unique unique (token_hash),
  constraint invites_email_lower check (email = lower(email)),
  constraint invites_roles_valid check (
    roles <@ array['setter', 'closer', 'manager', 'exec']::text[] and cardinality(roles) >= 1
  )
);
create index invites_email_idx on invites (email);

-- Failed and successful sign-in attempts, used only to rate-limit sign-in per email.
create table login_attempts (
  id        bigint generated always as identity primary key,
  email     text not null,
  succeeded boolean not null,
  at        timestamptz not null default now()
);
create index login_attempts_email_at_idx on login_attempts (email, at desc);

create table settings (
  key        text primary key,
  value      text not null default '',
  updated_at timestamptz not null default now()
);

create table leads (
  id                  bigint generated always as identity primary key,
  name                text not null,
  email               text,
  phone               text,
  company             text,
  source              text not null default 'opt_in',
  source_detail       text,
  tier                text,
  status              text not null default 'new',
  setter_id           bigint references users (id) on delete set null,
  closer_id           bigint references users (id) on delete set null,
  referred_by_lead_id bigint references leads (id) on delete set null,
  opted_in_at         timestamptz,
  do_not_contact      boolean not null default false,
  notes               text,
  created_by          bigint references users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint leads_source_valid check (source in ('opt_in', 'cold_list', 'referral', 'walk_in', 'import')),
  constraint leads_status_valid check (
    status in ('new', 'working', 'set', 'won', 'lost', 'pipeline', 'unqualified', 'opted_out')
  )
);
create index leads_status_idx on leads (status);
create index leads_setter_idx on leads (setter_id);
create index leads_closer_idx on leads (closer_id);
create index leads_referred_by_idx on leads (referred_by_lead_id);
create index leads_created_idx on leads (created_at desc);
create index leads_email_idx on leads (lower(email));
create index leads_phone_idx on leads (phone);

create table contact_attempts (
  id               bigint generated always as identity primary key,
  lead_id          bigint not null references leads (id) on delete cascade,
  user_id          bigint references users (id) on delete set null,
  channel          text not null,
  outcome          text not null,
  duration_seconds integer,
  note             text,
  at               timestamptz not null default now(),
  constraint contact_attempts_channel_valid check (channel in ('call', 'text', 'email')),
  constraint contact_attempts_outcome_valid check (
    outcome in ('no_answer', 'connected', 'conversation', 'wrong_number', 'opted_out', 'sent')
  ),
  constraint contact_attempts_duration_valid check (duration_seconds is null or duration_seconds >= 0)
);
create index contact_attempts_lead_idx on contact_attempts (lead_id, at desc);
create index contact_attempts_user_idx on contact_attempts (user_id, at desc);

create table qualifications (
  lead_id      bigint primary key references leads (id) on delete cascade,
  budget       text not null default 'unknown',
  authority    text not null default 'unknown',
  need         text not null default 'unknown',
  timing       text not null default 'unknown',
  deal_breaker text,
  notes        text,
  user_id      bigint references users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  constraint qualifications_budget_valid check (budget in ('yes', 'no', 'unknown')),
  constraint qualifications_authority_valid check (authority in ('yes', 'no', 'unknown')),
  constraint qualifications_need_valid check (need in ('yes', 'no', 'unknown')),
  constraint qualifications_timing_valid check (timing in ('yes', 'no', 'unknown'))
);

create table appointments (
  id                        bigint generated always as identity primary key,
  lead_id                   bigint not null references leads (id) on delete cascade,
  setter_id                 bigint references users (id) on delete set null,
  closer_id                 bigint references users (id) on delete set null,
  kind                      text not null default 'first',
  booked_by                 text not null default 'setter',
  scheduled_at              timestamptz not null,
  booked_at                 timestamptz not null default now(),
  confirmed_at              timestamptz,
  decision_makers_confirmed boolean not null default false,
  status                    text not null default 'scheduled',
  outcome                   text,
  offer_made                boolean,
  recording_url             text,
  created_at                timestamptz not null default now(),
  constraint appointments_kind_valid check (kind in ('first', 'follow_up')),
  constraint appointments_booked_by_valid check (booked_by in ('setter', 'buyer', 'closer')),
  constraint appointments_status_valid check (status in ('scheduled', 'held', 'no_show', 'cancelled')),
  constraint appointments_outcome_valid check (
    outcome is null or outcome in ('closed', 'next_meeting', 'pipeline', 'opted_out')
  )
);
create index appointments_lead_idx on appointments (lead_id);
create index appointments_closer_idx on appointments (closer_id, scheduled_at);
create index appointments_setter_idx on appointments (setter_id, scheduled_at);
create index appointments_scheduled_idx on appointments (scheduled_at);
create index appointments_status_idx on appointments (status);

create table call_notes (
  id             bigint generated always as identity primary key,
  lead_id        bigint not null references leads (id) on delete cascade,
  appointment_id bigint references appointments (id) on delete set null,
  author_id      bigint references users (id) on delete set null,
  situation      text,
  goal           text,
  obstacle       text,
  objections     text,
  next_step      text,
  approach       text,
  created_at     timestamptz not null default now()
);
create index call_notes_lead_idx on call_notes (lead_id, created_at desc);
create index call_notes_appointment_idx on call_notes (appointment_id);

create table sales (
  id             bigint generated always as identity primary key,
  lead_id        bigint not null references leads (id) on delete cascade,
  appointment_id bigint references appointments (id) on delete set null,
  closer_id      bigint references users (id) on delete set null,
  setter_id      bigint references users (id) on delete set null,
  amount         numeric(12, 2) not null,
  self_generated boolean not null default false,
  closed_at      timestamptz not null default now(),
  constraint sales_amount_valid check (amount >= 0)
);
create index sales_lead_idx on sales (lead_id);
create index sales_closer_idx on sales (closer_id, closed_at desc);
create index sales_setter_idx on sales (setter_id, closed_at desc);
create index sales_closed_idx on sales (closed_at desc);

create table referral_asks (
  id               bigint generated always as identity primary key,
  customer_lead_id bigint not null references leads (id) on delete cascade,
  closer_id        bigint references users (id) on delete set null,
  on_call          boolean not null default false,
  asked_at         timestamptz not null default now(),
  names_received   integer not null default 0,
  constraint referral_asks_names_valid check (names_received >= 0)
);
create index referral_asks_customer_idx on referral_asks (customer_lead_id);
create index referral_asks_closer_idx on referral_asks (closer_id, asked_at desc);

create table message_log (
  id             bigint generated always as identity primary key,
  lead_id        bigint not null references leads (id) on delete cascade,
  appointment_id bigint references appointments (id) on delete set null,
  user_id        bigint references users (id) on delete set null,
  template_key   text not null,
  sent_at        timestamptz not null default now()
);
create index message_log_lead_idx on message_log (lead_id, sent_at desc);
create index message_log_appointment_idx on message_log (appointment_id);

create table daily_checklists (
  user_id     bigint not null references users (id) on delete cascade,
  day         date not null,
  study       boolean not null default false,
  role_play   boolean not null default false,
  call_review boolean not null default false,
  exercise    boolean not null default false,
  dial_block  boolean not null default false,
  primary key (user_id, day)
);

create table eod_reports (
  id                 bigint generated always as identity primary key,
  user_id            bigint not null references users (id) on delete cascade,
  day                date not null,
  calls_scheduled    integer not null default 0,
  calls_held         integer not null default 0,
  sets_made          integer not null default 0,
  shows              integer not null default 0,
  closes             integer not null default 0,
  referrals_asked    integer not null default 0,
  referrals_received integer not null default 0,
  notes_updated      boolean not null default false,
  messages_cleared   boolean not null default false,
  hardest_call_url   text,
  blockers           text,
  submitted_at       timestamptz not null default now(),
  constraint eod_reports_user_day_unique unique (user_id, day),
  constraint eod_reports_counts_valid check (
    calls_scheduled >= 0 and calls_held >= 0 and sets_made >= 0 and shows >= 0
    and closes >= 0 and referrals_asked >= 0 and referrals_received >= 0
  )
);
create index eod_reports_day_idx on eod_reports (day);
