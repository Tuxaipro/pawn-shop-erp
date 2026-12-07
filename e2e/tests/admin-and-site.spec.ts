import { expect, test } from '@playwright/test';
import { ADMIN, SITE } from './helpers';

const ADMIN_USER = process.env.ADMIN_EMAIL ?? 'owner@cyberzio.test';
const ADMIN_PASS = process.env.ADMIN_PASSWORD ?? 'Admin-pass-123';

test('Admin: overview and CRM show the demo clients and leads', async ({ page }) => {
  await page.goto(`${ADMIN}/login`);
  await page.fill('input[type=email]', ADMIN_USER);
  await page.fill('input[type=password]', ADMIN_PASS);
  await page.click('button[type=submit]');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Demo requests')).toBeVisible();
  await expect(page.getByText('Sri Murugan Bankers').first()).toBeVisible(); // failed debit
  await page.getByRole('link', { name: 'CRM & demos' }).click();
  await expect(page.getByText('Follow-ups due today')).toBeVisible();
  await expect(page.getByText('Why we lost (this month)')).toBeVisible();
  await expect(page.getByText('Price too high for one branch')).toBeVisible();
  await page.getByRole('link', { name: 'Clients' }).click();
  for (const shop of ['Kabilan Pawn Shop', 'Sri Murugan Bankers', 'Sri Lakshmi Gold Finance']) await expect(page.getByText(shop).first()).toBeVisible();
});

test('Landing: three plans, switch to yearly, demo form checks fields', async ({ page }) => {
  await page.goto(SITE);
  await expect(page.locator('#plans .plan')).toHaveCount(3);
  await expect(page.locator('#plans')).toContainText('₹999');
  await page.getByRole('button', { name: 'Yearly' }).click();
  await expect(page.locator('#plans')).toContainText('per year');
  await expect(page.locator('#plans a').first()).toHaveAttribute('href', /cycle=yearly/);
  await page.getByRole('button', { name: 'Request my demo' }).click();
  await expect(page.locator('#demoError')).toContainText(/fill your name/i);
  await page.getByRole('link', { name: 'Sign up', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: /create your account/i })).toBeVisible();
});
