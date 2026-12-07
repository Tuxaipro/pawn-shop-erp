# Multi-tenancy

One database holds many shops (tenants). Every business table has a `tenant_id` column.
On-premise installs use the same code with a single shop (tenant 1).

## How a request is scoped

1. `authenticate` (src/middleware/auth.ts) verifies the token. Tokens carry `tenantId`;
   tokens issued before this change are rejected and the user signs in again.
2. It checks the shop is `active`, loads the shop's branch ids, and runs the rest of the
   request inside `runWithTenant(tenantId, …)` (src/lib/tenant-context.ts, AsyncLocalStorage).
3. `prisma` (src/lib/prisma.ts) is a client extension. For every model with `tenantId` it:
   - adds `tenantId` to the `where` of every read, update, delete, count and aggregate;
   - stamps `tenantId` on every created row, including nested creates;
   - limits nested `connect` to rows of the same shop;
   - refuses writes whose foreign keys (e.g. `branchId`, `customerId`) point at another
     shop's rows (`CROSS_TENANT_REFERENCE`);
   - refuses to run at all when no shop is selected (`TENANT_CONTEXT_MISSING`).
4. `resolveBranchId` only accepts branches of the current shop (`BRANCH_FORBIDDEN`).

Database fail-safe: the `tenant_id` column default reads the `app.tenant_id` session setting,
which the app never sets. An insert that somehow skips the extension gets NULL and is rejected.

Shared reference tables without `tenant_id`: `tenants`, `master_purity`,
`master_loan_condition`, `master_loan_customer_type` (fixed codes used by validation).

## Rules for new code

- Import `prisma` from `src/lib/prisma.ts`. Use `basePrisma` only for platform code that must
  see every shop (login lookup by email, tenant provisioning, admin panel), and say why.
- Raw SQL (`$queryRaw`, `$executeRaw`) is **not** scoped. Add `tenant_id = ${requireTenantId()}`
  yourself, or avoid raw SQL.
- Background jobs and scripts must wrap their work in `runWithTenant(id, …)` per shop, or
  `runAsSystem(…)` for platform-wide work.
- After adding a relation to `schema.prisma`, run `npm run db:generate` (it regenerates
  `src/lib/tenant-fks.generated.ts`). `npm test` fails if that file is out of date.
- Per-shop uniqueness: unique keys on tenant tables include `tenantId`
  (e.g. `@@unique([tenantId, code])`).

## Not done yet

- **Row-level security (RLS) in PostgreSQL.** The extension is the enforcement layer today.
  RLS would need `SET app.tenant_id` on every connection/transaction; planned together with
  the background worker (Phase 2) so jobs and requests share one approach.
- **Composite foreign keys** (`(branch_id, tenant_id)`): replaced by the write-time
  foreign-key check above, because Prisma migrate cannot model them.

## Tests

- `tests/tenant-scope.test.ts` — query rewriting (no database).
- `tests-integration/tenant-isolation.test.ts` — two shops in a real database:
  `TEST_DATABASE_URL=postgresql://… npm run test:integration` (use a throwaway database).
