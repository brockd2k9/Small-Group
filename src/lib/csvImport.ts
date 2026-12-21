// CSV parsing for the student import (RFC 4180: quoted fields, doubled quotes,
// embedded commas and line breaks). Accepts a UTF-8 BOM and CRLF or LF.
import type { ImportRow } from './repo';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

const ALIASES: Record<keyof ImportRow, string[]> = {
  firstName: ['first name', 'firstname', 'first', 'given name'],
  lastName: ['last name', 'lastname', 'last', 'surname', 'family name'],
  grade: ['grade', 'grade level', 'gr'],
  studentCode: ['student id', 'studentid', 'id', 'student number', 'student code'],
  notes: ['notes', 'note', 'comments'],
  group: ['group', 'group name'],
};

export interface ParsedImport {
  rows: ImportRow[];
  errors: string[]; // row-level problems (row is skipped)
  missingColumns: string[];
}

/** Turn CSV text into student rows. The first row must contain column headings. */
export function parseStudentCsv(text: string): ParsedImport {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], errors: ['The file is empty.'], missingColumns: [] };
  const headers = table[0].map((h) => h.trim().toLowerCase());
  const col = {} as Record<keyof ImportRow, number>;
  for (const [k, names] of Object.entries(ALIASES) as [keyof ImportRow, string[]][]) col[k] = headers.findIndex((h) => names.includes(h));
  const missingColumns = (['firstName', 'grade'] as const).filter((k) => col[k] === -1).map((k) => (k === 'firstName' ? 'First Name' : 'Grade'));
  if (missingColumns.length) return { rows: [], errors: [], missingColumns };
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  table.slice(1).forEach((r, i) => {
    const get = (k: keyof ImportRow) => (col[k] >= 0 ? (r[col[k]] ?? '').trim() : '');
    const row: ImportRow = { firstName: get('firstName'), lastName: get('lastName'), grade: get('grade'), studentCode: get('studentCode') || undefined, notes: get('notes') || undefined, group: get('group') || undefined };
    if (!row.firstName) errors.push(`Row ${i + 2}: first name is missing.`);
    else if (!row.grade) errors.push(`Row ${i + 2}: grade is missing.`);
    else rows.push(row);
  });
  return { rows, errors, missingColumns: [] };
}

export const STUDENT_CSV_TEMPLATE = '\uFEFFFirst Name,Last Name,Grade,Student ID,Group,Notes\r\nAlex,Sample,2,,Blue Group,\r\n';
