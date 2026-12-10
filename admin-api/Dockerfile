# Pawn ERP control plane (admin API + landing/signup pages + billing worker)
# The landing pages live in ../landing, outside this folder, so they are passed as a named
# build context (needs BuildKit, the default in Docker 23+):
#   docker build --build-context landing=./landing -t pawn-admin-api ./admin-api
# Compose:
#   build: { context: ./admin-api, additional_contexts: { landing: ./landing } }
# Worker: same image, command ["node", "dist/worker.js"] and RUN_MIGRATIONS=false.
FROM node:22-bookworm-slim AS build
WORKDIR /app/admin-api
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY prisma ./prisma
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY tsconfig.json ./
COPY src ./src
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# dist/app.js serves ../../landing, so the app sits in /app/admin-api and the pages in /app/landing.
WORKDIR /app/admin-api
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3010
COPY --from=build --chown=node:node /app/admin-api/node_modules ./node_modules
COPY --from=build --chown=node:node /app/admin-api/dist ./dist
COPY --from=build --chown=node:node /app/admin-api/prisma ./prisma
COPY --chown=node:node package.json ./
COPY --from=landing --chown=node:node . /app/landing
USER node
EXPOSE 3010
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply pending migrations + base seed (same as `npm run db:migrate:prod`), then start.
# Set RUN_MIGRATIONS=false to manage them yourself (and always for the worker).
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS\" != \"false\" ]; then npx prisma migrate deploy && node dist/cli/seed.js; fi && node dist/index.js"]
