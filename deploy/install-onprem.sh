#!/usr/bin/env sh
# On-premise installer: checks Docker, writes .env with random secrets (first run only),
# then builds and starts the database, API and web UI.
# Usage (from the project root): sh deploy/install-onprem.sh
set -eu
cd "$(dirname "$0")/.."

command -v docker >/dev/null 2>&1 || { echo "Docker is required: https://docs.docker.com/engine/install/"; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is required."; exit 1; }

rand() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

if [ ! -f .env ]; then
  cp deploy/onprem.env.example .env
  sed -i.bak \
    -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(rand 16)/" \
    -e "s/^JWT_SECRET=.*/JWT_SECRET=$(rand 32)/" \
    -e "s/^FILE_URL_SECRET=.*/FILE_URL_SECRET=$(rand 32)/" \
    -e "s/^DATA_ENCRYPTION_KEY=.*/DATA_ENCRYPTION_KEY=$(rand 32)/" \
    -e "s/^WA_WEBHOOK_VERIFY_TOKEN=.*/WA_WEBHOOK_VERIFY_TOKEN=$(rand 16)/" \
    -e "s/^ADMIN_SECURITY_PIN=.*/ADMIN_SECURITY_PIN=$(od -An -tu4 -N4 /dev/urandom | tr -d ' ' | cut -c1-6)/" \
    .env && rm -f .env.bak
  chmod 600 .env
  echo "Created .env with new secrets. Keep a copy somewhere safe: without DATA_ENCRYPTION_KEY, Aadhaar numbers cannot be read."
else
  echo "Keeping existing .env"
fi

mkdir -p licence
[ -f licence/licence.json ] || echo "Note: put the licence.json from Cyberzio in ./licence/ (the app runs, but reports the licence as missing)."

docker compose -f docker-compose.onprem.yml up -d --build
echo
echo "Started. Open $(grep '^PUBLIC_URL=' .env | cut -d= -f2-)"
echo "First time only, create the shop and the owner's login:"
echo "  docker compose -f docker-compose.onprem.yml exec -e SHOP_OWNER_PASSWORD='<password>' api \\"
echo "    node dist/cli/create-shop.js --slug default --name '<Shop name>' --owner-name '<Owner>' --owner-email '<email>'"
