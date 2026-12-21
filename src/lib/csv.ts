// Minimal RFC 4180 CSV writer. Values containing commas, quotes or newlines
// are quoted; quotes are doubled. Cells that look like spreadsheet formulas are
// prefixed with an apostrophe to prevent formula injection when opened in Excel.

export type CsvCell = string | number | boolean | null | undefined;

export function escapeCell(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers.map(escapeCell).join(',')];
  for (const r of rows) lines.push(r.map(escapeCell).join(','));
  // BOM so Excel detects UTF-8 correctly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
