'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Badge } from '@/components/Badge';
import { FormMessage } from '@/components/FormMessage';
import { Table } from '@/components/Table';
import { SOURCE_LABELS, TIER_FIELD_LABEL, tierLabel } from '@/lib/leads';
import type { ImportState } from './actions';
import { importLeadsAction } from './actions';

const start: ImportState = { ok: false };
const MAX_BYTES = 700_000;

export function ImportForm({ setters }: { setters: { id: number; name: string }[] }) {
  const [state, action] = useActionState(importLeadsAction, start);
  // The file is read in the browser and sent as text, so it survives from the preview to the import.
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState('');
  const [setterId, setSetterId] = useState('');
  const [previewedCsv, setPreviewedCsv] = useState<string | null>(null);

  async function choose(file: File | undefined) {
    setFileError('');
    setPreviewedCsv(null);
    if (!file) {
      setCsv('');
      setFileName('');
      return;
    }
    if (file.size > MAX_BYTES) {
      setCsv('');
      setFileName('');
      setFileError('The file is too large. Split it into files of under 700 KB.');
      return;
    }
    setCsv(await file.text());
    setFileName(file.name);
  }

  const data = state.ok ? state.data : undefined;
  const preview = data?.step === 'preview' && previewedCsv === csv ? data : null;
  const done = data?.step === 'done' ? data : null;

  return (
    <form
      action={(formData) => {
        if (formData.get('intent') !== 'import') setPreviewedCsv(csv);
        return action(formData);
      }}
      className="stack"
    >
      <div className="form form-wide">
        <FormMessage state={state} />
        {done ? (
          <p>
            <Link href="/leads?source=import">See the leads</Link>
          </p>
        ) : null}
        <div className={fileError ? 'field field-invalid' : 'field'}>
          <label htmlFor="file">CSV file</label>
          <input id="file" type="file" accept=".csv,text/csv,text/plain" onChange={(event) => choose(event.target.files?.[0])} />
          <p className="field-hint">
            The first row must be a header row. Columns: name, email, phone, company, source, source_detail, tier, notes. Each lead needs a name and an
            email or a phone number. Common header names such as &quot;Full name&quot;, &quot;Mobile&quot; or &quot;Organisation&quot; are recognised.
          </p>
          {fileName ? <p className="field-hint">Loaded: {fileName}</p> : null}
          {fileError ? (
            <p className="field-error" role="alert">
              {fileError}
            </p>
          ) : null}
        </div>
        <textarea name="csv" value={csv} readOnly hidden aria-hidden="true" />
        <div className={state.errors?.setterId ? 'field field-invalid' : 'field'}>
          <label htmlFor="setterId">Assign to setter</label>
          <select id="setterId" name="setterId" value={setterId} onChange={(event) => setSetterId(event.target.value)}>
            <option value="">Unassigned (setters take them from the pool)</option>
            {setters.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div className="row">
          <button type="submit" name="intent" value="preview" className="button button-secondary" disabled={csv === ''}>
            Preview{fileName ? ` ${fileName}` : ''}
          </button>
        </div>
      </div>

      {preview ? (
        <section aria-labelledby="preview-title">
          <h2 id="preview-title">Preview</h2>
          <p data-testid="import-summary">
            {preview.total} {preview.total === 1 ? 'row' : 'rows'}: <strong>{preview.valid} ready to import</strong>, {preview.invalid} with errors,{' '}
            {preview.duplicatesInFile} repeated within the file. Rows that match an existing lead by email or phone are skipped at import.
          </p>
          {preview.ignoredHeaders.length > 0 ? <p className="muted">Columns not used: {preview.ignoredHeaders.join(', ')}.</p> : null}
          <Table head={['Row', 'Name', 'Email', 'Phone', 'Company', 'Source', TIER_FIELD_LABEL, 'Check']} caption={`The first ${preview.rows.length} rows`}>
            {preview.rows.map((row) => (
              <tr key={row.row}>
                <td>{row.row}</td>
                <td>{row.lead.name}</td>
                <td>{row.lead.email}</td>
                <td>{row.lead.phone}</td>
                <td>{row.lead.company}</td>
                <td>
                  {SOURCE_LABELS[row.lead.source]}
                  {row.lead.source_detail ? <span className="muted"> ({row.lead.source_detail})</span> : null}
                </td>
                <td>{row.lead.tier ? tierLabel(row.lead.tier) : ''}</td>
                <td>
                  {row.errors.length > 0 ? (
                    <>
                      <Badge tone="bad">Error</Badge> {row.errors.join(' ')}
                    </>
                  ) : row.duplicateInFile ? (
                    <Badge tone="warn">Repeated in file</Badge>
                  ) : (
                    <Badge tone="good">Ready</Badge>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          {preview.moreErrors.length > 0 ? (
            <>
              <h3>Errors further down the file</h3>
              <ul>
                {preview.moreErrors.map((item) => (
                  <li key={item.row}>
                    Row {item.row}: {item.errors.join(' ')}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {preview.valid > 0 ? (
            <ImportButton count={preview.valid} />
          ) : (
            <p className="notice notice-bad">No row in this file can be imported. Correct the file and choose it again.</p>
          )}
        </section>
      ) : null}
    </form>
  );
}

function ImportButton({ count }: { count: number }) {
  const { pending } = useFormStatus();
  return (
    <div className="row">
      <button type="submit" name="intent" value="import" className="button button-primary" disabled={pending}>
        {pending ? 'Importing' : `Import ${count} ${count === 1 ? 'lead' : 'leads'}`}
      </button>
    </div>
  );
}
