import { Md } from '@/components/Md';
import { extractSection } from '@/lib/content';
import { chapter09 } from '@/lib/training-data';

/** The playbook's own reminder that eligibility is not a guarantee (chapter 09), shown wherever a promotion result is. */
export function EligibilityReminder() {
  const text = extractSection(chapter09(), 'Eligibility is not a guarantee');
  if (!text) return null;
  return (
    <div className="notice notice-warn" data-testid="not-a-guarantee">
      <Md text={text} inline={false} className="prose" />
    </div>
  );
}
