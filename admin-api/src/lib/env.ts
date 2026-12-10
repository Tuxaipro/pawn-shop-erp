/** Settings read from the environment (see .env.example). */
export const env = {
  get port() {
    return Number(process.env.PORT ?? 3010);
  },
  get production() {
    return process.env.NODE_ENV === 'production';
  },
  get erpApiUrl() {
    return (process.env.ERP_API_URL ?? 'http://localhost:3002/api/v1').replace(/\/+$/, '');
  },
  /** Shop sign-in address; {slug} is replaced. */
  erpAppUrl(slug: string) {
    const t = process.env.ERP_APP_URL ?? 'http://localhost:5174';
    return t.includes('{slug}') ? t.replace('{slug}', slug) : t.replace(/\/+$/, '');
  },
  get publicSiteUrl() {
    return (process.env.PUBLIC_SITE_URL ?? 'http://localhost:3010').replace(/\/+$/, '');
  },
  get adminAppUrl() {
    return (process.env.ADMIN_APP_URL ?? 'http://localhost:5175').replace(/\/+$/, '');
  },
  get gatewayMock() {
    return process.env.GATEWAY_MOCK === '1' && process.env.NODE_ENV !== 'production';
  },
  get perDebitLimit() {
    return Number(process.env.AUTOPAY_PER_DEBIT_LIMIT ?? 15000);
  },
  get company() {
    return {
      name: process.env.COMPANY_NAME ?? 'Cyberzio',
      address: process.env.COMPANY_ADDRESS ?? '',
      supportPhone: process.env.SUPPORT_PHONE ?? '',
      /** Only passed to the shop app's billing page (its help line); nothing is emailed. */
      supportEmail: process.env.SUPPORT_EMAIL ?? '',
      /** Not GST-registered yet: payment receipts, no GST. */
      gstin: process.env.COMPANY_GSTIN ?? '',
      /** Named on the privacy and grievance pages (DPDP Act / IT Rules). */
      grievanceOfficer: process.env.GRIEVANCE_OFFICER_NAME ?? '',
    };
  },
};
