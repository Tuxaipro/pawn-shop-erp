import { defineConfig } from 'vitest/config';

// Integration tests need a migrated PostgreSQL database:
//   TEST_DATABASE_URL=postgresql://pawn:pawn@localhost:5432/pawn_erp_test npm run test:integration
// They are skipped when TEST_DATABASE_URL is not set. Never point this at production data.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests-integration/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
