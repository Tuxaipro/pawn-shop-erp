import { expect, test } from '@playwright/test';
import { API, email, login, navLabels, tokenOf } from './helpers';

/**
 * Left menu per role on the Business plan, in each role's order of use. Groups a role rarely opens
 * start folded, so their items are not listed: Reports for the cashier, Look-up (Pledges,
 * Customers) for the accountant and auditor.
 */
const BUSINESS: Record<string, string[]> = {
  owner: ['Home', 'Approvals', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'Vault', 'Bank re-pledge', 'Auctions', 'Cash & close day', 'UPI payments', 'Investors', 'Staff advances', 'Vendors', 'Reports & charts', 'State registers', 'General ledger', 'Users & roles', 'Settings'],
  manager: ['Home', 'Approvals', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'Vault', 'Bank re-pledge', 'Auctions', 'Cash & close day', 'UPI payments', 'Investors', 'Staff advances', 'Vendors', 'Reports & charts', 'State registers', 'General ledger', 'Settings'],
  cashier: ['Home', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'Cash & close day', 'UPI payments'],
  appraiser: ['Home', 'Pledges', 'Customers', 'Vault', 'Gold rate & schemes'],
  accountant: ['Home', 'Cash & close day', 'Investors', 'Staff advances', 'Vendors', 'Reports & charts', 'State registers', 'General ledger'],
  auditor: ['Home', 'Reports & charts', 'State registers', 'Vault', 'Bank re-pledge'],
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
  expect(await navLabels(page)).toEqual(['Home', 'Pledges', 'Collections', 'Renew & close', 'Customers', 'Cash & close day', 'UPI payments', 'Staff advances', 'Vendors', 'Reports & charts', 'Users & roles', 'Settings']);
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
  // New staff sign in with a mobile number; the form fills in an MPIN to hand over.
  await page.getByTestId('user-mobile').fill(`97${String(Date.now()).slice(-8)}`);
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
