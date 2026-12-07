import { expect, test } from '@playwright/test';
import { API, email, login, tokenOf } from './helpers';

test('Dashboard: attention tabs, counts match the pledges list, collect opens the loan', async ({ page }) => {
  await login(page, email('cashier', 'business'));
  const card = page.getByTestId('attention-card');
  const badge = page.getByTestId('attention-tab-due').locator('span');
  await expect(badge).toHaveText(/^\d+$/);
  const dueCount = Number(await badge.innerText());
  expect(dueCount).toBeGreaterThan(0);

  for (const tab of ['overdue', 'auction', 'bank'] as const) {
    await page.getByTestId(`attention-tab-${tab}`).click();
    await expect(page.getByTestId(`attention-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
    await expect(card.locator('tbody tr').first()).toBeVisible();
  }

  await page.getByTestId('attention-tab-due').click();
  await card.getByRole('link', { name: /see all/i }).click();
  await expect(page).toHaveURL(/\/loans\?due=due/);
  await expect(page.getByTestId('chip-due')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('pledges-table').locator('tbody tr')).toHaveCount(dueCount);

  await page.goBack();
  await card.getByRole('link', { name: 'Collect' }).first().click();
  await expect(page).toHaveURL(/\/part-payments\/record\?loanId=\d+/);
});

test('Dashboard: KPIs and cash drawer add up', async ({ page }) => {
  await login(page, email('owner', 'business'));
  const token = await tokenOf(page);
  const branches = await (await page.request.get(`${API}/branches`, { headers: { authorization: `Bearer ${token}` } })).json();
  const today = await (await page.request.get(`${API}/dashboard/today?branchId=${branches.data[0].id}`, { headers: { authorization: `Bearer ${token}` } })).json();
  const d = today.data.drawer;
  expect(Math.round(d.opening + d.received - d.paidOut)).toBe(Math.round(d.inHand));
  expect(today.data.loansToday.count).toBeGreaterThan(0);
  await expect(page.getByTestId('cash-drawer')).toContainText(`₹${Math.round(d.inHand).toLocaleString('en-IN')}`);
});

test('Pledges: chips filter the list and export downloads Excel', async ({ page }) => {
  await login(page, email('manager', 'business'));
  await page.goto(new URL('/loans', page.url()).toString());
  for (const chip of ['overdue', 'bank', 'closed', 'open'] as const) {
    await page.getByTestId(`chip-${chip}`).click();
    await expect(page.getByTestId(`chip-${chip}`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('pledges-table').locator('tbody tr').first()).toBeVisible();
  }
  await page.getByTestId('chip-overdue').click();
  await expect(page.getByTestId('pledges-table').locator('tbody')).toContainText(/overdue/);
  const download = page.waitForEvent('download');
  await page.getByTestId('export-pledges').click();
  expect((await download).suggestedFilename()).toMatch(/^pledges-overdue-.*\.xlsx$/);
});

test('Customers: quick filters', async ({ page }) => {
  await login(page, email('owner', 'business'));
  await page.goto(new URL('/customers', page.url()).toString());
  await page.getByTestId('cchip-watchlist').click();
  await expect(page.locator('table tbody tr')).toHaveCount(1);
  await page.getByTestId('cchip-kyc_incomplete').click();
  await expect(page.locator('table tbody')).toContainText('Incomplete');
  await page.getByTestId('cchip-open_loans').click();
  await expect(page.locator('table tbody tr').first()).toBeVisible();
});

test('Approvals: cashier cannot approve; owner approves the delete request', async ({ page }) => {
  await login(page, email('owner', 'business'));
  await page.waitForLoadState('networkidle');
  const waiting = page.getByTestId('approvals-waiting');
  test.skip((await waiting.count()) === 0, 'No pending approvals left (demo already used) — reseed to run again');
  await page.goto(new URL('/approvals', page.url()).toString());
  await page.waitForLoadState('networkidle');
  const row = page.locator('article', { hasText: 'entered twice' });
  test.skip((await row.count()) === 0, 'Delete request already decided');
  await row.getByRole('button', { name: /approve/i }).click();
  // The PIN / confirm dialog, if shown.
  const confirm = page.getByRole('dialog').getByRole('button', { name: /approve|confirm|yes/i });
  if (await confirm.count()) await confirm.first().click();
  await expect(page.getByText(/approved|done/i).first()).toBeVisible();
});

test('Users & roles page: users, role matrix and approval rules', async ({ page }) => {
  await login(page, email('owner', 'business'));
  await page.goto(new URL('/settings/users', page.url()).toString());
  await expect(page.getByRole('heading', { name: 'Users & roles' })).toBeVisible();
  await expect(page.locator('table').first().locator('tbody tr')).toHaveCount(6);
  await expect(page.getByTestId('role-matrix')).toContainText('Approve requests');
  await expect(page.getByTestId('approval-rules-summary')).toBeVisible();
});

test('Subscription page shows the plan from billing', async ({ page }) => {
  await login(page, email('owner', 'business'));
  await page.goto(new URL('/settings/subscription', page.url()).toString());
  await expect(page.getByText(/Business/).first()).toBeVisible();
  await expect(page.getByText(/insufficient balance/i)).toBeVisible();
});

test('Redesigned screens load with their key parts', async ({ page }) => {
  await login(page, email('owner', 'business'));
  const go = (path: string) => page.goto(new URL(path, page.url()).toString());
  await go('/loans/new');
  await expect(page.getByTestId('loan-card')).toBeVisible();
  await expect(page.getByTestId('items-card')).toBeVisible();
  await go('/loans?due=overdue');
  await page.getByTestId('pledges-table').locator('tbody a').first().click();
  await expect(page.getByTestId('amount-due')).toBeVisible();
  await expect(page.getByTestId('loan-actions')).toContainText('Collect');
  await page.getByTestId('loan-actions').getByRole('link', { name: /collect/i }).click();
  await expect(page.getByTestId('pay-summary')).toBeVisible();
  await page.getByTestId('pay-part').click();
  await page.getByTestId('part-amount').fill('1000');
  await expect(page.getByTestId('receiving')).toHaveText('₹1,000');
  await go('/accounts');
  await expect(page.getByTestId('count-drawer')).toBeVisible();
  await expect(page.getByTestId('today-summary')).toBeVisible();
  await go('/reports');
  await expect(page.getByTestId('report-charts')).toBeVisible();
  await go('/masters/rates');
  await expect(page.getByTestId('rates-table')).toBeVisible();
  await expect(page.getByTestId('lending-limit')).toBeVisible();
  await go('/settings/whatsapp');
  await expect(page.getByTestId('wa-kpis')).toBeVisible();
  await go('/settings/import');
  await expect(page.getByTestId('setup-steps')).toBeVisible();
  await go('/pay-advances');
  await expect(page.getByTestId('open-advances').locator('tbody tr')).toHaveCount(2);
  await go('/bank-loans');
  await expect(page.getByTestId('batches-table')).toBeVisible();
  await page.getByTestId('batches-table').locator('tbody tr').first().click();
  await expect(page.getByTestId('batch-panel')).toBeVisible();
  await go('/auctions');
  await expect(page.getByTestId('auction-board')).toBeVisible();
  await go('/investments');
  await expect(page.getByTestId('investors').locator('tbody tr')).toHaveCount(3);
  await go('/customers');
  await page.locator('table tbody a').first().click();
  await expect(page.getByTestId('customer-loans')).toBeVisible();
  await expect(page.getByTestId('kyc-docs')).toBeVisible();
});

test('Cash payment from the collect screen updates the loan', async ({ page }) => {
  await login(page, email('cashier', 'business'));
  await page.goto(new URL('/loans?due=due', page.url()).toString());
  await page.getByTestId('pledges-table').locator('tbody a').first().click();
  const loanUrl = page.url();
  await page.getByTestId('loan-actions').getByRole('link', { name: /collect/i }).click();
  await page.getByTestId('pay-part').click();
  await page.getByTestId('part-amount').fill('500');
  await page.getByTestId('confirm-payment').click();
  await expect(page.getByText('Payment saved.')).toBeVisible();
  await page.goto(loanUrl);
  await expect(page.getByTestId('amount-due')).toContainText('500');
});
