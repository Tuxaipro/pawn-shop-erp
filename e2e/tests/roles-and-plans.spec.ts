import { expect, test } from '@playwright/test';
import { API, email, login, navLabels, tokenOf } from './helpers';

/** Sidebar per role and plan, as in the redesign's "who sees what" matrix. */
const BUSINESS: Record<string, string[]> = {
  owner: ['Dashboard', 'Approvals', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'UPI payments', 'Vault', 'Bank re-pledge', 'Auctions', 'Cash & close day', 'Investments', 'Pay advances', 'Reports & charts', 'State registers', 'General ledger', 'Gold rate & schemes', 'WhatsApp messages', 'Branches', 'Users & roles', 'Import data', 'Subscription & billing', 'Shop settings'],
  manager: ['Dashboard', 'Approvals', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'UPI payments', 'Vault', 'Bank re-pledge', 'Auctions', 'Cash & close day', 'Investments', 'Pay advances', 'Reports & charts', 'State registers', 'General ledger', 'Gold rate & schemes', 'WhatsApp messages'],
  cashier: ['Dashboard', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'UPI payments', 'Cash & close day', 'Reports & charts'],
  appraiser: ['Dashboard', 'Pledges', 'Customers', 'Vault', 'Gold rate & schemes'],
  accountant: ['Dashboard', 'Pledges', 'Customers', 'Cash & close day', 'Investments', 'Pay advances', 'Reports & charts', 'State registers', 'General ledger'],
  auditor: ['Dashboard', 'Pledges', 'Customers', 'Vault', 'Bank re-pledge', 'Reports & charts', 'State registers'],
};

/** Dashboard blocks each role sees. */
const BLOCKS: Record<string, { actions: boolean; attention: boolean; drawer: boolean; vault: boolean }> = {
  owner: { actions: true, attention: true, drawer: true, vault: true },
  manager: { actions: true, attention: true, drawer: true, vault: true },
  cashier: { actions: true, attention: true, drawer: true, vault: false },
  appraiser: { actions: true, attention: false, drawer: false, vault: true },
  accountant: { actions: false, attention: false, drawer: true, vault: false },
  auditor: { actions: false, attention: false, drawer: false, vault: true },
};

test.describe('Business plan: every role', () => {
  for (const [role, items] of Object.entries(BUSINESS)) {
    test(`${role}: menu and dashboard`, async ({ page }) => {
      await login(page, email(role, 'business'));
      expect(await navLabels(page)).toEqual(items);
      const b = BLOCKS[role];
      await expect(page.getByTestId('quick-actions')).toHaveCount(b.actions ? 1 : 0);
      await expect(page.getByTestId('attention-card')).toHaveCount(b.attention ? 1 : 0);
      await expect(page.getByTestId('cash-drawer')).toHaveCount(b.drawer ? 1 : 0);
      await expect(page.getByTestId('vault-bank')).toHaveCount(b.vault ? 1 : 0);
      if (role === 'auditor') await expect(page.getByTestId('dash-role')).toContainText('read only');
    });
  }
});

test('Starter plan: owner sees no Business features, staff limit enforced', async ({ page }) => {
  await login(page, email('owner', 'starter'));
  expect(await navLabels(page)).toEqual(['Dashboard', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'UPI payments', 'Cash & close day', 'Pay advances', 'Reports & charts', 'Gold rate & schemes', 'WhatsApp messages', 'Branches', 'Users & roles', 'Import data', 'Subscription & billing', 'Shop settings']);
  // The server refuses plan features even when called directly.
  const token = await tokenOf(page);
  for (const path of ['/vault/packets', '/auctions', '/registers/types', '/gst/invoices']) {
    const r = await page.request.get(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status(), path).toBe(403);
  }

  // Starter allows 2 staff logins: owner + cashier already exist.
  await page.goto(new URL('/settings/users', page.url()).toString());
  await page.getByTestId('invite-user').click();
  await page.getByLabel(/name/i).first().fill('Extra Staff');
  await page.getByLabel(/email/i).fill(`extra${Date.now()}@demo-starter.test`);
  await page.getByLabel(/password/i).fill('Extra-pass-123');
  await page.getByRole('button', { name: /save/i }).click();
  await expect(page.getByText(/allows 2 staff login/i)).toBeVisible();
});

test('Enterprise plan: owner gets GST & Tally and the head office view', async ({ page }) => {
  await login(page, email('owner', 'enterprise'));
  const labels = await navLabels(page);
  expect(labels).toContain('GST & Tally');
  expect(labels).toContain('Approvals');
  await expect(page.getByTestId('branches-today')).toBeVisible();
  await expect(page.getByTestId('branches-today').locator('tbody tr')).toHaveCount(3);
});

test('Server refuses what a role may not do', async ({ page, request }) => {
  await login(page, email('cashier', 'business'));
  const token = await tokenOf(page);
  const users = await request.get(`${API}/auth/users`, { headers: { authorization: `Bearer ${token}` } });
  expect(users.status()).toBe(403);
});
