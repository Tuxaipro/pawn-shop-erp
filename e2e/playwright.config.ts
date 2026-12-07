import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests against running dev servers and the demo data:
 *   admin-api `npm run seed:demo`, then pawn-ts `npm run db:seed-demo`.
 * URLs can be changed with ERP_URL, ADMIN_URL and SITE_URL.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
