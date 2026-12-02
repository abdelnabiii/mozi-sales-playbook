-- Default settings. Existing keys are left alone so re-seeding a restored
-- database never overwrites a team's own values.

insert into settings (key, value) values
  -- Placeholders: empty until top management fills them in.
  ('placeholder.PRODUCT', ''),
  ('placeholder.BUYER', ''),
  ('placeholder.PRICE', ''),
  ('placeholder.RESULT', ''),
  ('placeholder.COMPANY', ''),
  ('placeholder.PROBLEM', ''),
  ('placeholder.DELIVERY LEAD', ''),
  -- Contact cadence (source team's figures): 7 call attempts over 4 days.
  ('cadence.calls_per_day', '3,2,1,1'),
  ('cadence.text_on_opt_in', 'true'),
  ('cadence.email_days', '1,3'),
  ('cadence.text_days', '1,3'),
  -- Numeric rules (source team's figures).
  ('booking_max_days', '4'),
  ('conversation_min_seconds', '180'),
  ('pipeline_days', '60'),
  ('timezone', 'UTC'),
  -- Lead intake token, generated once per database at migration time.
  ('intake_token', md5(random()::text || clock_timestamp()::text) || md5(random()::text))
on conflict (key) do nothing;
