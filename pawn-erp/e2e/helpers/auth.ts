import { Page, expect } from '@playwright/test';
import { TEST_ADMIN } from './api';

export async function loginAsAdmin(page: Page) {
  await page.goto('/login');
  // On the shared address (no shop sub-domain) the login page asks for the shop code.
  const shop = page.getByTestId('login-shop');
  if (await shop.isVisible({ timeout: 2_000 }).catch(() => false)) await shop.fill(TEST_ADMIN.shop);
  await page.getByTestId('login-mobile').fill(TEST_ADMIN.mobile);
  await page.getByTestId('login-mpin').fill(TEST_ADMIN.mpin);
  await page.getByTestId('login-submit').click();
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15_000 });
}

export async function openMasterData(page: Page) {
  await page.goto('/masters/categories');
  await expect(page).toHaveURL(/\/masters/);
}

export { uniqueName } from './fixtures';
