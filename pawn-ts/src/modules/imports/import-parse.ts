import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { AppError } from '../../shared/errors.js';

export type RawRow = Record<string, string>;

export const MAX_IMPORT_ROWS = 20000;

/** "Loan Date" / "loan-date" / " LOAN_DATE " → "loan_date" */
export function normalizeHeader(h: string): string {
  return h
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v);
}

function finish(header: string[], body: string[][]): RawRow[] {
  const keys = header.map(normalizeHeader);
  const rows: RawRow[] = [];
  for (const cells of body) {
    if (cells.every((c) => !String(c ?? '').trim())) continue;
    const row: RawRow = {};
    keys.forEach((k, i) => {
      if (k) row[k] = String(cells[i] ?? '').trim();
    });
    rows.push(row);
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new AppError(422, 'VALIDATION_ERROR', `A file can have at most ${MAX_IMPORT_ROWS} rows; split it into smaller files`);
  }
  return rows;
}

/** All non-empty rows of the first sheet of a .csv or .xlsx file, as text cells. */
export async function readGrid(buffer: Buffer, fileName: string): Promise<string[][]> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw new AppError(422, 'VALIDATION_ERROR', 'Could not read the Excel file');
    }
    const ws = wb.worksheets[0];
    if (!ws) throw new AppError(422, 'VALIDATION_ERROR', 'The Excel file has no sheets');
    const all: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as ExcelJS.CellValue[];
      const cells: string[] = [];
      for (let i = 1; i < values.length; i++) cells.push(cellText(values[i]).trim());
      all.push(cells);
    });
    return all;
  }
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    try {
      return parseCsv(buffer, { bom: true, relax_column_count: true, skip_empty_lines: true }) as string[][];
    } catch (e) {
      throw new AppError(422, 'VALIDATION_ERROR', `Could not read the CSV file: ${(e as Error).message}`);
    }
  }
  throw new AppError(422, 'VALIDATION_ERROR', 'Upload a .csv or .xlsx file');
}

/** Parse an uploaded .csv or .xlsx into rows keyed by normalized header. First sheet / first row = headers. */
export async function parseImportFile(buffer: Buffer, fileName: string): Promise<RawRow[]> {
  const all = await readGrid(buffer, fileName);
  if (all.length === 0) return [];
  return finish(all[0]!, all.slice(1));
}
