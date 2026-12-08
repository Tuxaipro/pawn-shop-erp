import { api, withBranch } from './client';

export type RiskLevel = 'low' | 'medium' | 'high';
export interface RiskReason {
  key: 'overdue' | 'ltv' | 'no_payment' | 'renewed' | 'past_auction' | 'late_closures';
  points: number;
  days?: number;
  percent?: number;
  count?: number;
  total?: number;
}
export interface LoanRisk {
  riskScore: number | null;
  riskLevel: RiskLevel | null;
  riskReasons: RiskReason[];
  riskScoredOn: string | null;
}

export type CommodityType = 'gold' | 'silver';
export type LoanCondition = 'general' | 'personal';
export type LoanCustomerType = 'general' | 'other';

export interface LoanItemInput {
  subCategoryId: number;
  itemId: number;
  purityId: number;
  noOfItems: number;
  /** Grams. Net = Gross - Stone - Wastage; the server recomputes it. */
  grossWeight: number;
  stoneWeight: number;
  wastageWeight: number;
  netWeight: number;
}

export interface Valuation {
  rateDate: string;
  items: Array<{
    grossWeight: number;
    stoneWeight: number;
    wastageWeight: number;
    netWeight: number;
    purityId: number;
    rateApplied: number | null;
    itemValue: number | null;
  }>;
  totalNetWeight: number;
  marketValue: number | null;
  missingPurityIds: number[];
  ltv: {
    marketValue: number;
    capPercent: number;
    eligibleAmount: number;
    ltvPercent: number | null;
    exceedsCap: boolean;
  } | null;
}

export interface AtRiskLoans {
  date: string;
  rateAvailable: boolean;
  threshold: number;
  items: Array<{
    loanId: number;
    invoiceNo: number;
    customerName: string;
    mobileNo: string;
    owed: number;
    currentValue: number;
    ltvPercent: number;
    renewalDate: string;
  }>;
}

export interface LoanFormData {
  customerId: number;
  invoiceNo: number;
  loanDate: string;
  commodityType: CommodityType;
  loanCondition: LoanCondition;
  loanConditionDeadlineMonth?: number;
  conditionTimeType?: number;
  loanCustomerType: LoanCustomerType;
  loanAmount: number;
  loanAmountWords: string;
  items: LoanItemInput[];
  /** Lending above the LTV cap (owner / branch manager only), with the reason. */
  ltvOverride?: { reason: string };
}

export interface LoanListItem {
  id: number;
  invoiceNo: number;
  customer: { id: number; customerId: number; name: string; fatherHusbandName: string; mobileNo?: string };
  loanDate: string;
  renewalDate: string;
  loanAmount: number;
  interest: number;
  commodityType: number;
  commodityTypeLabel: string;
  netWeightGold: number;
  netWeightSilver: number;
  settlementStatus: number;
  settlementStatusLabel: string;
  bankDepositStatus?: string | null;
  /** Bank the gold is re-pledged to, if any. */
  atBank?: string | null;
  itemsSummary?: string;
  interestDue?: number;
  auctionStatus?: string | null;
  /** Follow-up risk from the nightly score (open pledges only) */
  riskScore?: number | null;
  riskLevel?: RiskLevel | null;
  riskReasons?: RiskReason[];
  riskScoredOn?: string | null;
  /** Loan detail only */
  risk?: LoanRisk | null;
  permissions?: {
    canEdit: boolean;
    canRenew: boolean;
    canClose: boolean;
    canPartialPay: boolean;
    canBankLoan: boolean;
  };
}

export interface LoanDetail extends LoanListItem {
  /** cash | upi */
  settlementMode?: string;
  /** Closed by a UPI payment from the portal; gold not handed over yet */
  awaitingRelease?: boolean;
  loanCondition: number;
  loanConditionLabel: string;
  loanConditionDeadlineMonth: number;
  conditionTimeType: number;
  loanCustomerType: number;
  loanCustomerTypeLabel: string;
  loanAmountWords: string;
  commodityTypeCode: CommodityType;
  deadLineMonth: number;
  isBillSettled: number;
  settledAmount: number;
  loanSettledDate: string | null;
  partPayments: Array<{ id: number; amount: number; principalPart: number; interestPart: number; payDate: string }>;
  valuation: {
    marketValue: number | null;
    eligibleAmount: number | null;
    ltvPercent: number | null;
    ltvCapPercent: number | null;
    ltvOverride: boolean;
    ltvOverrideReason: string | null;
  };
  interestTerms: {
    method: 'flat' | 'reducing' | string;
    advanceInterestMonths: number;
    advanceInterestAmount: number;
    penalRatePerMonth: number;
    amountPaidOut: number;
    renewalFee?: number;
  };
  items: Array<{
    id: number;
    subCategoryId: number;
    subCategoryName: string;
    subCategoryNameTa: string;
    itemId: number;
    itemName: string;
    itemNameTa: string;
    subCategoryNames?: Record<string, string>;
    itemNames?: Record<string, string>;
    purityNames?: Record<string, string>;
    purityId: number;
    purityName: string;
    purityNameEn: string;
    purityNameTa: string;
    noOfItems: number;
    grossWeight: number;
    stoneWeight: number;
    wastageWeight: number;
    netWeight: number;
    rateApplied: number | null;
    itemValue: number | null;
    photoUrl: string | null;
  }>;
  qrCode?: string | null;
  /** Sealed packet in the vault (opaque QR code) */
  packet?: { code: string; status: 'in_vault' | 'at_bank' | 'release_pending' | 'released' | 'auction_hold' | 'auctioned'; lockerNo: string | null; sealNo: string | null } | null;
  customerPhotoUrl?: string | null;
  customerSignatureUrl?: string | null;
  interestCalculation: {
    method?: string;
    penalInterest?: number;
    advanceInterestCredit?: number;
    principalOutstanding?: number;
    interestAmount: number;
    totalPayable: number;
    netPayable: number;
    partPaymentTotal: number;
    totalMonths: number;
    dateBreakdown: string;
  } | null;
  settlementBreakdown: {
    interestAmount: number;
    totalMonths: number;
    totalPayable: number;
    discount: number;
    netPayable: number;
    topUpAmount: number;
  } | null;
  loanHistory: Array<{
    loanId: number;
    paidAmount: number;
    topUpAmount: number;
    settledDate: string | null;
  }>;
  oldLoanId: string;
  organization: {
    companyName: string;
    proprietor: string;
    qrCodesEnabled?: boolean;
  };
  branch: {
    id: number;
    code: string;
    name: string;
    address: string;
    landline: string;
    phone: string;
    whatsapp: string;
    state?: 'TN' | 'KL' | 'KA' | 'AP' | null;
    licenceNo?: string | null;
    receiptLanguage?: string | null;
  };
  customer: {
    id: number;
    customerId: number;
    name: string;
    fatherHusbandName: string;
    address1: string;
    mobileNo: string;
  };
  bankDeposits?: Array<{
    id: number;
    bankName: string;
    depositAmount: number;
    depositDate: string | null;
    maturityDate: string | null;
    closingDate: string | null;
    isBankSettled: boolean;
  }>;
}

export interface FormOptions {
  commodityTypes: Array<{ id: number; name: string; nameEn: string; nameTa?: string; names?: Record<string, string>; code: CommodityType }>;
  loanConditions: Array<{ id: number; nameEn: string; nameTn: string }>;
  customerTypes: Array<{ id: number; nameTn: string; code: LoanCustomerType }>;
  conditionTimeTypes: Array<{ id: number; code: string; label: string }>;
  purities: Array<{ id: number; nameTn: string; nameEn: string }>;
  subCategories: Array<{ id: number; name: string; nameEn: string; nameTa?: string; commodityTypeId: number }>;
  defaultLoanDate: string;
  maxLoanDate: string;
}

export interface ReloanContext {
  hasHistory: boolean;
  suggestedLoanAmount: number | null;
  renewalCount: number;
  previousLoan: {
    commodityType: CommodityType;
    loanCondition: LoanCondition;
    loanCustomerType: LoanCustomerType;
    interest: number;
  } | null;
  prefillItems: Array<{
    subCategoryId: number;
    itemId: number;
    purityId: number;
    noOfItems: number;
    netWeight: number;
    grossWeight?: number;
    stoneWeight?: number;
    wastageWeight?: number;
  }>;
}

export const loansApi = {
  reloanContext: (customerId: number, branchId: number) =>
    api.get<ReloanContext>(withBranch(`/loans/reloan/${customerId}`, branchId)),
  list: (branchId: number, params: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') q.set(k, String(v));
    });
    const qs = q.toString();
    return api.get<{ items: LoanListItem[]; pagination: { page: number; limit: number; total: number; totalPages: number } }>(
      withBranch(`/loans${qs ? `?${qs}` : ''}`, branchId)
    );
  },
  get: (id: number, branchId: number) => api.get<LoanDetail>(withBranch(`/loans/${id}`, branchId)),
  formOptions: (commodityType?: CommodityType) =>
    api.get<FormOptions>(`/loans/form-options${commodityType ? `?commodityType=${commodityType}` : ''}`),
  calculateInterest: (
    branchId: number,
    params: { loanAmount: number; commodityType: CommodityType; loanCustomerType: LoanCustomerType }
  ) => {
    const q = new URLSearchParams({
      loanAmount: String(params.loanAmount),
      commodityType: params.commodityType,
      loanCustomerType: params.loanCustomerType,
    });
    return api.get<{ interestRate: number }>(
      withBranch(`/loans/calculate-interest?${q}`, branchId)
    );
  },
  checkInvoice: (invoiceNo: number, branchId: number, excludeLoanId?: number) => {
    const q = excludeLoanId ? `?excludeLoanId=${excludeLoanId}` : '';
    return api.get<{ available: boolean; message?: string }>(
      withBranch(`/loans/check-invoice/${invoiceNo}${q}`, branchId)
    );
  },
  create: (branchId: number, data: LoanFormData) =>
    api.post<{ id: number; invoiceNo: number; interest: number; renewalDate: string; advanceInterestAmount: number; amountPaidOut: number }>(`/loans`, {
      ...data,
      branchId,
    }),
  valuation: (
    branchId: number,
    data: { loanDate?: string; commodityType: CommodityType; loanAmount?: number; items: LoanItemInput[] }
  ) => api.post<Valuation>(withBranch('/loans/valuation', branchId), data),
  atRisk: (branchId: number) => api.get<AtRiskLoans>(withBranch('/loans/at-risk', branchId)),
  uploadItemPhoto: (loanId: number, itemId: number, branchId: number, file: Blob) => {
    const fd = new FormData();
    fd.append('photo', file, 'item.jpg');
    return api.upload<{ itemId: number; photoUrl: string }>(withBranch(`/loans/${loanId}/items/${itemId}/photo`, branchId), fd);
  },
  update: (id: number, branchId: number, data: LoanFormData & { securityPin: string; interest: number }) =>
    api.put(`/loans/${id}`, { ...data, branchId }),
  delete: (id: number, branchId: number, securityPin: string) =>
    api.delete(withBranch(`/loans/${id}`, branchId), { securityPin }),
  subItems: (subCategoryId: number, commodityType: CommodityType) =>
    api.get<Array<{ id: number; name: string; nameEn: string; nameTa?: string }>>(
      `/commodities/sub-items?subCategoryId=${subCategoryId}&commodityType=${commodityType}`
    ),
};
