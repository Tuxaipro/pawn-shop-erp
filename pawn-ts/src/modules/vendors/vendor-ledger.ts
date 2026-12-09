/** Pure vendor-ledger maths (no database). Balance due = opening + bills − payments. */

export type VendorTxnKind = 'bill' | 'payment';

export interface VendorTxnLike {
  kind: string;
  amount: number;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** What the shop owes the vendor after these transactions. */
export function vendorBalance(opening: number, txns: VendorTxnLike[]): number {
  let bal = opening;
  for (const t of txns) {
    if (t.kind === 'bill') bal += t.amount;
    else if (t.kind === 'payment') bal -= t.amount;
  }
  return round2(bal);
}

/**
 * Ledger rows with a running balance. `before` are the transactions earlier than the
 * date filter; they roll into the opening of the period.
 */
export function buildVendorLedger<T extends VendorTxnLike>(
  vendorOpening: number,
  before: VendorTxnLike[],
  rows: T[]
) {
  const opening = vendorBalance(vendorOpening, before);
  let balance = opening;
  let totalBills = 0;
  let totalPayments = 0;
  const items = rows.map((r) => {
    const bill = r.kind === 'bill' ? r.amount : 0;
    const payment = r.kind === 'payment' ? r.amount : 0;
    totalBills += bill;
    totalPayments += payment;
    balance = round2(balance + bill - payment);
    return { ...r, bill, payment, balance };
  });
  return {
    openingBalance: opening,
    items,
    totalBills: round2(totalBills),
    totalPayments: round2(totalPayments),
    closingBalance: balance,
  };
}

/**
 * Checks a cash payment against the drawer's expected cash for its date.
 * Returns an error message, or null when the drawer holds enough.
 */
export function cashPaymentProblem(amount: number, drawerCash: number): string | null {
  const available = round2(Math.max(0, drawerCash));
  if (amount > available + 0.001) {
    return `Cash payment is more than the drawer holds on that date (₹${available.toLocaleString('en-IN')})`;
  }
  return null;
}
