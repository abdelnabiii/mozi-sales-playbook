'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';

/**
 * Choose one of the specific objections and show its section. The sections are rendered
 * on the server from the playbook and passed in; only the choice is client state.
 */
export function ObjectionPicker({ options }: { options: { key: string; label: string; content: ReactNode }[] }) {
  const [chosen, setChosen] = useState('');
  return (
    <div className="objection-picker">
      <div className="field">
        <label htmlFor="objection">Specific objection</label>
        <select id="objection" value={chosen} onChange={(event) => setChosen(event.target.value)}>
          <option value="">Choose the objection raised</option>
          {options.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {options.map((option) => (
        <div key={option.key} hidden={option.key !== chosen} data-objection={option.key}>
          {option.content}
        </div>
      ))}
    </div>
  );
}
