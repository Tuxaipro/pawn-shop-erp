import { expect, type Page } from '@playwright/test';

export const ERP = process.env.ERP_URL ?? 'http://localhost:5174';
export const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:5175';
export const API = process.env.API_URL ?? 'http://localhost:3002/api/v1';
export const SITE = process.env.SITE_URL ?? 'http://localhost:3010';
/** Demo logins from the demo seed (local use only). */
export const DEMO_PASSWORD = 'Demo-pass-123';

export const email = (role: string, plan: 'starter' | 'business' | 'enterprise') => `${role}@demo-${plan}.test`;

export async function login(page: Page, user: string, password = DEMO_PASSWORD) {
  await page.goto(`${ERP}/login`);
  await page.fill('input[type=email]', user);
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  await expect(page.getByTestId('dashboard')).toBeVisible();
}

/** Labels of the links in the sidebar. */
export async function navLabels(page: Page) {
  const nav = page.getByRole('navigation', { name: /main menu/i });
  await expect(nav).toBeVisible();
  // Plan features and module settings load after sign-in; read the menu once they have.
  await page.waitForLoadState('networkidle');
  return (await nav.getByRole('link').allInnerTexts()).map((s) => s.replace(/\s*\d+$/, '').trim());
}

/** The signed-in user's API token (kept in localStorage by the app). */
export async function tokenOf(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      const v = localStorage.getItem(k) ?? '';
      if (/^ey[\w-]+\.[\w-]+\.[\w-]+$/.test(v)) return v;
    }
    return null;
  });
  expect(token, 'auth token in storage').toBeTruthy();
  return token!;
}
