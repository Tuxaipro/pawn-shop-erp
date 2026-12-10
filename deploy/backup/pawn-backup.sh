#!/usr/bin/env bash
# Pawn ERP nightly backup (SaaS / PM2 server).
#   - pg_dump (custom format) of the shop database (pawn_erp) and the control-plane database (pawn_admin)
#   - tar.gz of the local file storage (customer photos, KYC, documents) when STORAGE_DRIVER=local
#   - deletes backups older than KEEP_DAYS
#
# Configuration comes from the environment only; nothing secret is stored in this file.
#   PAWN_DATABASE_URL    shop DB, e.g. postgresql://pawn@127.0.0.1:5432/pawn_erp        (required)
#   ADMIN_DATABASE_URL   control plane DB, e.g. postgresql://pawn@127.0.0.1:5432/pawn_admin (optional; skipped if empty)
#   BACKUP_DIR           default /var/backups/pawn-erp
#   KEEP_DAYS            default 14
#   APP_DIR              default /var/www/pawn-shop-erp
#   STORAGE_LOCAL_PATH   default $APP_DIR/pawn-ts/storage (same default as the API: ./storage under pawn-ts)
#   BACKUP_ENV_FILE      optional file (chmod 600, owned by the backup user) that sets the above
#
# Passwords: leave them out of the URLs and put them in ~/.pgpass of the user running this
# (chmod 600, line format host:port:db:user:password). A password inside a URL shows up in `ps`.
# Prisma-style "?schema=public" is stripped automatically (pg_dump does not accept it).
#
# !! DATA_ENCRYPTION_KEY (and the admin API's key, JWT/entitlement keys) are NOT in these dumps.
# !! Aadhaar numbers and WhatsApp tokens in the database are encrypted with DATA_ENCRYPTION_KEY:
# !! a restore is useless without it. Keep a copy of the key separately and safely (password
# !! manager / sealed offline copy) - never in the same place as the backup files.
#
# Cron (as a user that can read the storage folder and has ~/.pgpass), every night at 02:30:
#   30 2 * * * BACKUP_ENV_FILE=/etc/pawn-erp/backup.env /var/www/pawn-shop-erp/deploy/backup/pawn-backup.sh >> /var/log/pawn-erp/backup.log 2>&1
#
# ---------------------------------------------------------------------------------------------
# RESTORE (test this regularly on a spare machine, not on production):
#   1. Stop writers:  pm2 stop pawn-erp-api pawn-erp-worker pawn-admin-api pawn-admin-worker
#   2. Databases (target DB must exist and be empty, or use --clean):
#        createdb -O pawn pawn_erp_restore
#        pg_restore --no-owner --role=pawn -d pawn_erp_restore   /var/backups/pawn-erp/pawn_erp-YYYYmmdd-HHMMSS.dump
#        pg_restore --no-owner --role=pawn -d pawn_admin_restore /var/backups/pawn-erp/pawn_admin-YYYYmmdd-HHMMSS.dump
#      (or, to overwrite in place: pg_restore --clean --if-exists --no-owner -d pawn_erp <dump>)
#   3. Files:  tar -xzf /var/backups/pawn-erp/storage-YYYYmmdd-HHMMSS.tar.gz -C /var/www/pawn-shop-erp/pawn-ts
#      (the archive holds the "storage" folder itself)
#   4. Put the SAME DATA_ENCRYPTION_KEY back in pawn-ts/.env and admin-api/.env, point DATABASE_URL
#      at the restored databases, then: pm2 start ecosystem.config.cjs
#   5. Check: curl -fsS https://<api-host>/api/v1/health and sign in to one shop.
# ---------------------------------------------------------------------------------------------
set -euo pipefail
umask 077

if [ -n "${BACKUP_ENV_FILE:-}" ]; then
  # shellcheck disable=SC1090
  . "$BACKUP_ENV_FILE"
fi

: "${PAWN_DATABASE_URL:?set PAWN_DATABASE_URL (shop database URL, no password - use ~/.pgpass)}"
ADMIN_DATABASE_URL="${ADMIN_DATABASE_URL:-}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/pawn-erp}"
KEEP_DAYS="${KEEP_DAYS:-14}"
APP_DIR="${APP_DIR:-/var/www/pawn-shop-erp}"
STORAGE_LOCAL_PATH="${STORAGE_LOCAL_PATH:-$APP_DIR/pawn-ts/storage}"

STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

log() { echo "[$(date '+%F %T')] $*"; }

# Remove the Prisma-only "schema" query parameter; keep others such as sslmode.
pg_url() {
  local url="$1" base query
  case "$url" in
    *\?*) base="${url%%\?*}"; query="${url#*\?}" ;;
    *) echo "$url"; return ;;
  esac
  query="$(printf '%s' "$query" | tr '&' '\n' | grep -v '^schema=' | paste -sd '&' - || true)"
  if [ -n "$query" ]; then echo "$base?$query"; else echo "$base"; fi
}

dump_db() {
  local name="$1" url="$2" out
  out="$BACKUP_DIR/$name-$STAMP.dump"
  log "pg_dump $name -> $out"
  pg_dump --format=custom --compress=6 --no-owner --file="$out.part" --dbname="$(pg_url "$url")"
  mv "$out.part" "$out"
}

dump_db pawn_erp "$PAWN_DATABASE_URL"

if [ -n "$ADMIN_DATABASE_URL" ]; then
  dump_db pawn_admin "$ADMIN_DATABASE_URL"
else
  log "ADMIN_DATABASE_URL not set - control-plane database skipped"
fi

if [ -d "$STORAGE_LOCAL_PATH" ]; then
  out="$BACKUP_DIR/storage-$STAMP.tar.gz"
  log "archive $STORAGE_LOCAL_PATH -> $out"
  tar -czf "$out.part" -C "$(dirname "$STORAGE_LOCAL_PATH")" "$(basename "$STORAGE_LOCAL_PATH")"
  mv "$out.part" "$out"
else
  log "storage folder $STORAGE_LOCAL_PATH not found - skipped (fine if STORAGE_DRIVER=s3; back up the bucket with versioning instead)"
fi

# Optional off-site copy. Uncomment ONE and configure the tool's own credentials outside this file.
# rclone copy "$BACKUP_DIR" remote:pawn-erp-backups --include "*-$STAMP.*"
# aws s3 cp "$BACKUP_DIR" "s3://CHANGE_ME-backup-bucket/pawn-erp/" --recursive --exclude "*" --include "*-$STAMP.*"

log "deleting backups older than $KEEP_DAYS days"
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '*.dump' -o -name '*.tar.gz' -o -name '*.part' \) -mtime +"$KEEP_DAYS" -print -delete

log "done"
