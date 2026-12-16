export const CLIENT_IMPORT_LIMIT = 5000;

export type ClientImportDecision = 'new' | 'merge' | 'keep_both' | 'skip';
export type ClientImportMatch = { id: string; display_name: string };
export type ClientImportIssue = 'name' | 'email' | 'phone' | 'columns';
export type ClientImportPreview = {
  index: number;
  row_number: number;
  name: string;
  status: 'new' | 'match' | 'review' | 'duplicate' | 'invalid';
  issues: ClientImportIssue[];
  matches: ClientImportMatch[];
  decision: ClientImportDecision | null;
  target_client_id: string | null;
};

const nameHeaders = ['name', 'display_name', 'full_name', 'first_name', 'last_name'];

export function parseClientImportCsv(text: string): Array<Record<string, string | number | boolean>> {
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n')) {
      row.push(cell.replace(/\r$/, ''));
      table.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (quoted) throw new Error('IMPORT_FILE_INVALID');
  if (cell || row.length) table.push([...row, cell]);

  const [header, ...data] = table;
  const keys = header?.map((value) => value.trim().toLowerCase().replace(/\s+/g, '_')) ?? [];
  if (!keys.some((key) => nameHeaders.includes(key)) || keys.some((key) => !key) || new Set(keys).size !== keys.length) {
    throw new Error('IMPORT_FILE_INVALID');
  }
  const fields = [...nameHeaders, 'email', 'phone', 'preferred_locale'];
  const rows = data.flatMap((values, index) => values.some((value) => value.trim())
    ? [{
      ...Object.fromEntries(keys.flatMap((key, column) => fields.includes(key) ? [[key, values[column]?.trim() ?? '']] : [])),
      row_number: index + 2,
      malformed: values.length !== keys.length,
    }]
    : []);
  if (!rows.length || rows.length > CLIENT_IMPORT_LIMIT) throw new Error('IMPORT_FILE_INVALID');
  return rows;
}
