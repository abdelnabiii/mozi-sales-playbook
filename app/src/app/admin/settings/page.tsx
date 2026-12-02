import { Button } from '@/components/Button';
import { CopyField } from '@/components/CopyField';
import { PageHeader } from '@/components/PageHeader';
import { requireRole } from '@/lib/auth';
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
import type { RulesValues } from './SettingsForms';
import { PlaceholdersForm, RulesForm } from './SettingsForms';
import { regenerateIntakeTokenAction } from './actions';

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
    </>
  );
}
