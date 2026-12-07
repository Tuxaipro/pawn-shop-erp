#!/usr/bin/env node
// One-time local setup: database, env file, dependencies, schema, seed data.
// Usage: npm run setup            (from the project root)
//        npm run setup -- --no-docker   (use your own PostgreSQL instead of Docker)
import { execSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'pawn-ts');
const web = path.join(root, 'pawn-erp');
const useDocker = !process.argv.includes('--no-docker');

const step = (msg) => console.log(`\n\x1b[36m▸ ${msg}\x1b[0m`);
const fail = (msg) => {
  console.error(`\n\x1b[31m✖ ${msg}\x1b[0m\n`);
  process.exit(1);
};
const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', shell: true });

// 1. Node version
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) fail(`Node.js 20+ is required (found ${process.versions.node}).`);

// 2. .env
step('Checking pawn-ts/.env');
const envPath = path.join(api, '.env');
if (!existsSync(envPath)) {
  copyFileSync(path.join(api, '.env.example'), envPath);
  console.log('Created pawn-ts/.env from .env.example');
} else {
  console.log('pawn-ts/.env already exists — keeping it');
}

const dbUrl = /^DATABASE_URL\s*=\s*"?([^"\n]+)"?/m.exec(readFileSync(envPath, 'utf8'))?.[1];
if (!dbUrl) fail('DATABASE_URL is missing from pawn-ts/.env');
const { hostname, port } = new URL(dbUrl);
const dbHost = hostname || 'localhost';
const dbPort = Number(port || 5432);

// 3. PostgreSQL
function canConnect() {
  return new Promise((resolve) => {
    const s = net.connect({ host: dbHost, port: dbPort });
    s.setTimeout(1500);
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
    s.once('timeout', () => (s.destroy(), resolve(false)));
  });
}
async function waitForDb(seconds) {
  for (let i = 0; i < seconds; i++) {
    if (await canConnect()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

step(`Checking PostgreSQL at ${dbHost}:${dbPort}`);
if (await canConnect()) {
  console.log('PostgreSQL is reachable');
} else if (useDocker) {
  const docker = spawnSync('docker', ['compose', 'version'], { stdio: 'ignore', shell: true });
  if (docker.status !== 0) {
    fail(
      'PostgreSQL is not running and Docker Compose was not found.\n' +
        '  Either install Docker, or install PostgreSQL 16 and create the database:\n' +
        "    CREATE USER pawn WITH PASSWORD 'pawn' CREATEDB;\n" +
        '    CREATE DATABASE pawn_erp OWNER pawn;\n' +
        '  then re-run: npm run setup -- --no-docker'
    );
  }
  run('docker compose up -d postgres');
  console.log('Waiting for PostgreSQL to accept connections…');
  if (!(await waitForDb(60))) fail('PostgreSQL did not come up within 60s (check: docker compose logs postgres)');
  await new Promise((r) => setTimeout(r, 2000)); // let init scripts finish
} else {
  fail(`Cannot reach PostgreSQL at ${dbHost}:${dbPort}. Start it, or fix DATABASE_URL in pawn-ts/.env.`);
}

// 4. Dependencies (postinstall in pawn-ts runs `prisma generate`)
step('Installing API dependencies (pawn-ts)');
run('npm install', api);
step('Installing UI dependencies (pawn-erp)');
run('npm install', web);

// 5. Schema + seed
step('Applying database migrations');
run('npm run db:migrate', api);
step('Seeding default data (branch, users, masters)');
run('npm run db:seed', api);

console.log(`
\x1b[32m✔ Setup complete.\x1b[0m

  Start both servers:  npm run dev
  UI:   http://localhost:5174
  API:  http://localhost:3002/api/v1

  Login: http://default.localhost:5175 (or shop code default), mobile 9876500001, MPIN 482916
`);
