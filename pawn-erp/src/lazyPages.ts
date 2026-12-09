import { lazy, type ComponentType } from 'react';

function lazyNamed<T extends Record<string, ComponentType<unknown>>>(
  factory: () => Promise<T>,
  exportName: keyof T
) {
  return lazy(() =>
    factory().then((module) => ({ default: module[exportName] as ComponentType<unknown> }))
  );
}

export const LoginPage = lazyNamed(() => import('./pages/LoginPage'), 'LoginPage');
export const ChangeMpinPage = lazyNamed(() => import('./pages/ChangeMpinPage'), 'ChangeMpinPage');
export const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
export const CustomerListPage = lazyNamed(
  () => import('./pages/customers/CustomerListPage'),
  'CustomerListPage'
);
export const CustomerCreatePage = lazyNamed(
  () => import('./pages/customers/CustomerCreatePage'),
  'CustomerCreatePage'
);
export const CustomerEditPage = lazyNamed(
  () => import('./pages/customers/CustomerEditPage'),
  'CustomerEditPage'
);
export const CustomerDetailPage = lazyNamed(
  () => import('./pages/customers/CustomerDetailPage'),
  'CustomerDetailPage'
);
export const LoanListPage = lazyNamed(() => import('./pages/loans/LoanListPage'), 'LoanListPage');
export const LoanCreatePage = lazyNamed(() => import('./pages/loans/LoanCreatePage'), 'LoanCreatePage');
export const LoanEditPage = lazyNamed(() => import('./pages/loans/LoanEditPage'), 'LoanEditPage');
export const LoanDetailPage = lazyNamed(() => import('./pages/loans/LoanDetailPage'), 'LoanDetailPage');
export const LoanClosePage = lazyNamed(() => import('./pages/loans/LoanClosePage'), 'LoanClosePage');
export const LoanBankLoanPage = lazyNamed(
  () => import('./pages/loans/LoanBankLoanPage'),
  'LoanBankLoanPage'
);
export const LoanPrintPage = lazyNamed(() => import('./pages/loans/LoanPrintPage'), 'LoanPrintPage');
export const PartPaymentLayout = lazyNamed(
  () => import('./pages/part-payments/PartPaymentLayout'),
  'PartPaymentLayout'
);
export const PartPaymentListPage = lazyNamed(
  () => import('./pages/part-payments/PartPaymentListPage'),
  'PartPaymentListPage'
);
export const PartPaymentRecordPage = lazyNamed(
  () => import('./pages/part-payments/PartPaymentRecordPage'),
  'PartPaymentRecordPage'
);
export const BankLoanLayout = lazyNamed(
  () => import('./pages/bank-loans/BankLoanLayout'),
  'BankLoanLayout'
);
export const BankLoanListPage = lazyNamed(
  () => import('./pages/bank-loans/BankLoanListPage'),
  'BankLoanListPage'
);
export const BankLoanRecordPage = lazyNamed(
  () => import('./pages/bank-loans/BankLoanRecordPage'),
  'BankLoanRecordPage'
);
export const BankLoanBatchPage = lazyNamed(
  () => import('./pages/bank-loans/BankLoanBatchPage'),
  'BankLoanBatchPage'
);
export const RenewalLayout = lazyNamed(
  () => import('./pages/renewals/RenewalLayout'),
  'RenewalLayout'
);
export const RenewalListPage = lazyNamed(
  () => import('./pages/renewals/RenewalListPage'),
  'RenewalListPage'
);
export const RenewalRecordPage = lazyNamed(
  () => import('./pages/renewals/RenewalRecordPage'),
  'RenewalRecordPage'
);
export const AuctionsPage = lazyNamed(() => import('./pages/auctions/AuctionsPage'), 'AuctionsPage');
export const InventoryPage = lazyNamed(
  () => import('./pages/inventory/InventoryPage'),
  'InventoryPage'
);
export const AccountsPage = lazyNamed(() => import('./pages/accounts/AccountsPage'), 'AccountsPage');
export const InvestmentsPage = lazyNamed(
  () => import('./pages/investments/InvestmentsPage'),
  'InvestmentsPage'
);
export const GlPage = lazyNamed(() => import('./pages/gl/GlPage'), 'GlPage');
export const NotificationsPage = lazyNamed(
  () => import('./pages/notifications/NotificationsPage'),
  'NotificationsPage'
);
export const PayAdvancesPage = lazyNamed(
  () => import('./pages/pay-advances/PayAdvancesPage'),
  'PayAdvancesPage'
);
export const VendorsPage = lazyNamed(() => import('./pages/vendors/VendorsPage'), 'VendorsPage');
export const ReportsPage = lazyNamed(() => import('./pages/reports/ReportsPage'), 'ReportsPage');
export const SettingsLayout = lazyNamed(
  () => import('./pages/settings/SettingsLayout'),
  'SettingsLayout'
);
export const SettingsIndexRedirect = lazyNamed(
  () => import('./pages/settings/SettingsLayout'),
  'SettingsIndexRedirect'
);
export const OrganizationSettingsPage = lazyNamed(
  () => import('./pages/settings/OrganizationSettingsPage'),
  'OrganizationSettingsPage'
);
export const SettingsBranchesPage = lazyNamed(
  () => import('./pages/settings/SettingsBranchesPage'),
  'SettingsBranchesPage'
);
export const ApplicationSettingsPage = lazyNamed(
  () => import('./pages/settings/ApplicationSettingsPage'),
  'ApplicationSettingsPage'
);
export const SecurityLayout = lazyNamed(
  () => import('./pages/settings/SecurityLayout'),
  'SecurityLayout'
);
export const SecurityIndexRedirect = lazyNamed(
  () => import('./pages/settings/SecurityLayout'),
  'SecurityIndexRedirect'
);
export const UsersSettingsPage = lazyNamed(
  () => import('./pages/settings/UsersSettingsPage'),
  'UsersSettingsPage'
);
export const RolePermissionsPage = lazyNamed(
  () => import('./pages/settings/RolePermissionsPage'),
  'RolePermissionsPage'
);
export const AuditLogPage = lazyNamed(
  () => import('./pages/settings/AuditLogPage'),
  'AuditLogPage'
);
export const MastersLayout = lazyNamed(
  () => import('./pages/masters/MastersLayout'),
  'MastersLayout'
);
export const MastersIndexRedirect = lazyNamed(
  () => import('./pages/masters/MastersLayout'),
  'MastersIndexRedirect'
);
export const CommodityCategoryPage = lazyNamed(
  () => import('./pages/masters/CommodityCategoryPage'),
  'CommodityCategoryPage'
);
export const CommoditySubCategoryPage = lazyNamed(
  () => import('./pages/masters/CommoditySubCategoryPage'),
  'CommoditySubCategoryPage'
);
export const CommoditySubItemPage = lazyNamed(
  () => import('./pages/masters/CommoditySubItemPage'),
  'CommoditySubItemPage'
);
export const InterestDeclarationPage = lazyNamed(
  () => import('./pages/masters/InterestDeclarationPage'),
  'InterestDeclarationPage'
);
export const LendingSettingsPage = lazyNamed(() => import('./pages/settings/LendingSettingsPage'), 'LendingSettingsPage');
export const OpeningCapitalSettingsPage = lazyNamed(
  () => import('./pages/settings/OpeningCapitalSettingsPage'),
  'OpeningCapitalSettingsPage'
);
export const WhatsappSettingsPage = lazyNamed(() => import('./pages/settings/WhatsappSettingsPage'), 'WhatsappSettingsPage');
export const BankBatchesPage = lazyNamed(() => import('./pages/bank-loans/BankBatchesPage'), 'BankBatchesPage');
export const AtRiskLoansPage = lazyNamed(() => import('./pages/loans/AtRiskLoansPage'), 'AtRiskLoansPage');
export const MetalRatesPage = lazyNamed(() => import('./pages/masters/MetalRatesPage'), 'MetalRatesPage');
export const EmployeeManagementPage = lazyNamed(
  () => import('./pages/masters/EmployeeManagementPage'),
  'EmployeeManagementPage'
);
export const ApprovalsPage = lazyNamed(() => import('./pages/approvals/ApprovalsPage'), 'ApprovalsPage');
export const ApprovalRulesPage = lazyNamed(() => import('./pages/settings/ApprovalRulesPage'), 'ApprovalRulesPage');
export const DataImportPage = lazyNamed(() => import('./pages/settings/DataImportPage'), 'DataImportPage');
export const UpiPage = lazyNamed(() => import('./pages/upi/UpiPage'), 'UpiPage');
export const UpiSettingsPage = lazyNamed(() => import('./pages/settings/UpiSettingsPage'), 'UpiSettingsPage');
export const SubscriptionPage = lazyNamed(() => import('./pages/settings/SubscriptionPage'), 'SubscriptionPage');
export const PortalLayout = lazyNamed(() => import('./pages/portal/PortalPages'), 'PortalLayout');
export const PortalLoginPage = lazyNamed(() => import('./pages/portal/PortalPages'), 'PortalLoginPage');
export const PortalLoansPage = lazyNamed(() => import('./pages/portal/PortalPages'), 'PortalLoansPage');
export const PortalPayPage = lazyNamed(() => import('./pages/portal/PortalPages'), 'PortalPayPage');
export const PortalStatementPage = lazyNamed(() => import('./pages/portal/PortalPages'), 'PortalStatementPage');
export const VaultPage = lazyNamed(() => import('./pages/vault/VaultPage'), 'VaultPage');
export const LabelsPrintPage = lazyNamed(() => import('./pages/vault/LabelsPrintPage'), 'LabelsPrintPage');
export const RegistersPage = lazyNamed(() => import('./pages/registers/RegistersPage'), 'RegistersPage');
export const RegisterPrintPage = lazyNamed(() => import('./pages/registers/RegisterPrintPage'), 'RegisterPrintPage');
export const GstPage = lazyNamed(() => import('./pages/gst/GstPage'), 'GstPage');
export const InvoicePrintPage = lazyNamed(() => import('./pages/gst/InvoicePrintPage'), 'InvoicePrintPage');
