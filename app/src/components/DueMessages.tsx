import { MarkSequenceSentForm } from '@/components/SequenceForms';
import type { PlaceholderValues } from '@/lib/content';
import type { SequenceStatus } from '@/lib/sequences';
import { getMessageTemplate } from '@/lib/templates';

/**
 * The closer's due message steps for one lead: the template for each, cut from the
 * playbook, with a button to mark it sent. `canMark` is false for someone who only reads.
 */
export async function DueMessages({
  leadId,
  status,
  values,
  canMark = true,
}: {
  leadId: number;
  status: SequenceStatus;
  values: PlaceholderValues;
  canMark?: boolean;
}) {
  const cards = await Promise.all(status.due.map(async (step) => ({ step, template: await getMessageTemplate(step.key, values) })));
  return (
    <div data-testid="due-messages">
      {status.callNow ? (
        <p className="notice notice-warn" role="status" data-due="call">
          <strong>Call now.</strong> Double dial, and try to hold the meeting now or later today. If nobody answers, log the attempt and the first text follows.
        </p>
      ) : null}
      {cards.map(({ step, template }) => (
        <div key={step.key} className="message-card" data-template={step.key}>
          <h3>{step.label}</h3>
          <p className="muted">
            {step.when}.{step.callFirst ? ' Double dial first; the text goes only if the calls are not answered.' : ''}
            {step.cancelSlot ? ' After sending, mark the appointment cancelled to release the slot.' : ''}
          </p>
          {template ? (
            <div className="prose" dangerouslySetInnerHTML={{ __html: template.html }} />
          ) : (
            <p className="muted">The playbook has no wording for this message. Write your own, send it, then mark it as sent.</p>
          )}
          {canMark ? <MarkSequenceSentForm leadId={leadId} templateKey={step.key} label={step.label} caution={template?.caution} /> : null}
        </div>
      ))}
      {status.due.length === 0 && !status.callNow ? (
        <p className="muted" data-due="none">
          {status.note ? `${status.note}.` : 'No message is due now.'}
        </p>
      ) : status.note ? (
        <p className="muted">{status.note}.</p>
      ) : null}
    </div>
  );
}
