import { api, withBranch } from './client';

/** Year-end and branch-wise reports (owner, branch manager, accountant, auditor). */

export interface ReportLine {
  key: string;
  amount: number;
}

export interface YearEndHeader {
  fy: string;
  fyStartYear: number;
  fromDate: string;
  toDate: string;
  asAt: string;
  branchIds: number[];
  allBranches: boolean;
  source: 'operational' | 'gl';
  noteKey: string;
}

export interface ProfitLoss {
  income: ReportLine[];
  expenses: ReportLine[];
  interestBreakup: { advance: number; partPayments: number; settlements: number; auctions: number };
  totalIncome: number;
  totalExpenses: number;
  netProfit: number;
}

export interface BalanceSheet {
  assets: ReportLine[];
  liabilities: ReportLine[];
  totalAssets: number;
  totalLiabilities: number;
  difference: number;
  balanced: boolean;
  /** Opening capital is entered for every branch in the report, so any difference is unexplained */
  openingEquityComplete?: boolean;
  memo: { interestReceivable: number; repledgedLoans: number };
}

export interface AnnualTotals {
  loansGivenCount: number;
  loansGivenAmount: number;
  closedCount: number;
  renewedCount: number;
  auctionedCount: number;
  interestEarned: number;
  collections: number;
  gstCollected: number;
  closingGoldWeight: number;
  closingLoanCount: number;
  closingOutstanding: number;
  netProfit: number;
}

export interface AnnualPack extends YearEndHeader {
  totals: AnnualTotals;
  profitLoss: ProfitLoss;
  balanceSheet: BalanceSheet;
}

export interface BranchMonthlyRow {
  branchId: number;
  branchCode: string;
  branchName: string;
  newLoanCount: number;
  newLoanAmount: number;
  closedCount: number;
  renewedCount: number;
  collections: number;
  interestEarned: number;
  outstanding: number;
  overdueCount: number;
  goldWeight: number;
  cashClosing: number;
}

export interface BranchMonthly {
  month: string;
  fromDate: string;
  toDate: string;
  asAt: string;
  rows: BranchMonthlyRow[];
  totals: Omit<BranchMonthlyRow, 'branchId' | 'branchCode' | 'branchName'>;
}

function yearQuery(path: string, branchId: number, fy: number, allBranches: boolean) {
  return withBranch(`${path}?fy=${fy}${allBranches ? '&scope=all' : ''}`, branchId);
}

export const yearEndApi = {
  profitLoss: (branchId: number, fy: number, allBranches = false) =>
    api.get<YearEndHeader & ProfitLoss>(yearQuery('/reports/year-end/profit-loss', branchId, fy, allBranches)),
  balanceSheet: (branchId: number, fy: number, allBranches = false) =>
    api.get<YearEndHeader & BalanceSheet>(yearQuery('/reports/year-end/balance-sheet', branchId, fy, allBranches)),
  annualPack: (branchId: number, fy: number, allBranches = false) =>
    api.get<AnnualPack>(yearQuery('/reports/year-end/annual-pack', branchId, fy, allBranches)),
  branchMonthly: (branchId: number, month: string) =>
    api.get<BranchMonthly>(withBranch(`/reports/branch-monthly?month=${month}`, branchId)),
};
