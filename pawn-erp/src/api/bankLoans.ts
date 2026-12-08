import { api, withBranch } from './client';

export interface BankLoanListItem {
  id: number;
  loanId: number;
  invoiceNo: number;
  customerName: string;
  customerId: number;
  mobileNo: string;
  bankName: string;
  receiptNo: string;
  depositAmount: number;
  depositDate: string | null;
  /** When the bank wants it repaid */
  maturityDate: string | null;
  /** The day the gold came back from the bank */
  closingDate: string | null;
  isBankSettled: boolean;
  batchId: number | null;
  releasedAmount: number;
}

/** cash: paid from the drawer (goes in the cash book); bank: from the shop's bank account */
export type PaymentMode = 'cash' | 'bank';

/** Suggested payoff to the bank: principal + simple interest to the release date */
export interface ReleaseQuote {
  principal: number;
  interest: number;
  total: number;
  ratePercent: number;
  /** Interest runs from this date (pledge date or last release) */
  interestFrom: string | null;
  days: number;
  releasingAll: boolean;
  /** Set when a single pledge belongs to an open batch */
  batchId?: number | null;
}

export interface EligibleLoanItem {
  id: number;
  invoiceNo: number;
  customerName: string;
  customerId: number;
  mobileNo: string;
  loanAmount: number;
  netWeightGold: number;
  netWeightSilver: number;
  commodityTypeId: number;
}

export interface BankBatch {
  id: number;
  bankName: string;
  bankLoanNo: string;
  amount: number;
  balance: number;
  ratePercent: number;
  pledgeDate: string;
  maturityDate: string | null;
  closedDate: string | null;
  status: 'open' | 'closed';
  pledges: number;
  openPledges: number;
  /** Interest owed to the bank today on the outstanding balance */
  accruedInterest: number;
  interestFrom: string | null;
  interestDays: number;
}

export interface BankBatchDetail extends BankBatch {
  deposits: Array<{
    id: number;
    loanId: number;
    invoiceNo: number;
    customerName: string;
    depositAmount: number;
    releasedAmount: number;
    isBankSettled: boolean;
    maturityDate: string | null;
    closingDate: string | null;
  }>;
}

export const bankLoansApi = {
  batches: (branchId: number, status?: 'open' | 'closed') =>
    api.get<BankBatch[]>(withBranch(`/repledges/batches${status ? `?status=${status}` : ''}`, branchId)),
  batch: (id: number, branchId: number) => api.get<BankBatchDetail>(withBranch(`/repledges/batches/${id}`, branchId)),
  releaseFromBatch: (
    id: number,
    branchId: number,
    data: {
      depositIds: number[];
      amountRepaid: number;
      interestPaid?: number;
      paymentMode: PaymentMode;
      releaseDate: string;
      securityPin: string;
    }
  ) => api.post<BankBatchDetail>(withBranch(`/repledges/batches/${id}/release`, branchId), data),
  batchQuote: (id: number, branchId: number, depositIds: number[], releaseDate: string) =>
    api.get<ReleaseQuote>(
      withBranch(`/repledges/batches/${id}/quote?releaseDate=${releaseDate}&depositIds=${depositIds.join(',')}`, branchId)
    ),
  quote: (id: number, branchId: number, closingDate: string, ratePercent?: number) =>
    api.get<ReleaseQuote>(
      withBranch(`/repledges/${id}/quote?closingDate=${closingDate}${ratePercent ? `&ratePercent=${ratePercent}` : ''}`, branchId)
    ),
  list: (
    branchId: number,
    params: {
      page?: number;
      limit?: number;
      fromDate?: string;
      toDate?: string;
      search?: string;
      loanId?: number;
      isSettled?: boolean;
    } = {}
  ) => {
    const q = new URLSearchParams();
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    if (params.fromDate) q.set('fromDate', params.fromDate);
    if (params.toDate) q.set('toDate', params.toDate);
    if (params.search) q.set('search', params.search);
    if (params.loanId) q.set('loanId', String(params.loanId));
    if (params.isSettled !== undefined) q.set('isSettled', String(params.isSettled));
    const qs = q.toString();
    return api.get<{
      items: BankLoanListItem[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(withBranch(`/repledges${qs ? `?${qs}` : ''}`, branchId));
  },
  eligibleLoans: (branchId: number, params: { search?: string; page?: number; limit?: number } = {}) => {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    const qs = q.toString();
    return api.get<{
      items: EligibleLoanItem[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(withBranch(`/repledges/eligible-loans${qs ? `?${qs}` : ''}`, branchId));
  },
  create: (
    branchId: number,
    data: {
      loanId: number;
      bankName: string;
      depositAmount: number;
      depositDate: string;
      maturityDate?: string;
      receiptNo?: string;
    }
  ) => api.post('/repledges', { ...data, branchId }),
  createBatch: (
    branchId: number,
    data: {
      bankName: string;
      depositDate: string;
      maturityDate?: string;
      receiptNo?: string;
      ratePercent?: number;
      items: Array<{ loanId: number; depositAmount: number }>;
    }
  ) =>
    api.post<{ created: Array<{ id: number; loanId: number }>; successCount: number; errorCount: number }>(
      '/repledges/batch',
      { ...data, branchId }
    ),
  release: (
    id: number,
    branchId: number,
    data: {
      closingDate: string;
      securityPin: string;
      amountRepaid?: number;
      interestPaid?: number;
      ratePercent?: number;
      paymentMode: PaymentMode;
    }
  ) =>
    api.post(withBranch(`/repledges/${id}/settle`, branchId), data),
  setBatchMaturity: (id: number, branchId: number, maturityDate: string) =>
    api.patch<BankBatchDetail>(withBranch(`/repledges/batches/${id}/maturity`, branchId), { maturityDate }),
};

/** The usual bank gold-loan term: the form suggests a due date this many months after the deposit. */
export const DEFAULT_BANK_TERM_MONTHS = 12;

/** Deposit date plus the usual term, as YYYY-MM-DD. */
export function suggestedMaturity(depositDate: string, months = DEFAULT_BANK_TERM_MONTHS): string {
  const [y, m, d] = depositDate.split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
}
