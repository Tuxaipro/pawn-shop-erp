#!/usr/bin/env node
// Runs the API, background worker (pawn-ts) and UI (pawn-erp) dev servers together. Ctrl+C stops all.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// `listens`: the port the app serves. If something already listens there (the stack is already
// running, e.g. from a terminal), that copy keeps serving it and this one is not started, so
// two APIs never share 3002. `with` ties a worker to its API: no second worker either.
const apps = [
  { name: 'api', color: '\x1b[35m', cwd: path.join(root, 'pawn-ts'), port: '3002', listens: 3002 },
  // Optional: if the worker stops, the API and UI keep running (messages just aren't sent).
  { name: 'worker', color: '\x1b[33m', cwd: path.join(root, 'pawn-ts'), script: 'worker', optional: true, with: 'api' },
  // Optional: if 5174 is taken by another copy of the shop app (e.g. an editor's), that one serves it.
  { name: 'web', color: '\x1b[36m', cwd: path.join(root, 'pawn-erp'), optional: true, listens: 5174 },
];

// Control plane (admin app, signup, billing): started too once it is installed and has its .env.
if (existsSync(path.join(root, 'admin-api', 'node_modules')) && existsSync(path.join(root, 'admin-api', '.env'))) {
  apps.push(
    { name: 'admin-api', color: '\x1b[32m', cwd: path.join(root, 'admin-api'), optional: true, listens: 3010 },
    { name: 'admin-worker', color: '\x1b[32m', cwd: path.join(root, 'admin-api'), script: 'worker', optional: true, with: 'admin-api' }
  );
  if (existsSync(path.join(root, 'admin-web', 'node_modules'))) {
    apps.push({ name: 'admin-web', color: '\x1b[34m', cwd: path.join(root, 'admin-web'), optional: true, listens: 5175 });
  }
}

for (const app of apps) {
  if (!existsSync(path.join(app.cwd, 'node_modules'))) {
    console.error(`\x1b[31m${app.name}: dependencies missing — run "npm run setup" first.\x1b[0m`);
    process.exit(1);
  }
}
if (!existsSync(path.join(root, 'pawn-ts', '.env'))) {
  console.error('\x1b[31mpawn-ts/.env missing — run "npm run setup" first.\x1b[0m');
  process.exit(1);
}

/** True when something already accepts connections on localhost:port (IPv4 or IPv6: vite may use either). */
async function portInUse(port) {
  return (await portOpen(port, '127.0.0.1')) || (await portOpen(port, '::1'));
}

function portOpen(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.setTimeout(800);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(false));
  });
}

const skipped = new Set();
for (const app of apps) {
  if (app.listens && (await portInUse(app.listens))) skipped.add(app.name);
  else if (app.with && skipped.has(app.with)) skipped.add(app.name);
}
for (const name of skipped) {
  const app = apps.find((a) => a.name === name);
  const why = app.listens ? `port ${app.listens} is already in use` : `its ${app.with} is already running`;
  console.log(`${app.color}[${name}]\x1b[0m already running (${why}) — using that one.`);
}
const toStart = apps.filter((a) => !skipped.has(a.name));
if (toStart.length === 0) {
  console.log('Everything is already running. Shop app: http://localhost:5174');
  // Stay alive so a preview tool that launched this keeps its session; Ctrl+C exits.
  setInterval(() => {}, 1 << 30);
}

const children = [];
let shuttingDown = false;

function prefixLines(app, stream, out) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) out.write(`${app.color}[${app.name}]\x1b[0m ${line}\n`);
  });
  stream.on('end', () => buf && out.write(`${app.color}[${app.name}]\x1b[0m ${buf}\n`));
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}

for (const app of toStart) {
  // A PORT set for the whole stack (e.g. by a preview tool) must not reach every app: the shop API
  // gets 3002, and the control plane keeps the PORT from its own .env (3010).
  const env = { ...process.env, FORCE_COLOR: '1' };
  delete env.PORT;
  if (app.port) env.PORT = app.port;
  const child = spawn(npm, ['run', app.script ?? 'dev'], {
    cwd: app.cwd,
    shell: process.platform === 'win32',
    env,
  });
  prefixLines(app, child.stdout, process.stdout);
  prefixLines(app, child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (!shuttingDown && app.optional) {
      console.error(`\x1b[33m[${app.name}] stopped (code ${code}). The shop app keeps running.\x1b[0m`);
      return;
    }
    if (!shuttingDown) {
      console.error(`\x1b[31m[${app.name}] exited with code ${code} — stopping the other server.\x1b[0m`);
      shutdown(code ?? 1);
    }
  });
  children.push(child);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
