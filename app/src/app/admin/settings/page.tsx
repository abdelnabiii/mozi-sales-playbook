import { Button } from '@/components/Button';
import { CopyField } from '@/components/CopyField';
import { PageHeader } from '@/components/PageHeader';
import { ActionForm } from '@/components/ActionForm';
import { requireRole } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';
import { INTAKE_LIMIT_DEFAULTS, parseIntakeLimits } from '@/lib/rate-limits';
import { getOrigin } from '@/lib/request';
import {
  getAllSettings,
  INTAKE_PATH,
  PLACEHOLDER_HELP,
  PLACEHOLDER_KEYS,
  parsePlaceholders,
  SETTING_DEFAULTS,
} from '@/lib/settings';
import { AdminTabs } from '../AdminTabs';
import type { CloserRuleField, RulesValues } from './SettingsForms';
import { CloserRulesForm, PlaceholdersForm, RulesForm } from './SettingsForms';
import { regenerateIntakeTokenAction, saveIntakeLimitsAction } from './actions';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  await requireRole('exec');
  const [raw, origin] = await Promise.all([getAllSettings(), getOrigin()]);
  const placeholderValues = parsePlaceholders(raw);
  const stored = (key: keyof typeof SETTING_DEFAULTS) => raw[key] ?? SETTING_DEFAULTS[key].value;

  const values: RulesValues = {
    callsPerDay: stored('cadence.calls_per_day'),
    emailDays: stored('cadence.email_days'),
    textDays: stored('cadence.text_days'),
    textOnOptIn: stored('cadence.text_on_opt_in') === 'true',
    bookingMaxDays: stored('booking_max_days'),
    conversationMinSeconds: stored('conversation_min_seconds'),
    pipelineDays: stored('pipeline_days'),
    timezone: stored('timezone'),
  };
  const defaults: RulesValues = {
    callsPerDay: SETTING_DEFAULTS['cadence.calls_per_day'].value,
    emailDays: SETTING_DEFAULTS['cadence.email_days'].value,
    textDays: SETTING_DEFAULTS['cadence.text_days'].value,
    textOnOptIn: SETTING_DEFAULTS['cadence.text_on_opt_in'].value === 'true',
    bookingMaxDays: SETTING_DEFAULTS.booking_max_days.value,
    conversationMinSeconds: SETTING_DEFAULTS.conversation_min_seconds.value,
    pipelineDays: SETTING_DEFAULTS.pipeline_days.value,
    timezone: SETTING_DEFAULTS.timezone.value,
  };
  const token = raw.intake_token ?? '';
  const limits = parseIntakeLimits(raw);

  const closerField = (key: keyof typeof SETTING_DEFAULTS, label: string, max: number, note?: string): CloserRuleField => ({
    key,
    label,
    max,
    note,
    value: stored(key),
    defaultValue: SETTING_DEFAULTS[key].value,
    sourceFigure: SETTING_DEFAULTS[key].sourceFigure,
  });
  const closerGroups = [
    {
      title: 'Priority list and calendar',
      fields: [
        closerField('reengage_after_days', 'Re-engagement starts after (days since the last call)', 365, 'The source says "more than two weeks", so a pipeline buyer enters the sequence on day 15.'),
        closerField('closer_max_scheduled_per_day', 'Cap on scheduled calls a day', 200, 'The closer list warns when a day is above this.'),
      ],
    },
    {
      title: 'Confirmation timeline',
      fields: [
        closerField('confirm_no_reply_hours', 'T5: hours after booking with no reply', 168),
        closerField('confirm_request_hours_before', 'T6: hours before the call, still unconfirmed', 168),
        closerField('confirm_cancel_hours_before', 'T7: hours before the call, cancel and rebook', 168),
        closerField('confirm_reminder_hours_before', 'T10: hours before the call, short reminder', 24),
      ],
    },
    {
      title: 'No-shows, nurture and re-engagement',
      fields: [
        closerField('noshow_daily_days', 'No-show: days of one call and one text a day', 60, 'Week 1.'),
        closerField('noshow_direct_days', 'No-show: days of direct requests before re-engagement', 120, 'Two weeks.'),
        closerField('noshow_week2_contacts', 'No-show: contacts in the lighter second period', 60, 'The source says only "lighter".'),
        closerField('nurture_proof_days_before', 'Nurture step 3: days before the next meeting', 30, 'The source says "3 days out"; read here as before the next meeting, which is not confirmed.'),
        closerField('reengage_interval_days', 'Days between re-engagement steps', 365, 'When empty, the next step is offered as soon as the previous one is marked sent.'),
      ],
    },
  ];

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your team's details and the numbers the app works to. Every default marked as the source team's figure comes from the playbook; replace it once you have your own data."
      />
      <AdminTabs current="settings" />

      <h2>Placeholders</h2>
      <p className="muted">
        These fill the bracketed placeholders in playbook scripts and templates. An empty one stays visible in
        brackets, highlighted, wherever it is used.
      </p>
      <PlaceholdersForm
        items={PLACEHOLDER_KEYS.map((key) => ({
          key,
          field: `ph_${key.replace(/ /g, '_')}`,
          help: PLACEHOLDER_HELP[key],
          value: placeholderValues[key],
        }))}
      />

      <h2 className="section-title">Rules</h2>
      <RulesForm values={values} defaults={defaults} />

      <h2 className="section-title">Closer rules</h2>
      <p className="muted">The timings behind the closer list and its message sequences (playbook chapter 06).</p>
      <CloserRulesForm groups={closerGroups} />

      <h2 className="section-title">Lead intake</h2>
      <p className="muted">
        A lead form or advertising tool posts new leads to this address. The token is the password for it: keep it
        private, and regenerate it if it leaks. After regenerating, anything using the old address stops working.
      </p>
      <div className="form form-wide">
        <CopyField id="intake-url" label="Intake URL" value={`${origin}${INTAKE_PATH}?token=${token}`} />
        <CopyField id="intake-token" label="Token" value={token} />
        <form action={regenerateIntakeTokenAction}>
          <Button variant="danger">Regenerate token</Button>
        </form>
      </div>

      <h3>Intake limit</h3>
      <p className="muted" data-testid="intake-limits">
        Calls are limited for each token and client address together. Over the limit the endpoint answers 429 with a Retry-After header. In force now:{' '}
        {limits.perMinute} a minute and {limits.perHour} an hour.
      </p>
      <ActionForm action={saveIntakeLimitsAction} submitLabel="Save intake limits" name="intake-limits">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="intake_limit_per_minute">Intake calls allowed in one minute</label>
            <input id="intake_limit_per_minute" name="intake_limit_per_minute" className="small-input" inputMode="numeric" maxLength={6} defaultValue={raw['intake.limit_per_minute'] ?? ''} />
            <p className="field-hint">
              Empty means {INTAKE_LIMIT_DEFAULTS.perMinute}. <span className="app-figure">{"this app's own default, not the source's"}</span>
            </p>
          </div>
          <div className="field">
            <label htmlFor="intake_limit_per_hour">Intake calls allowed in one hour</label>
            <input id="intake_limit_per_hour" name="intake_limit_per_hour" className="small-input" inputMode="numeric" maxLength={6} defaultValue={raw['intake.limit_per_hour'] ?? ''} />
            <p className="field-hint">
              Empty means {INTAKE_LIMIT_DEFAULTS.perHour}. <span className="app-figure">{"this app's own default, not the source's"}</span>
            </p>
          </div>
        </div>
      </ActionForm>

      <h2 className="section-title">Email</h2>
      <p data-testid="email-configured">
        Email sending configured: <strong>{emailConfigured() ? 'yes' : 'no'}</strong>
      </p>
      <p className="muted">
        Email is optional. It is switched on by setting the RESEND_API_KEY and EMAIL_FROM environment variables on the server; neither is shown or stored
        here. When it is on, invite links, password reset links and bootcamp survey links are emailed as well as shown to copy. When it is off, or a
        message cannot be sent, the link is still shown to copy.
      </p>
    </>
  );
}
