import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { getAuthToken } from '../api/client';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';

/**
 * Server entity name (pawn-ts/src/modules/events/entities.ts) -> react-query key roots.
 * Only queries on screen refetch, so listing extra keys is cheap.
 */
export const ENTITY_QUERY_KEYS: Record<string, string[]> = {
  loans: ['loans', 'reloan', 'reports', 'registers'],
  payments: ['part-payments', 'renewals', 'interest', 'reports', 'registers'],
  customers: ['customers'],
  vault: ['vault'],
  approvals: ['approvals'],
  upi: ['upi'],
  accounts: ['accounts', 'tally'],
  auctions: ['auctions'],
  repledges: ['bank-loans', 'bank-batches', 'bank-batch'],
  inventory: ['inventory'],
  investments: ['investments'],
  'pay-advances': ['pay-advances'],
  gl: ['gl'],
  masters: ['masters', 'interest-slabs'],
  rates: ['rates'],
  settings: ['settings'],
  branches: ['branches'],
  notifications: ['notifications'],
  imports: ['imports'],
  gst: ['gst'],
  registers: ['registers', 'register-print'],
  dashboard: ['dashboard'],
  // Plan or shop status changed (worker's plan sync)
  subscription: ['entitlements', 'subscription'],
};

export function queryKeysFor(entities: string[]): string[] {
  const keys = new Set<string>();
  for (const e of entities) for (const k of ENTITY_QUERY_KEYS[e] ?? []) keys.add(k);
  return [...keys];
}

export type LiveEvent = { type: 'ready' } | { type: 'changed'; entities: string[]; branchId: number | null };

/** Calls onEvent for each `data:` message in an SSE stream until it ends. */
export async function readStream<E = LiveEvent>(body: ReadableStream<Uint8Array>, onEvent: (e: E) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n');
      if (!data) continue; // heartbeat comment or retry line
      try {
        onEvent(JSON.parse(data) as E);
      } catch {
        /* ignore bad messages */
      }
    }
  }
}

/**
 * Keeps one live-update stream open while signed in and refreshes the matching screens.
 * fetch() is used (not EventSource) so the Authorization header can be sent.
 * Reconnects with backoff; after a gap it refreshes everything on screen once.
 */
function startLiveUpdates(queryClient: QueryClient, token: string) {
  const controller = new AbortController();
  let stopped = false;
  let delay = 1000;
  let everConnected = false;
  let pending = new Set<string>();
  let flushTimer: number | undefined;

  const flush = () => {
    flushTimer = undefined;
    const keys = [...pending];
    pending = new Set();
    for (const k of keys) void queryClient.invalidateQueries({ queryKey: [k] });
  };
  // Several writes often arrive together (e.g. loan + vault); refetch once.
  const queue = (keys: string[]) => {
    keys.forEach((k) => pending.add(k));
    if (flushTimer === undefined) flushTimer = window.setTimeout(flush, 300);
  };

  const connect = async () => {
    while (!stopped) {
      let status = 0;
      try {
        const res = await fetch(`${API_BASE}/events`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: controller.signal,
        });
        status = res.status;
        if (res.ok && res.body) {
          await readStream(res.body, (e) => {
            if (e.type === 'ready') {
              // Missed events while disconnected: refresh what is on screen.
              if (everConnected) void queryClient.invalidateQueries();
              everConnected = true;
              delay = 1000;
            } else if (e.type === 'changed') {
              queue(queryKeysFor(e.entities));
            }
          });
        }
      } catch {
        /* network error or aborted */
      }
      if (stopped) return;
      // Signed out or token expired: the normal API calls handle sign-in; stop here.
      if (status === 401 || status === 403) return;
      // Feature or route missing (older API): stop quietly, polling still works.
      if (status === 404) return;
      await new Promise((r) => window.setTimeout(r, delay + Math.random() * 500));
      delay = Math.min(delay * 2, 60_000);
    }
  };
  void connect();

  return () => {
    stopped = true;
    controller.abort();
    if (flushTimer !== undefined) window.clearTimeout(flushTimer);
  };
}

/** Start once after sign-in (re-starts when the signed-in user or token changes). */
export function useLiveUpdates(userKey: string | number | null | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const token = getAuthToken();
    if (!userKey || !token || typeof fetch === 'undefined' || typeof ReadableStream === 'undefined') return;
    return startLiveUpdates(queryClient, token);
  }, [queryClient, userKey]);
}
