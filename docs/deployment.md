# Deployment

> **Never run these against a production database:** `npm run setup`, `npm run db:seed`,
> `npm run db:reset`, `npm run seed:demo` (or `seed:demo:erp-only` / `db:seed-demo`). They load
> sample or demo data and can overwrite or mix with real records. In production use only
> `node dist/cli/migrate.js` (shop API) and `npm run db:migrate:prod` (admin API). Take a backup
> (`deploy/backup/pawn-backup.sh`) before every upgrade.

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
Create the ten customer templates listed under Notifications → Templates in WhatsApp Manager
(same names and variable order, category Utility; `pawn_portal_otp` may need category
Authentication), then mark each Approved in the app:

`pawn_loan_created`, `pawn_interest_due`, `pawn_interest_due_link`, `pawn_payment_received`,
`pawn_loan_closed`, `pawn_margin_alert`, `pawn_auction_notice`, `pawn_auction_refund`,
`pawn_vault_release_ok`, `pawn_portal_otp`.

The control plane (admin API) sends five more from the platform number — create these too:
`pe_signup_otp`, `pe_predebit_notice`, `pe_payment_failed`, `pe_signup_resume`,
`pe_mandate_revoked` (exact text and variables: `admin-api/src/lib/whatsapp.ts`). A shop can switch to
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

### SaaS server with PM2 + nginx

Code in `/var/www/pawn-shop-erp`, logs in `/var/log/pawn-erp`.

| File | Purpose |
|---|---|
| `ecosystem.config.cjs` | PM2 apps: `pawn-erp-api`, `pawn-erp-worker` (shop), `pawn-admin-api`, `pawn-admin-worker` (control plane, port 3010, DB `pawn_admin`). |
| `deploy/logrotate/pawn-erp` | logrotate for `/var/log/pawn-erp/*.log` (or use `pm2-logrotate`, commands in `ecosystem.config.cjs`). |
| `deploy/nginx/conf.d/pawn-erp-ratelimit.conf` | Shared rate-limit zones; copy to `/etc/nginx/conf.d/` before the vhosts. |
| `deploy/nginx/ps.cyberzio.com`, `psapi.cyberzio.com` | Shop web app and shop API. |
| `deploy/nginx/www.example.com` | Admin API + landing / signup pages (proxied to port 3010). |
| `deploy/nginx/admin.example.com` | Admin panel (`admin-web/dist`), `/v1` proxied to port 3010. |
| `deploy/nginx/wildcard-shop.example.com` | Optional: one sub-domain per shop (`ERP_APP_URL=https://{slug}.example.com`); needs a DNS-01 wildcard certificate (certbot steps in the file). |
| `deploy/backup/pawn-backup.sh` | Nightly backup; cron line and restore steps in the file header. |

The `example.com` names are placeholders: replace them (and rename the files) once the domains
are chosen. Every vhost sends HSTS, `X-Content-Type-Options: nosniff`, `Referrer-Policy` and
`X-Frame-Options`.

Rate limits (per client IP, `429` when exceeded):

| Zone | Limit | Endpoints |
|---|---|---|
| `pe_login` | 10/min, burst 10 | `/api/v1/auth/login`, `/auth/handoff`, `/auth/me/mpin`, `/api/v1/portal/<shop>/otp` and `/verify`; `/v1/public/signup/otp`, `/v1/public/signin`, `/v1/admin/auth/login`, `/login/totp`, `/totp/enable`, `/mpin` |
| `pe_public` | 60/min, burst 30–60 | rest of `/api/v1/portal/`, `/api/v1/auth/`, `/v1/public/`, `/v1/admin/auth/` |

Behind Cloudflare or a load balancer, restore the real client IP first (see the zone file).

Upgrade, in order: back up → `git pull` → `npm ci && npm run build` in each app →
`node dist/cli/migrate.js` (pawn-ts) and `npm run db:migrate:prod` (admin-api) →
`pm2 reload ecosystem.config.cjs`.

### Backups

`deploy/backup/pawn-backup.sh` dumps `pawn_erp` and `pawn_admin` (`pg_dump -Fc`) and archives the
local file storage (`STORAGE_LOCAL_PATH`, default `pawn-ts/storage`), keeping `KEEP_DAYS` (14)
days. Database URLs come from `PAWN_DATABASE_URL` / `ADMIN_DATABASE_URL` (passwords in
`~/.pgpass`, not in the URL). An off-site upload hook (rclone / S3) is commented in the script.
**`DATA_ENCRYPTION_KEY` is not in the dumps** — keep it separately and safely; a restore cannot
read encrypted data without it.

### Docker images

| Image | Build |
|---|---|
| Shop API / worker | `docker build -t pawn-erp-api ./pawn-ts` |
| Shop web | `docker build -t pawn-erp-web ./pawn-erp` (`--build-arg VITE_API_URL=...`) |
| Admin API / worker | `docker build --build-context landing=./landing -t pawn-admin-api ./admin-api` — runs `prisma migrate deploy` + base seed on start unless `RUN_MIGRATIONS=false` (set it on the worker, `command: ["node", "dist/worker.js"]`). Compose: `additional_contexts: { landing: ./landing }`. |
| Admin web | `docker build -t pawn-admin-web ./admin-web` (`--build-arg VITE_ADMIN_API_URL=...`, default `/v1`, proxied to `admin-api:3010`) |

## CI

`.github/workflows/ci.yml` (every push and pull request, Node from `.nvmrc`):

- `pawn-ts`: `npm ci`, `tsc --noEmit`, `typecheck:prisma`, unit tests (database mocked), build.
- `pawn-erp`: `npm ci`, `i18n:check`, build (includes `tsc --noEmit`).
- `admin-api`: `npm ci`, `tsc --noEmit`, unit tests, build.
- `admin-web`: install (no lock file yet), build (includes `tsc --noEmit`).
- `integration`: PostgreSQL 16 service (throwaway CI password); shop migrations on an empty
  database, schema/migration drift check, shop and control-plane integration tests.
- `docker`: builds the four images (not pushed).
