/**
 * Pure cash-book maths (no database), so it can be unit-tested.
 * Counter (drawer) cash and safe (vault) cash are kept apart; the branch total is both.
 */

/** Round to paise. */
export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Everything that moves cash in or out of the drawer on one day. */
export interface DrawerFlows {
  opening: number;
  income: number;
  topUp: number;
  collections: number;
  transfersIn: number;
  expense: number;
  pettyCash: number;
  disbursements: number;
  transfersOut: number;
  shopBankDeposits: number;
  /** Safe → drawer */
  vaultFromSafe: number;
  /** Drawer → safe */
  vaultToSafe: number;
  /** Signed: + adds cash, − removes it */
  adjustments: number;
  /** Vendor payments made in cash */
  vendorCashPayments: number;
  /** Principal repaid to the bank in cash on re-pledge releases (the interest is in `expense`) */
  bankLoanCashRepayments?: number;
}

/** Cash that should be in the drawer at the end of the day. */
export function expectedDrawerCash(f: DrawerFlows): number {
  return round2(
    f.opening +
      f.income +
      f.topUp +
      f.collections +
      f.transfersIn +
      f.vaultFromSafe +
      f.adjustments -
      f.expense -
      f.pettyCash -
      f.disbursements -
      f.transfersOut -
      f.shopBankDeposits -
      f.vaultToSafe -
      f.vendorCashPayments -
      (f.bankLoanCashRepayments ?? 0)
  );
}

export type VaultDirection = 'to_vault' | 'from_vault';

/** Totals of drawer ↔ safe moves. */
export function sumVaultMoves(moves: Array<{ direction: string; amount: number }>) {
  let toSafe = 0;
  let fromSafe = 0;
  for (const m of moves) {
    if (m.direction === 'to_vault') toSafe += m.amount;
    else if (m.direction === 'from_vault') fromSafe += m.amount;
  }
  return { toSafe: round2(toSafe), fromSafe: round2(fromSafe) };
}

/** Safe balance = everything put in minus everything taken out. */
export function safeBalance(moves: Array<{ direction: string; amount: number }>): number {
  const { toSafe, fromSafe } = sumVaultMoves(moves);
  return round2(toSafe - fromSafe);
}

/** Counter, safe and the branch total. */
export function cashPosition(counter: number, safe: number) {
  return { counter: round2(counter), safe: round2(safe), total: round2(counter + safe) };
}

/**
 * Checks a drawer ↔ safe move. Returns an error message, or null when allowed.
 * Into the safe: not more than the drawer's expected cash. Out of the safe: not more than it holds.
 */
export function checkVaultMove(
  direction: VaultDirection,
  amount: number,
  balances: { drawer: number; safe: number }
): string | null {
  if (!(amount > 0)) return 'Amount must be more than zero';
  if (direction === 'to_vault' && amount > round2(balances.drawer) + 0.001) {
    return `Drawer holds only ₹${round2(balances.drawer).toLocaleString('en-IN')}`;
  }
  if (direction === 'from_vault' && amount > round2(balances.safe) + 0.001) {
    return `Safe holds only ₹${round2(balances.safe).toLocaleString('en-IN')}`;
  }
  return null;
}

/** Net of signed adjustments, split into cash added and cash removed. */
export function sumAdjustments(amounts: number[]) {
  let added = 0;
  let removed = 0;
  for (const a of amounts) {
    if (a >= 0) added += a;
    else removed += -a;
  }
  return { added: round2(added), removed: round2(removed), net: round2(added - removed) };
}
