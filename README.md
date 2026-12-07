# Pawn ERP

Modern pawn shop ERP — Node.js API, React UI, PostgreSQL.

## Modules

Built in order: **Customers → Loans → Interest → Renewal → Repledge → Auction → Inventory → Accounts → Reports**.

## Project layout

| Folder     | What it is |
|------------|------------|
| `pawn-ts`  | Backend API — Node.js, Express 5, Prisma, PostgreSQL |
| `pawn-erp` | Frontend — React 19, Vite, Tailwind |
| `scripts`  | Local setup / dev runner (no extra dependencies) |

## Run locally

**Prerequisites:** Node.js 20+ and either Docker (recommended) or PostgreSQL 16.

```bash
npm run setup   # starts Postgres (Docker), creates pawn-ts/.env, installs deps, applies migrations, seeds data
npm run dev     # starts API + UI together (Ctrl+C stops both)
```

| Service  | URL |
|----------|-----|
| Frontend | http://localhost:5174 |
| API      | http://localhost:3002/api/v1 |

Default logins (from the seed):

Staff sign in with their mobile number and a 6-digit MPIN; there is no email anywhere in the app.
Every seeded login uses the MPIN `482916` (local use only). Open the shop's own address,
`http://default.localhost:5175` (see `.claude/launch.json`), or the shared address with shop code `default`.

| User | Mobile |
|------|--------|
| Owner (Super Admin) | 9876500001 |
| Branch manager (Main) | 9876500002 |
| Branch manager (North) | 9876500003 |
| Cashier (Main) | 9876500004 |

### Without Docker

Create the database in your own PostgreSQL, then run setup with `--no-docker`:

```sql
CREATE USER pawn WITH PASSWORD 'pawn' CREATEDB;
CREATE DATABASE pawn_erp OWNER pawn;
```

```bash
npm run setup -- --no-docker
```

If your database uses different credentials, edit `DATABASE_URL` in `pawn-ts/.env`.

### Other commands (from the project root)

| Command | Does |
|---------|------|
| `npm run dev:api` / `npm run dev:web` | Run only one side |
| `npm run db:up` / `npm run db:down` | Start / stop the Docker Postgres |
| `npm run db:migrate` | Apply pending database migrations |
| `npm run db:reset` | Apply migrations and re-run the seed |
| `npm test` | Backend unit tests |
| `npm --prefix pawn-ts run test:integration` | Tenant-isolation tests (needs `TEST_DATABASE_URL`, a throwaway database) |

### Manual steps (equivalent to `npm run setup`)

```bash
docker compose up -d
cd pawn-ts && cp .env.example .env && npm install && npm run db:migrate && npm run db:seed && npm run dev
cd pawn-erp && npm install && npm run dev
```

The UI's Vite dev server proxies `/api` to `http://localhost:3002`, so no frontend env file is needed.
To point the UI at another API, set `VITE_API_URL` (e.g. in `pawn-erp/.env.local`).

### Upgrading an existing database

Databases created before migrations existed are upgraded with `npm run db:migrate` — back up
first and read [docs/deployment.md](docs/deployment.md). All existing data becomes shop 1;
everyone has to sign in again.

More: [Deployment & on-premise install](docs/deployment.md) · [Multi-tenancy rules](docs/multi-tenancy.md)

### Troubleshooting

- **`@prisma/client did not initialize yet`** — run `npm install` (or `npx prisma generate`) in `pawn-ts`.
- **Port 5432 already in use** — another Postgres is running; either stop it or use it with `--no-docker`.
- **Login fails / 500 errors** — check the `[api]` lines in the `npm run dev` output; usually the database isn't up or wasn't seeded (`npm run db:reset`).

Legacy PHP system is preserved under `legacy/` (not tracked in git).
