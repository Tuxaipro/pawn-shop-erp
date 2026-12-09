import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { portalApi } from '../api/portal';
import { readStream } from './liveUpdates';

/** Slow poll kept as a fallback when the live stream cannot connect (same as the shop app). */
export const PORTAL_FALLBACK_POLL_MS = 300_000;

type PortalEvent = { type: 'ready' } | { type: 'changed'; entities: Array<'loans' | 'payments'> };

/** Portal entity (pawn-ts/src/modules/events/portal-events.ts) -> query keys under ['portal', shop]. */
const PORTAL_KEYS: Record<string, string[]> = {
  loans: ['loans', 'statement'],
  payments: ['payments', 'intent'],
};

function start(queryClient: QueryClient, shop: string, token: string) {
  const controller = new AbortController();
  let stopped = false;
  let delay = 1000;
  let everConnected = false;

  const connect = async () => {
    while (!stopped) {
      let status = 0;
      try {
        const res = await fetch(portalApi.eventsUrl(shop), {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: controller.signal,
        });
        status = res.status;
        if (res.ok && res.body) {
          await readStream<PortalEvent>(res.body, (e) => {
            if (e.type === 'ready') {
              // Missed changes while disconnected: refresh the portal once.
              if (everConnected) void queryClient.invalidateQueries({ queryKey: ['portal', shop] });
              everConnected = true;
              delay = 1000;
            } else if (e.type === 'changed') {
              const keys = new Set(e.entities.flatMap((x) => PORTAL_KEYS[x] ?? []));
              for (const k of keys) void queryClient.invalidateQueries({ queryKey: ['portal', shop, k] });
            }
          });
        }
      } catch {
        /* network error or aborted */
      }
      if (stopped) return;
      // Session ended (the portal's own calls send the customer to sign in) or no stream on this server.
      if (status === 401 || status === 403 || status === 404) return;
      await new Promise((r) => window.setTimeout(r, delay + Math.random() * 500));
      delay = Math.min(delay * 2, 60_000);
    }
  };
  void connect();

  return () => {
    stopped = true;
    controller.abort();
  };
}

/** Keeps the signed-in customer's live stream open; restarts when the shop or token changes. */
export function usePortalLiveUpdates(shop: string, token: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!shop || !token || typeof fetch === 'undefined' || typeof ReadableStream === 'undefined') return;
    return start(queryClient, shop, token);
  }, [queryClient, shop, token]);
}
