'use client';

import { useActionState, useRef, useState } from 'react';
import { CheckField, Field } from '@/components/Field';
import { FormMessage } from '@/components/FormMessage';
import { SubmitButton } from '@/components/SubmitButton';
import { initialState } from '@/lib/action-state';
import { NO_TIER_LABEL, STATUS_LABELS, TIER_FIELD_LABEL, tierLabel, TIERS } from '@/lib/leads';
import type { LeadStatus } from '@/lib/leads';
import type { Referrer } from './actions';
import { createLeadAction, searchReferrersAction } from './actions';

const SOURCES = [
  { value: 'referral', label: 'Referral' },
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'cold_list', label: 'Cold list' },
  { value: 'opt_in', label: 'Opt-in' },
] as const;

/** Type a name, pick the referrer from the matches. The chosen lead's id goes in a hidden field. */
function ReferredByLookup({ error }: { error?: string }) {
  const [term, setTerm] = useState('');
  const [matches, setMatches] = useState<Referrer[] | null>(null);
  const [chosen, setChosen] = useState<Referrer | null>(null);
  const latest = useRef(0);

  async function search(value: string) {
    setTerm(value);
    setChosen(null);
    const call = (latest.current += 1);
    if (value.trim().length < 2) {
      setMatches(null);
      return;
    }
    const found = await searchReferrersAction(value);
    if (call === latest.current) setMatches(found);
  }

  return (
    <div className={error ? 'field field-invalid' : 'field'}>
      <label htmlFor="referredBySearch">Referred by</label>
      <input type="hidden" name="referredById" value={chosen?.id ?? ''} />
      <input
        id="referredBySearch"
        type="search"
        autoComplete="off"
        value={chosen ? chosen.name : term}
        onChange={(event) => search(event.target.value)}
        placeholder="Type the referrer's name"
        aria-describedby="referredBy-hint"
      />
      {chosen ? (
        <p className="field-hint" id="referredBy-hint">
          Chosen: {chosen.name}
          {chosen.company ? `, ${chosen.company}` : ''}.{' '}
          <button type="button" className="link-button" onClick={() => search('')}>
            Change
          </button>
        </p>
      ) : (
        <p className="field-hint" id="referredBy-hint">
          The customer or lead who gave this name. Leave empty if they are not in the system.
        </p>
      )}
      {!chosen && matches ? (
        matches.length === 0 ? (
          <p className="field-hint">No lead matches.</p>
        ) : (
          <ul className="lookup" aria-label="Matching leads">
            {matches.map((match) => (
              <li key={match.id}>
                <button type="button" className="link-button" onClick={() => setChosen(match)}>
                  {match.name}
                </button>
                <span className="muted">
                  {match.company ? ` ${match.company} ·` : ''} {STATUS_LABELS[match.status as LeadStatus] ?? match.status}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function NewLeadForm({
  setters,
  defaultSetterId,
  canAssign,
}: {
  /** The setters this person may assign to: themselves for a setter, every setter for a manager. Empty for a closer. */
  setters: { id: number; name: string }[];
  defaultSetterId: number | null;
  canAssign: boolean;
}) {
  const [state, action] = useActionState(createLeadAction, initialState);
  const [source, setSource] = useState<string>('referral');
  const errors = state.errors ?? {};
  return (
    <form action={action} className="form form-wide">
      <FormMessage state={state} />
      <div className="form-grid">
        <Field label="Name" name="name" required maxLength={200} error={errors.name} />
        <Field label="Company" name="company" maxLength={200} error={errors.company} />
        <Field label="Email" name="email" type="email" maxLength={254} error={errors.email || undefined} />
        <Field label="Phone" name="phone" type="tel" maxLength={40} error={errors.phone || undefined} />
        <Field label="Source" name="source" error={errors.source} hint={source === 'opt_in' ? 'The contact cadence starts now.' : undefined}>
          <select id="source" name="source" value={source} onChange={(event) => setSource(event.target.value)}>
            {SOURCES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Source detail" name="source_detail" maxLength={200} error={errors.source_detail} hint="For example the campaign, the list or the event." />
        <Field label={TIER_FIELD_LABEL} name="tier" error={errors.tier}>
          <select id="tier" name="tier" defaultValue="">
            <option value="">{NO_TIER_LABEL}</option>
            {TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {tierLabel(tier)}
              </option>
            ))}
          </select>
        </Field>
        {canAssign ? (
          <Field label="Assign to setter" name="setterId" error={errors.setterId} hint="Unassigned leads wait in the pool for the next setter.">
            <select id="setterId" name="setterId" defaultValue={defaultSetterId ?? ''}>
              <option value="">Unassigned</option>
              {setters.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      {source === 'referral' ? <ReferredByLookup error={errors.referredById} /> : null}
      <Field label="Notes" name="notes" error={errors.notes}>
        <textarea id="notes" name="notes" maxLength={4000} rows={3} />
      </Field>
      <CheckField
        label="Test lead"
        name="isTest"
        hint="For practice or a demonstration. A test lead carries a Test badge, never appears on the leaderboard, and its calls, appointments and sales are left out of every metric."
      />
      <div>
        <SubmitButton pendingLabel="Adding">Add lead</SubmitButton>
      </div>
    </form>
  );
}
