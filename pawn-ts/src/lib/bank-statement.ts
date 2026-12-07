/**
 * Reading a bank statement export and matching its UPI credits to payment requests.
 *
 * Banks export different layouts, so the header row is found by its column names (date,
 * narration/description/particulars, credit/deposit, reference). Rows before the header
 * (account details) and after the table (totals) are skipped.
 *
 * A credit matches a payment request when, in order of strength:
 *   ref_code      the request's short code (e.g. P7K2M9, put in the UPI note) is in the narration
 *   customer_utr  the 12-digit UPI reference equals the one the customer typed on the portal
 *   amount        same amount, on or after the request date, and it is the only such pair
 * The first two are "sure"; an amount-only match is shown for staff to check before confirming.
 */

export interface StatementRow {
  line: number;
  date: string; // YYYY-MM-DD
  narration: string;
  credit: number;
  ref: string;
}

export interface PendingIntent {
  id: number;
  refCode: string;
  amount: number;
  customerUtr: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export type MatchHow = 'ref_code' | 'customer_utr' | 'amount';

export interface StatementMatch {
  row: StatementRow;
  intentId: number;
  how: MatchHow;
  /** UTR to record when confirming (12-digit UPI reference, else the bank's reference) */
  utr: string | null;
  sure: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const HEADERS = {
  date: /^(txn |transaction |value |tran )?date$|^date$|^txn date|^transaction date|^value dt|^tran date/,
  narration: /narration|description|particulars|remarks|details|transaction details/,
  credit: /^(credit|deposit|deposits|cr|credit amount|deposit amount|amount cr|credit amt|cr amount|credit inr|deposit amt)$/,
  amount: /^(amount|transaction amount|txn amount|amount inr)$/,
  drcr: /^(dr cr|cr dr|type|dr cr indicator|debit credit)$/,
  ref: /ref|utr|chq|cheque|reference/,
};

function findCol(cells: string[], re: RegExp, skip: number[] = []) {
  return cells.findIndex((c, i) => !skip.includes(i) && re.test(norm(c)));
}

/** Amount text like "1,234.50", "1234.50 CR", "₹1,234" -> 1234.5; blank or negative -> 0. */
export function parseAmount(s: string | undefined): number {
  if (!s) return 0;
  const t = s.replace(/[,₹\s]|INR|Rs\.?/gi, '');
  if (/^\(.*\)$/.test(t) || t.startsWith('-')) return 0;
  const n = Number(t.replace(/(cr|dr)$/i, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Bank date formats: 2026-11-27, 27/11/2026, 27-11-26, 27 Nov 2026, 27-Nov-2026. Day first (India). */
export function parseBankDate(s: string | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(t);
  if (m) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return iso(y, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-,]+(\d{2,4})/.exec(t);
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    const y = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return iso(y, MONTHS[m[2]!.toLowerCase()]!, Number(m[1]));
  }
  return null;
}

function iso(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Find the header row and read the credit rows. Throws a readable message when the layout is unknown. */
export function readStatement(grid: string[][]): { rows: StatementRow[]; skipped: number } {
  let header = -1;
  let cols = { date: -1, narration: -1, credit: -1, amount: -1, drcr: -1, ref: -1 };
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const cells = grid[i]!.map((c) => String(c ?? ''));
    const date = findCol(cells, HEADERS.date);
    const narration = findCol(cells, HEADERS.narration);
    const credit = findCol(cells, HEADERS.credit);
    const amount = credit < 0 ? findCol(cells, HEADERS.amount) : -1;
    const drcr = amount >= 0 ? findCol(cells, HEADERS.drcr) : -1;
    if (date >= 0 && narration >= 0 && (credit >= 0 || (amount >= 0 && drcr >= 0))) {
      header = i;
      const ref = findCol(cells, HEADERS.ref, [date, narration, credit, amount, drcr]);
      cols = { date, narration, credit, amount, drcr, ref };
      break;
    }
  }
  if (header < 0) {
    throw new Error('Could not find the columns. The file needs a header row with Date, Narration (or Description) and Credit (or Deposit).');
  }
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (let i = header + 1; i < grid.length; i++) {
    const cells = grid[i]!.map((c) => String(c ?? '').trim());
    let credit = 0;
    if (cols.credit >= 0) credit = parseAmount(cells[cols.credit]);
    else if (/^c/i.test(cells[cols.drcr] ?? '')) credit = parseAmount(cells[cols.amount]);
    const date = parseBankDate(cells[cols.date]);
    // Rows without a real date are totals or notes, not transactions.
    if (!credit || !date) {
      skipped++;
      continue;
    }
    rows.push({
      line: i + 1,
      date,
      narration: cells[cols.narration] ?? '',
      credit,
      ref: cols.ref >= 0 ? (cells[cols.ref] ?? '') : '',
    });
  }
  return { rows, skipped };
}

/** 12-digit UPI references (RRN) in a narration or reference cell. */
export function upiRefs(text: string): string[] {
  return [...new Set(text.match(/(?<!\d)\d{12}(?!\d)/g) ?? [])];
}

function utrFor(row: StatementRow): string | null {
  const refs = upiRefs(`${row.ref} ${row.narration}`);
  if (refs[0]) return refs[0];
  const r = row.ref.replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9]{6,30}$/.test(r) && !/^0+$/.test(r) ? r : null;
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Pair statement credits with pending requests. Each request and each credit is used at
 * most once; already-used UTRs (confirmed earlier) are left out.
 */
export function matchStatement(rows: StatementRow[], intents: PendingIntent[], usedUtrs: Set<string> = new Set()): {
  matches: StatementMatch[];
  unmatched: StatementRow[];
} {
  const matches: StatementMatch[] = [];
  const takenIntents = new Set<number>();
  const takenRows = new Set<number>();
  const usable = rows.filter((r) => {
    const u = utrFor(r);
    return !(u && usedUtrs.has(u));
  });

  const take = (row: StatementRow, intent: PendingIntent, how: MatchHow) => {
    takenIntents.add(intent.id);
    takenRows.add(row.line);
    matches.push({ row, intentId: intent.id, how, utr: utrFor(row), sure: how !== 'amount' });
  };
  const amountOk = (row: StatementRow, i: PendingIntent) => Math.abs(row.credit - i.amount) < 0.005;

  // 1. Short code in the narration (amount must agree too).
  for (const row of usable) {
    const text = ` ${row.narration} ${row.ref} `.toUpperCase();
    const hit = intents.find(
      (i) => !takenIntents.has(i.id) && amountOk(row, i) && new RegExp(`[^A-Z0-9]${i.refCode}[^A-Z0-9]`).test(text)
    );
    if (hit) take(row, hit, 'ref_code');
  }
  // 2. UTR the customer typed on the portal.
  for (const row of usable) {
    if (takenRows.has(row.line)) continue;
    const refs = upiRefs(`${row.ref} ${row.narration}`);
    const hit = intents.find((i) => !takenIntents.has(i.id) && i.customerUtr && refs.includes(i.customerUtr) && amountOk(row, i));
    if (hit) take(row, hit, 'customer_utr');
  }
  // 3. Same amount on or after the request day, when exactly one pairing is possible.
  const left = usable.filter((r) => !takenRows.has(r.line));
  const candidates = (row: StatementRow) =>
    intents.filter(
      (i) =>
        !takenIntents.has(i.id) &&
        amountOk(row, i) &&
        row.date >= dayOf(i.createdAt) &&
        row.date <= dayOf(new Date(i.expiresAt.getTime() + 86_400_000))
    );
  for (const row of left) {
    const c = candidates(row);
    if (c.length !== 1) continue;
    const rival = left.filter((r) => r !== row && !takenRows.has(r.line) && candidates(r).some((x) => x.id === c[0]!.id));
    if (rival.length === 0) take(row, c[0]!, 'amount');
  }
  return { matches, unmatched: usable.filter((r) => !takenRows.has(r.line)) };
}
