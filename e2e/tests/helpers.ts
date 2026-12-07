import { expect, type Page } from '@playwright/test';

export const ERP = process.env.ERP_URL ?? 'http://localhost:5174';
export const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:5175';
export const API = process.env.API_URL ?? 'http://localhost:3002/api/v1';
export const SITE = process.env.SITE_URL ?? 'http://localhost:3010';
/** MPIN of every demo login from the demo seed (pawn-ts prisma/seed-demo.ts; local use only). */
export const DEMO_MPIN = '482916';

type Plan = 'starter' | 'business' | 'enterprise';
const PLAN_NO: Record<Plan, number> = { starter: 1, business: 2, enterprise: 3 };
/** Login number within each demo shop, in the order seed-demo.ts creates them (owner first). */
const ROLE_NO: Record<Plan, Record<string, number>> = {
  starter: { owner: 1, cashier: 2 },
  business: { owner: 1, manager: 2, cashier: 3, appraiser: 4, accountant: 5, auditor: 6 },
  enterprise: { owner: 1, manager: 2, cashier: 3, appraiser: 4, accountant: 5, auditor: 6, 'manager.suresh': 7, 'cashier.divya': 8, 'manager.karthik': 9 },
};

export interface DemoLogin {
  shop: string;
  mobile: string;
}

/** A demo staff login: the shop code and the seeded mobile number (98 + shop + 00000 + login). */
export function demoLogin(role: string, plan: Plan): DemoLogin {
  const n = ROLE_NO[plan][role];
  if (!n) throw new Error(`No demo ${role} in ${plan}`);
  return { shop: `demo-${plan}`, mobile: `98${PLAN_NO[plan]}00000${String(n).padStart(2, '0')}` };
}
/** Kept under its old name so the specs read the same. */
export const email = demoLogin;

export async function login(page: Page, user: DemoLogin, mpin = DEMO_MPIN) {
  await page.goto(`${ERP}/login`);
  // On the shared address the page asks for the shop code; on a shop sub-domain it does not.
  const shop = page.getByTestId('login-shop');
  if (await shop.isVisible({ timeout: 2_000 }).catch(() => false)) await shop.fill(user.shop);
  await page.getByTestId('login-mobile').fill(user.mobile);
  await page.getByTestId('login-mpin').fill(mpin);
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
