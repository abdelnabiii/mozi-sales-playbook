import { PageHeader } from '@/components/PageHeader';
import { ScriptPanel } from '@/components/ScriptPanel';
import { requireRole } from '@/lib/auth';
import { renderMarkdown } from '@/lib/content';
import { funnelWorksheet } from '@/lib/content-tables';
import { query } from '@/lib/db';
import { RAMP_SETTINGS, RAMP_SETTING_KEYS, rampCapsEnforced } from '@/lib/ramp';
import { getAllSettings, placeholders } from '@/lib/settings';
import { TARGET_DEFS } from '@/lib/targets';
import { chapterMarkdown, STALLED_DAYS_APP_DEFAULT, targetKey } from '@/lib/team-data';
import { CompanyTabs } from '../CompanyTabs';
import type { TargetRow } from '../CompanyForms';
import { TargetsForm } from '../CompanyForms';

export const metadata = { title: 'Targets' };

export default async function TargetsPage() {
  await requireRole('exec');
  const [settings, team, saved] = await Promise.all([
    getAllSettings(),
    placeholders(),
    query<{ metric: string; scope: 'team' | 'setter' | 'closer'; period: 'any' | 'day' | 'week' | 'month'; value: string | null }>(`select metric, scope, period, value from targets`),
  ]);
  const values = new Map(saved.rows.map((row) => [targetKey(row.metric, row.scope, row.period), row.value === null ? '' : String(Number(row.value))]));
  const worksheet = funnelWorksheet(chapterMarkdown('01'));
  const inline = (text: string) => renderMarkdown(text, team).trim().replace(/^<p>/, '').replace(/<\/p>$/, '');
  const rows: (TargetRow & { onWorksheet: boolean })[] = TARGET_DEFS.map((def, i) => {
    const source = def.worksheetRow === undefined ? undefined : worksheet[def.worksheetRow];
    return {
      name: `t_${i}`,
      id: targetKey(def.metric, def.scope, def.period),
      labelHtml: source ? inline(source.stage) : inline(def.label ?? def.metric),
      sourceHtml: source ? inline(source.sourceFigure) : null,
      unit: def.unit,
      value: values.get(targetKey(def.metric, def.scope, def.period)) ?? '',
      // If the worksheet in the playbook changes shape, the row still shows, without a source figure.
      onWorksheet: source !== undefined,
    };
  });

  return (
    <>
      <PageHeader
        title="Targets"
        description="The team's own target for each funnel stage, and the thresholds the ramp gates are judged against. Nothing here has an invented default: a target is empty until you set it."
      />
      <CompanyTabs current="targets" />
      <div className="split">
        <div className="split-main">
          <TargetsForm
            worksheet={rows.filter((row) => row.onWorksheet)}
            other={rows.filter((row) => !row.onWorksheet)}
            thresholds={RAMP_SETTING_KEYS.map((key) => ({
              name: key.replace(/\./g, '_'),
              label: RAMP_SETTINGS[key].label,
              unit: RAMP_SETTINGS[key].unit,
              value: settings[key] ?? '',
              defaultValue: RAMP_SETTINGS[key].value,
              sourceFigure: RAMP_SETTINGS[key].sourceFigure,
            }))}
            stalled={{ value: settings.pipeline_stalled_days ?? '', appDefault: STALLED_DAYS_APP_DEFAULT }}
            enforceCaps={rampCapsEnforced(settings)}
          />
        </div>
        <aside className="split-side" aria-label="Playbook">
          <ScriptPanel chapter="01" heading="Funnel targets worksheet" open />
          <ScriptPanel chapter="09" heading="Ramp gates" />
          <ScriptPanel chapter="11" heading="Metrics with no benchmark in the source" />
        </aside>
      </div>
    </>
  );
}
