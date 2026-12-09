import { Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { OptionalModuleRoute } from './components/OptionalModuleRoute';
import { PageLoader } from './components/PageLoader';
import { ProtectedRoute } from './components/ProtectedRoute';
import { BranchProvider } from './context/BranchContext';
import { ModuleSettingsProvider } from './context/ModuleSettingsContext';
import {
  AccountsPage,
  ApplicationSettingsPage,
  AuctionsPage,
  AuditLogPage,
  BankLoanBatchPage,
  BankLoanLayout,
  BankLoanListPage,
  BankLoanRecordPage,
  CommodityCategoryPage,
  CommoditySubCategoryPage,
  CommoditySubItemPage,
  CustomerCreatePage,
  CustomerDetailPage,
  CustomerEditPage,
  CustomerListPage,
  DashboardPage,
  EmployeeManagementPage,
  GlPage,
  InterestDeclarationPage,
  InventoryPage,
  InvestmentsPage,
  LoanBankLoanPage,
  LoanClosePage,
  LoanCreatePage,
  LoanDetailPage,
  LoanEditPage,
  LoanListPage,
  LoanPrintPage,
  LoginPage,
  MastersIndexRedirect,
  MetalRatesPage,
  AtRiskLoansPage,
  BankBatchesPage,
  LendingSettingsPage,
  OpeningCapitalSettingsPage,
  WhatsappSettingsPage,
  ApprovalsPage,
  UpiPage,
  ChangeMpinPage,
  UpiSettingsPage,
  SubscriptionPage,
  PortalLayout,
  PortalLoginPage,
  PortalLoansPage,
  PortalPayPage,
  PortalStatementPage,
  ApprovalRulesPage,
  DataImportPage,
  MastersLayout,
  NotificationsPage,
  OrganizationSettingsPage,
  PartPaymentLayout,
  PartPaymentListPage,
  PartPaymentRecordPage,
  PayAdvancesPage,
  VendorsPage,
  RenewalLayout,
  RenewalListPage,
  RenewalRecordPage,
  ReportsPage,
  RolePermissionsPage,
  SecurityIndexRedirect,
  SecurityLayout,
  SettingsBranchesPage,
  SettingsIndexRedirect,
  SettingsLayout,
  UsersSettingsPage,
  VaultPage,
  LabelsPrintPage,
  RegistersPage,
  RegisterPrintPage,
  GstPage,
  InvoicePrintPage,
} from './lazyPages';

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* Customer portal: separate sign-in (WhatsApp code), no staff menu */}
        {/* On a shop's own sub-domain the portal is at /p (the shop comes from the host). */}
        <Route path="/p" element={<PortalLayout />}>
          <Route index element={<PortalLoginPage />} />
          <Route path="loans" element={<PortalLoansPage />} />
          <Route path="pay/:intentId" element={<PortalPayPage />} />
          <Route path="statement" element={<PortalStatementPage />} />
        </Route>
        <Route path="/p/:shop" element={<PortalLayout />}>
          <Route index element={<PortalLoginPage />} />
          <Route path="loans" element={<PortalLoansPage />} />
          <Route path="pay/:intentId" element={<PortalPayPage />} />
          <Route path="statement" element={<PortalStatementPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route
            element={
              <BranchProvider>
                <ModuleSettingsProvider>
                  <LoanPrintPage />
                </ModuleSettingsProvider>
              </BranchProvider>
            }
            path="loans/:id/print"
          />
          <Route
            element={
              <BranchProvider>
                <ModuleSettingsProvider>
                  <LabelsPrintPage />
                </ModuleSettingsProvider>
              </BranchProvider>
            }
            path="vault/labels"
          />
          <Route
            element={
              <BranchProvider>
                <ModuleSettingsProvider>
                  <RegisterPrintPage />
                </ModuleSettingsProvider>
              </BranchProvider>
            }
            path="registers/:code/print"
          />
          <Route
            element={
              <BranchProvider>
                <ModuleSettingsProvider>
                  <InvoicePrintPage />
                </ModuleSettingsProvider>
              </BranchProvider>
            }
            path="gst/invoices/:id/print"
          />
          <Route
            element={
              <BranchProvider>
                <ModuleSettingsProvider>
                  <Layout />
                </ModuleSettingsProvider>
              </BranchProvider>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="customers" element={<CustomerListPage />} />
            <Route path="customers/new" element={<CustomerCreatePage />} />
            <Route path="customers/:id/edit" element={<CustomerEditPage />} />
            <Route path="customers/:id" element={<CustomerDetailPage />} />
            <Route path="loans" element={<LoanListPage />} />
            <Route path="loans/new" element={<LoanCreatePage />} />
            <Route path="loans/at-risk" element={<AtRiskLoansPage />} />
            <Route path="loans/:id/edit" element={<LoanEditPage />} />
            <Route
              path="loans/:id/bank-loan"
              element={
                <OptionalModuleRoute module="bankLoans">
                  <LoanBankLoanPage />
                </OptionalModuleRoute>
              }
            />
            <Route path="loans/:id/close" element={<LoanClosePage />} />
            <Route path="loans/:id" element={<LoanDetailPage />} />
            <Route path="interest" element={<Navigate to="/part-payments" replace />} />
            <Route path="part-payments" element={<PartPaymentLayout />}>
              <Route index element={<PartPaymentListPage />} />
              <Route path="record" element={<PartPaymentRecordPage />} />
            </Route>
            <Route
              path="bank-loans"
              element={
                <OptionalModuleRoute module="bankLoans">
                  <BankLoanLayout />
                </OptionalModuleRoute>
              }
            >
              <Route index element={<BankBatchesPage />} />
              <Route path="deposits" element={<BankLoanListPage />} />
              <Route path="record" element={<BankLoanRecordPage />} />
              <Route path="batch" element={<BankLoanBatchPage />} />
              <Route path="batches" element={<Navigate to="/bank-loans" replace />} />
            </Route>
            <Route path="renewals" element={<RenewalLayout />}>
              <Route index element={<RenewalListPage />} />
              <Route path="record" element={<RenewalRecordPage />} />
              <Route path="close" element={<LoanClosePage />} />
            </Route>
            <Route
              path="repledges"
              element={
                <OptionalModuleRoute module="bankLoans">
                  <Navigate to="/bank-loans" replace />
                </OptionalModuleRoute>
              }
            />
            <Route
              path="auctions"
              element={
                <OptionalModuleRoute module="auctions">
                  <AuctionsPage />
                </OptionalModuleRoute>
              }
            />
            <Route path="inventory" element={<InventoryPage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route
              path="investments"
              element={
                <OptionalModuleRoute module="investments">
                  <InvestmentsPage />
                </OptionalModuleRoute>
              }
            />
            <Route
              path="gl"
              element={
                <OptionalModuleRoute module="gl">
                  <GlPage />
                </OptionalModuleRoute>
              }
            />
            <Route
              path="notifications"
              element={
                <OptionalModuleRoute module="notifications">
                  <NotificationsPage />
                </OptionalModuleRoute>
              }
            />
            <Route path="pay-advances" element={<PayAdvancesPage />} />
            <Route path="vendors" element={<VendorsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="upi" element={<UpiPage />} />
            <Route path="my-mpin" element={<ChangeMpinPage />} />
            <Route path="vault" element={<VaultPage />} />
            <Route path="registers" element={<RegistersPage />} />
            <Route path="gst" element={<GstPage />} />
            <Route path="branches" element={<Navigate to="/settings/branches" replace />} />
            <Route path="settings" element={<SettingsLayout />}>
              <Route index element={<SettingsIndexRedirect />} />
              <Route path="organization" element={<OrganizationSettingsPage />} />
              <Route path="branches" element={<SettingsBranchesPage />} />
              <Route path="preferences" element={<ApplicationSettingsPage />} />
              <Route path="lending" element={<LendingSettingsPage />} />
              <Route path="whatsapp" element={<WhatsappSettingsPage />} />
              <Route path="approvals" element={<ApprovalRulesPage />} />
              <Route path="opening-capital" element={<OpeningCapitalSettingsPage />} />
              <Route path="upi" element={<UpiSettingsPage />} />
              <Route path="subscription" element={<SubscriptionPage />} />
              <Route path="import" element={<DataImportPage />} />
              <Route path="users" element={<UsersSettingsPage />} />
              <Route path="security" element={<SecurityLayout />}>
                <Route index element={<SecurityIndexRedirect />} />
                <Route path="users" element={<UsersSettingsPage />} />
                <Route path="roles" element={<RolePermissionsPage />} />
                <Route path="audit" element={<AuditLogPage />} />
              </Route>
            </Route>
            <Route path="masters" element={<MastersLayout />}>
              <Route index element={<MastersIndexRedirect />} />
              <Route path="rates" element={<MetalRatesPage />} />
              <Route path="categories" element={<CommodityCategoryPage />} />
              <Route path="sub-categories" element={<CommoditySubCategoryPage />} />
              <Route path="sub-items" element={<CommoditySubItemPage />} />
              <Route path="interest-declarations" element={<InterestDeclarationPage />} />
              <Route path="employees" element={<EmployeeManagementPage />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
