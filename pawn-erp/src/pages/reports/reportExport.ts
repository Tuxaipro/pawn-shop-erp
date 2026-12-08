/** CSV download and number formats for the year-end reports. */

type Cell = string | number | null | undefined;

function csvCell(v: Cell): string {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Saves rows as a CSV file. The BOM lets Excel open Indian-language text correctly. */
export function downloadCsv(filename: string, rows: Cell[][]) {
  const text = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const moneyFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countFmt = new Intl.NumberFormat('en-IN');

/** ₹1,23,456.00 (negative as -₹…). */
export function inr(v: number) {
  return `${v < 0 ? '-' : ''}₹${moneyFmt.format(Math.abs(v))}`;
}

export function count(v: number) {
  return countFmt.format(v);
}

/** Plain number for CSV cells (no symbol, no grouping, so spreadsheets read it as a number). */
export function plain(v: number) {
  return v.toFixed(2);
}

/** Financial year start years to offer, newest first. */
export function fyOptions(today: string, howMany = 6) {
  const y = Number(today.slice(0, 4));
  const current = Number(today.slice(5, 7)) >= 4 ? y : y - 1;
  return Array.from({ length: howMany }, (_, i) => current - i);
}

export function fyLabel(startYear: number) {
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}
