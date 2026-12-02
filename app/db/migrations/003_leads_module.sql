-- Leads module: tier values, de-duplication and queue indexes.

-- Tier is the lead grade: 1, 2 or 3, or empty.
update leads set tier = null where tier is not null and tier not in ('1', '2', '3');
alter table leads add constraint leads_tier_valid check (tier is null or tier in ('1', '2', '3'));

-- Duplicates are found by phone with spaces and punctuation removed (normalisePhone in src/lib/leads.ts).
create index leads_phone_digits_idx on leads (regexp_replace(phone, '[^0-9]', '', 'g')) where phone is not null;

-- The setter queue and "take next lead" read open leads oldest first.
create index leads_queue_idx on leads (setter_id, coalesce(opted_in_at, created_at))
  where status in ('new', 'working') and not do_not_contact;
create index leads_source_idx on leads (source);

-- "Has this message been sent to this lead?"
create index message_log_lead_key_idx on message_log (lead_id, template_key);

-- Counters for the day: attempts by person, sets by setter.
create index appointments_setter_booked_idx on appointments (setter_id, booked_at desc);
