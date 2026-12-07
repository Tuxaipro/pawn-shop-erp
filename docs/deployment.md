# Deployment

## Database migrations

The schema is managed with Prisma migrations (`pawn-ts/prisma/migrations`). `prisma db push`
is retired.

| Command (in `pawn-ts`) | Use |
|---|---|
| `npm run db:migrate` | Apply pending migrations (dev). Baselines old databases automatically. |
| `node dist/cli/migrate.js` | Same, in production (the Docker image runs it on start). |
| `npm run db:migrate:dev -- --name <change>` | Create a new migration after editing `schema.prisma`. |
| `npm run db:migrate:status` | Show applied / pending migrations. |

### Upgrading a database created with `db push` (one time)

1. Back up: `pg_dump -Fc -d pawn_erp -f pawn_erp-before-migrations.dump`
2. `cd pawn-ts && npm install && npm run db:generate`
3. `npm run db:migrate` — records `0_init` as already applied (your current tables), then runs
   `1_multi_tenancy`, which adds `tenant_id` to every table and assigns all existing rows to
   shop 1 ("default").
4. Check: `npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   should print nothing and exit 0.
5. Everyone signs in again (old tokens have no shop id).

If step 3 fails on `0_init`, the database had drifted from the schema; restore the backup and
contact the developer with the error.

## Background worker

`pawn-ts/src/worker.ts` (pg-boss, jobs stored in the same database, schema `pgboss`) sends WhatsApp
messages every minute, queues interest-due reminders at 09:30 IST and scans at-risk loans at
08:15 IST. Run it next to the API: `npm run worker` (dev; `npm run dev` at the root starts it too),
`node dist/worker.js` (production; PM2 app `pawn-erp-worker`, Docker service `worker`).

## Encryption key

`DATA_ENCRYPTION_KEY` (32 bytes: `openssl rand -base64 32`) encrypts Aadhaar numbers and WhatsApp
access tokens. Required in production. **Back it up with the database backups** — encrypted data
cannot be read without it. `npm run db:migrate` encrypts any Aadhaar numbers still stored as plain
text, so set the key before running it on a real database.

## WhatsApp (Meta Cloud API)

Shared platform number (SaaS default), environment of the API and worker:

| Variable | From |
|---|---|
| `WA_PLATFORM_PHONE_NUMBER_ID`, `WA_PLATFORM_ACCESS_TOKEN` | WhatsApp Manager → API setup (use a permanent system-user token) |
| `WA_APP_SECRET` | Meta app → Settings → Basic (checks webhook signatures) |
| `WA_WEBHOOK_VERIFY_TOKEN` | any random string; enter the same in Meta's webhook settings |
| `WA_TEMPLATE_LANGUAGES` | languages your templates are approved in, e.g. `en,ta` |

Webhook URL for Meta: `https://<api-host>/api/v1/webhooks/whatsapp` (subscribe to `messages`).
Create the seven templates listed under Notifications → Templates in WhatsApp Manager (same names
and variable order, category Utility), then mark each Approved in the app. A shop can switch to
its own number under Settings → WhatsApp; on-premise installs always use their own number.

## Creating a shop

```bash
SHOP_OWNER_MPIN='<6 digits>' npx tsx src/cli/create-shop.ts \
  --name "Sri Lakshmi Bankers" --slug sri-lakshmi --owner-name "R. Kumar" --owner-mobile 98xxxxxxxx
```

Creates the shop, settings, first branch, commodity masters, interest slabs, GL accounts,
message templates and the owner's login (mobile number + 6-digit MPIN; the MPIN is read from the
environment so it stays out of shell history). The self-service signup flow calls the same code.

A locked-out owner, or a login made before mobile + MPIN sign-in:

```bash
LOGIN_MPIN='<6 digits>' npx tsx src/cli/reset-login.ts --shop sri-lakshmi --owner --mobile 98xxxxxxxx
```

## On-premise (one shop, customer's own machine)

Needs Docker with Compose v2.

```bash
sh deploy/install-onprem.sh            # writes .env with random secrets, builds, starts
docker compose -f docker-compose.onprem.yml exec -e SHOP_OWNER_MPIN='<6 digits>' api \
  node dist/cli/create-shop.js --slug default --name "<Shop>" --owner-name "<Owner>" --owner-mobile <mobile>
```

- Data: Docker volumes `pg_data` (database) and `file_storage` (photos, KYC). Back both up.
- Licence: put Cyberzio's `licence.json` in `./licence/` and set `LICENCE_PUBLIC_KEY` in `.env`.
  `/api/v1/health` reports `licence: valid | expired | invalid`. Enforcement comes later.
- Updating: pull the new code, then `docker compose -f docker-compose.onprem.yml up -d --build`
  (migrations run on start).

### Issuing a licence (Cyberzio only)

```bash
openssl genpkey -algorithm ed25519 -out licence-private.pem      # once; keep it secret
openssl pkey -in licence-private.pem -pubout -out licence-public.pem
cd pawn-ts && npx tsx scripts/licence-sign.ts --key ../licence-private.pem \
  --customer "Sri Lakshmi Bankers" --id LIC-2026-001 --branches 3 --expires 2027-12-31 > licence.json
```

## SaaS (Cyberzio-hosted)

Same images with `DEPLOYMENT_MODE=saas`. Recommended: AWS Mumbai (ap-south-1) for production —
RDS PostgreSQL 16, private S3 bucket for files (`STORAGE_DRIVER=s3`, block all public access),
API containers behind a load balancer; Hetzner for dev/staging.

Required production settings: `JWT_SECRET` (random, 32+ chars — the API refuses to start
otherwise), `FILE_URL_SECRET`, `DATABASE_URL`, `CORS_ORIGIN`.

## CI

`.github/workflows/ci.yml`: type checks, unit tests, migrations on an empty database,
schema/migration drift check, tenant-isolation integration tests, web build, Docker builds.
