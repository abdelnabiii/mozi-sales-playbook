// CSV parsing and lead-import validation. Pure; no dependency.
import type { LeadSource, Tier } from './leads.ts';
import { cleanEmail, isValidEmail, isValidPhone, parseSource, parseTier, phoneKey } from './leads.ts';

/**
 * Parse CSV text into rows of fields. Handles quoted fields (with commas, line
 * breaks and doubled quotes inside), LF, CRLF and CR line ends, and a leading
 * byte-order mark. Rows that are completely empty are dropped.
 */
export function parseCsv(text: string, delimiter = ','): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let quoted = false; // the current field began with a quote
  const endField = () => {
    row.push(quoted ? field : field.trim());
    field = '';
    quoted = false;
  };
  const endRow = () => {
    endField();
    if (row.some((value) => value !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.trim() === '' && !quoted) {
      field = '';
      inQuotes = true;
      quoted = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      endRow();
    } else if (!quoted || ch.trim() !== '') {
      // Stray spaces after a closing quote are ignored.
      field += ch;
    }
  }
  if (field !== '' || row.length > 0 || quoted) endRow();
  return rows;
}

/** A semicolon file (common from spreadsheets in some locales) is detected from its header line. */
export function detectDelimiter(text: string): ',' | ';' | '\t' {
  const first = text.split(/\r?\n|\r/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  if (count(',') === 0 && count(';') > 0) return ';';
  if (count(',') === 0 && count('\t') > 0) return '\t';
  return ',';
}

export const IMPORT_FIELDS = ['name', 'email', 'phone', 'company', 'source', 'source_detail', 'tier', 'notes'] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
type HeaderField = ImportField | 'first_name' | 'last_name';

const HEADER_ALIASES: Record<HeaderField, readonly string[]> = {
  name: ['name', 'full name', 'fullname', 'lead', 'lead name', 'contact', 'contact name'],
  first_name: ['first name', 'firstname', 'forename', 'given name'],
  last_name: ['last name', 'lastname', 'surname', 'family name'],
  email: ['email', 'e mail', 'email address', 'e mail address', 'mail'],
  phone: ['phone', 'phone number', 'telephone', 'telephone number', 'tel', 'mobile', 'mobile number', 'cell', 'cell phone'],
  company: ['company', 'company name', 'organisation', 'organization', 'business', 'business name', 'employer'],
  source: ['source', 'lead source'],
  source_detail: ['source detail', 'source details', 'campaign', 'detail', 'utm campaign'],
  tier: ['tier', 'grade', 'lead tier'],
  notes: ['notes', 'note', 'comments', 'comment', 'remarks'],
};

const normaliseHeader = (header: string) =>
  header
    .toLowerCase()
    .replace(/[_\-./]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Which column holds which field. Unrecognised headers are listed so the preview can say they are ignored. */
export function mapHeaders(headers: readonly string[]): { columns: Partial<Record<HeaderField, number>>; ignored: string[] } {
  const columns: Partial<Record<HeaderField, number>> = {};
  const ignored: string[] = [];
  headers.forEach((raw, index) => {
    const header = normaliseHeader(raw);
    const field = (Object.keys(HEADER_ALIASES) as HeaderField[]).find((key) => HEADER_ALIASES[key].includes(header));
    if (field && columns[field] === undefined) columns[field] = index;
    else if (raw.trim() !== '') ignored.push(raw.trim());
  });
  return { columns, ignored };
}

export type ImportLead = {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: LeadSource;
  source_detail: string | null;
  tier: Tier | null;
  notes: string | null;
};

export type ImportRow = {
  /** Row number in the file, counting the header as row 1. */
  row: number;
  lead: ImportLead;
  errors: string[];
  /** True when an earlier row in the same file has the same email or phone. */
  duplicateInFile: boolean;
};

export type ImportParse =
  | { ok: false; error: string }
  | { ok: true; rows: ImportRow[]; ignoredHeaders: string[]; mapped: ImportField[] };

export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_MAX_BYTES = 700_000;

const LIMITS = { name: 200, email: 254, phone: 40, company: 200, source_detail: 200, notes: 2000 } as const;

/** Parse and validate a leads CSV. The first row must be a header row. */
export function parseLeadCsv(text: string): ImportParse {
  if (text.length > IMPORT_MAX_BYTES) return { ok: false, error: 'The file is too large. Split it into files of under 700 KB.' };
  const table = parseCsv(text, detectDelimiter(text));
  if (table.length === 0) return { ok: false, error: 'The file is empty.' };
  const { columns, ignored } = mapHeaders(table[0]);
  const hasName = columns.name !== undefined || columns.first_name !== undefined || columns.last_name !== undefined;
  if (!hasName) {
    return { ok: false, error: 'The first row must be a header row with at least a "name" column (or "first name" and "last name").' };
  }
  if (columns.email === undefined && columns.phone === undefined) {
    return { ok: false, error: 'The header row needs an "email" or a "phone" column.' };
  }
  if (table.length === 1) return { ok: false, error: 'The file has a header row and no leads.' };
  if (table.length - 1 > IMPORT_MAX_ROWS) {
    return { ok: false, error: `The file has more than ${IMPORT_MAX_ROWS} rows. Split it into smaller files.` };
  }

  const seenEmails = new Set<string>();
  const seenPhones = new Set<string>();
  const rows: ImportRow[] = table.slice(1).map((cells, index) => {
    const cell = (field: HeaderField) => {
      const column = columns[field];
      return column === undefined ? '' : (cells[column] ?? '').trim();
    };
    const errors: string[] = [];
    const name = cell('name') || [cell('first_name'), cell('last_name')].filter(Boolean).join(' ');
    const email = cleanEmail(cell('email'));
    const phone = cell('phone') || null;
    const source = parseSource(cell('source'));
    const tier = parseTier(cell('tier'));

    if (name === '') errors.push('Name is missing.');
    else if (name.length > LIMITS.name) errors.push('Name is too long.');
    if (email !== null && !isValidEmail(email)) errors.push('Email is not valid.');
    if (phone !== null && !isValidPhone(phone)) errors.push('Phone is not valid.');
    if (email === null && phone === null) errors.push('Give an email or a phone number.');
    if (source === undefined) errors.push(`Source "${cell('source')}" is not one of: opt_in, cold_list, referral, walk_in, import.`);
    if (tier === undefined) errors.push(`Tier "${cell('tier')}" is not 1, 2 or 3.`);
    for (const field of ['company', 'source_detail', 'notes'] as const) {
      if (cell(field).length > LIMITS[field]) errors.push(`${field === 'source_detail' ? 'Source detail' : field === 'company' ? 'Company' : 'Notes'} is too long.`);
    }

    let duplicateInFile = false;
    if (errors.length === 0) {
      const digits = phoneKey(phone);
      if ((email && seenEmails.has(email)) || (digits && seenPhones.has(digits))) duplicateInFile = true;
      if (email) seenEmails.add(email);
      if (digits) seenPhones.add(digits);
    }

    return {
      row: index + 2,
      lead: {
        name,
        email,
        phone,
        company: cell('company') || null,
        source: source ?? 'import',
        source_detail: cell('source_detail') || null,
        tier: tier ?? null,
        notes: cell('notes') || null,
      },
      errors,
      duplicateInFile,
    };
  });

  const mapped = IMPORT_FIELDS.filter(
    (field) => columns[field] !== undefined || (field === 'name' && (columns.first_name !== undefined || columns.last_name !== undefined)),
  );
  return { ok: true, rows, ignoredHeaders: ignored, mapped };
}
