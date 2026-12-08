import { describe, expect, it } from 'vitest';
import {
  cashPosition,
  checkVaultMove,
  expectedDrawerCash,
  safeBalance,
  sumAdjustments,
  type DrawerFlows,
} from '../src/modules/accounts/cash-book.js';
import { buildVendorLedger, vendorBalance } from '../src/modules/vendors/vendor-ledger.js';

const zero: DrawerFlows = {
  opening: 0,
  income: 0,
  topUp: 0,
  collections: 0,
  transfersIn: 0,
  expense: 0,
  pettyCash: 0,
  disbursements: 0,
  transfersOut: 0,
  shopBankDeposits: 0,
  vaultFromSafe: 0,
  vaultToSafe: 0,
  adjustments: 0,
  vendorCashPayments: 0,
};

describe('expected drawer cash', () => {
  it('adds money in and takes money out', () => {
    expect(
      expectedDrawerCash({
        ...zero,
        opening: 50_000,
        income: 1_000,
        topUp: 500,
        collections: 20_000,
        transfersIn: 3_000,
        expense: 400,
        pettyCash: 100,
        disbursements: 30_000,
        transfersOut: 2_000,
        shopBankDeposits: 10_000,
      })
    ).toBe(32_000);
  });

  it('moves to the safe leave the drawer, moves from the safe come back', () => {
    expect(expectedDrawerCash({ ...zero, opening: 100_000, vaultToSafe: 60_000 })).toBe(40_000);
    expect(expectedDrawerCash({ ...zero, opening: 10_000, vaultFromSafe: 25_000 })).toBe(35_000);
  });

  it('includes signed adjustments and vendor cash payments', () => {
    expect(expectedDrawerCash({ ...zero, opening: 1_000, adjustments: -50.5 })).toBe(949.5);
    expect(expectedDrawerCash({ ...zero, opening: 1_000, adjustments: 20 })).toBe(1_020);
    expect(expectedDrawerCash({ ...zero, opening: 5_000, vendorCashPayments: 1_200 })).toBe(3_800);
  });

  it('rounds to paise', () => {
    expect(expectedDrawerCash({ ...zero, opening: 0.1, income: 0.2 })).toBe(0.3);
  });
});

describe('safe and branch total', () => {
  it('safe balance is moves in minus moves out', () => {
    expect(
      safeBalance([
        { direction: 'to_vault', amount: 50_000 },
        { direction: 'from_vault', amount: 20_000 },
        { direction: 'to_vault', amount: 5_000 },
      ])
    ).toBe(35_000);
    expect(safeBalance([])).toBe(0);
  });

  it('branch total is drawer plus safe', () => {
    expect(cashPosition(12_345.5, 40_000)).toEqual({ counter: 12_345.5, safe: 40_000, total: 52_345.5 });
  });
});

describe('vault move checks', () => {
  it('cannot put more into the safe than the drawer holds', () => {
    expect(checkVaultMove('to_vault', 10_001, { drawer: 10_000, safe: 0 })).toMatch(/Drawer/);
    expect(checkVaultMove('to_vault', 10_000, { drawer: 10_000, safe: 0 })).toBeNull();
  });

  it('cannot take more out of the safe than it holds', () => {
    expect(checkVaultMove('from_vault', 5_000.01, { drawer: 0, safe: 5_000 })).toMatch(/Safe/);
    expect(checkVaultMove('from_vault', 5_000, { drawer: 0, safe: 5_000 })).toBeNull();
  });

  it('refuses zero or negative amounts', () => {
    expect(checkVaultMove('to_vault', 0, { drawer: 100, safe: 100 })).not.toBeNull();
  });
});

describe('cash adjustments', () => {
  it('splits added and removed and nets them', () => {
    expect(sumAdjustments([100, -30, -20.25])).toEqual({ added: 100, removed: 50.25, net: 49.75 });
    expect(sumAdjustments([])).toEqual({ added: 0, removed: 0, net: 0 });
  });
});

describe('vendor ledger', () => {
  it('balance = opening + bills - payments', () => {
    expect(
      vendorBalance(1_000, [
        { kind: 'bill', amount: 5_000 },
        { kind: 'payment', amount: 2_500 },
      ])
    ).toBe(3_500);
  });

  it('running balance carries in earlier transactions', () => {
    const l = buildVendorLedger(
      1_000,
      [{ kind: 'bill', amount: 2_000 }],
      [
        { kind: 'bill', amount: 500 },
        { kind: 'payment', amount: 1_200 },
      ]
    );
    expect(l.openingBalance).toBe(3_000);
    expect(l.items.map((i) => i.balance)).toEqual([3_500, 2_300]);
    expect(l.totalBills).toBe(500);
    expect(l.totalPayments).toBe(1_200);
    expect(l.closingBalance).toBe(2_300);
  });
});
