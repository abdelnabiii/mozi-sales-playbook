'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { saveCallNoteAction } from '@/lib/call-note-actions';
import type { CallNoteValues } from '@/lib/call-notes';
import { CALL_NOTE_LINES } from '@/lib/call-notes';

/**
 * The six-line call note. Saves through saveCallNoteAction, which checks that
 * the signed-in person may see the lead.
 *
 * - `leadId`: the lead the note is about.
 * - `appointmentId`: set on an appointment page to tie the note to that call.
 * - `note`: pass an existing note (with its id) to edit it instead of adding one.
 * - `idPrefix`: needed only when two of these forms are on one page.
 *
 * What goes on each line is in playbook chapter 06, "The six-line note"; show
 * it beside the form with <ScriptPanel chapter="06" heading="The six-line note" />.
 */
export function CallNoteForm({
  leadId,
  appointmentId = null,
  note,
  idPrefix = 'note',
  submitLabel,
}: {
  leadId: number;
  appointmentId?: number | null;
  /** Without an id the values only prefill a new note. */
  note?: { id?: number | null } & CallNoteValues;
  idPrefix?: string;
  submitLabel?: string;
}) {
  const [state, action] = useActionState(saveCallNoteAction, initialState);
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide call-note-form">
      <FormMessage state={state} />
      <input type="hidden" name="leadId" value={leadId} />
      <input type="hidden" name="appointmentId" value={appointmentId ?? ''} />
      <input type="hidden" name="noteId" value={note?.id ?? ''} />
      {CALL_NOTE_LINES.map((line, index) => {
        const id = `${idPrefix}-${line.name}`;
        return (
          <div key={line.name} className={errors[line.name] ? 'field field-invalid' : 'field'}>
            <label htmlFor={id}>
              {index + 1}. {line.label}
            </label>
            <textarea id={id} name={line.name} rows={2} maxLength={1000} defaultValue={note?.[line.name] ?? ''} />
            {errors[line.name] ? (
              <p className="field-error" role="alert">
                {errors[line.name]}
              </p>
            ) : null}
          </div>
        );
      })}
      <p className="field-hint">One line each. Where something is not known yet, write &quot;not established&quot;.</p>
      <div>
        <SubmitButton>{submitLabel ?? (note?.id ? 'Update note' : 'Save call note')}</SubmitButton>
      </div>
    </form>
  );
}
