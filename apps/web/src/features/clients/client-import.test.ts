import { expect, it } from 'vitest';
import { parseClientImportCsv } from '../../../../../packages/domain/src/client-import';

it('reads workbook aliases with BOM, CRLF, quotes and a blank line', () => {
  expect(parseClientImportCsv('\uFEFFFirst Name,last_name,email,phone\r\n"Lee, Jr.",Kim,lee@example.invalid,\r\n\r\nLee,Kim\r\n')).toEqual([
    { first_name: 'Lee, Jr.', last_name: 'Kim', email: 'lee@example.invalid', phone: '', row_number: 2, malformed: false },
    { first_name: 'Lee', last_name: 'Kim', email: '', phone: '', row_number: 4, malformed: true },
  ]);
});

it('rejects a missing name header, duplicate headers and broken quotes', () => {
  for (const csv of ['email,phone\nfoo,bar', 'name,name\nfoo,bar', 'name,email\n"foo,bar', 'name,email\n']) {
    expect(() => parseClientImportCsv(csv)).toThrow('IMPORT_FILE_INVALID');
  }
});
