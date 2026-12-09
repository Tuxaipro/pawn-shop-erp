import { deliver, setTransport, type ChangeEvent } from './event-bus.js';

/**
 * Postgres LISTEN/NOTIFY bridge, so changes reach streams in every API process and
 * changes made by the worker process reach them too.
 *
 * Uses the `pg` driver (already installed for pg-boss) on one dedicated connection.
 * If it cannot connect, events stay in this process only and it retries with backoff.
 * Turn off with LIVE_EVENTS_PG=false (single API process; worker changes then are not sent).
 */
const CHANNEL = 'pawn_changes';

interface PgClient {
  connect(): Promise<void>;
  query(text: string, values?: unknown[]): Promise<unknown>;
  end(): Promise<void>;
  on(event: 'notification', fn: (msg: { channel: string; payload?: string }) => void): void;
  on(event: 'error' | 'end', fn: (err?: Error) => void): void;
}
type PgModule = { Client: new (cfg: { connectionString: string }) => PgClient };

let started = false;
let enabled = false;
let connected = false;
let retryMs = 1000;
let waiters: Array<() => void> = [];

/** Start once per process; safe to call on every request. */
export function startPgBridge() {
  if (started) return;
  started = true;
  if (process.env.LIVE_EVENTS_PG === 'false' || !process.env.DATABASE_URL) return;
  enabled = true;
  void connect();
}

/**
 * Resolves true once the bridge is connected (false when it is turned off or not up in time).
 * The worker waits for this so its first events go to the API processes, not only to itself.
 */
export function bridgeReady(timeoutMs = 10_000): Promise<boolean> {
  if (connected) return Promise.resolve(true);
  if (!enabled) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      waiters = waiters.filter((w) => w !== done);
      resolve(false);
    }, timeoutMs);
    timer.unref?.();
    waiters.push(done);
  });
}

let pgClientClass: PgModule['Client'] | null = null;

async function loadDriver() {
  if (pgClientClass) return pgClientClass;
  const name = 'pg'; // variable name: pg ships no types here
  const mod = (await import(name)) as PgModule & { default?: PgModule };
  pgClientClass = mod.Client ?? mod.default!.Client;
  return pgClientClass;
}

async function connect() {
  let Client: PgModule['Client'];
  try {
    Client = await loadDriver();
  } catch {
    console.warn('[events] pg driver not found; live updates stay in this process.');
    return;
  }
  const c = new Client({ connectionString: process.env.DATABASE_URL! });
  let closed = false;
  // Single exit path per attempt, so a failure never schedules two retries.
  const onDown = (err?: Error) => {
    if (closed) return;
    closed = true;
    connected = false;
    setTransport(null);
    if (err) console.warn('[events] Postgres bridge down, live updates stay in this process:', err.message);
    void c.end().catch(() => {});
    scheduleRetry();
  };
  c.on('error', onDown);
  c.on('end', () => onDown());
  c.on('notification', (msg) => {
    if (msg.channel !== CHANNEL || !msg.payload) return;
    try {
      deliver(JSON.parse(msg.payload) as ChangeEvent);
    } catch {
      /* ignore bad payloads */
    }
  });
  try {
    await c.connect();
    await c.query(`LISTEN ${CHANNEL}`);
    retryMs = 1000;
    setTransport(async (event) => {
      await c.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify(event)]);
    });
    connected = true;
    const ready = waiters;
    waiters = [];
    ready.forEach((w) => w());
  } catch (err) {
    onDown(err as Error);
  }
}

function scheduleRetry() {
  const wait = retryMs;
  retryMs = Math.min(retryMs * 2, 60_000);
  setTimeout(() => void connect(), wait).unref();
}
