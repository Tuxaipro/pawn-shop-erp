import type { ChangeEvent } from './event-bus.js';

/**
 * Live updates for the customer portal.
 *
 * Shop change events say only which kind of data changed in a shop, not whose. So a
 * portal stream never forwards them: on a shop event that could touch loans or payments
 * it re-reads a small fingerprint of the signed-in customer's OWN loans and payments
 * (counts, last change time, payment statuses) and tells the browser only what changed
 * in that fingerprint. Another customer's change leaves the fingerprint as it was, so
 * nothing is sent; no ids, amounts or names ever travel on the stream.
 */

/** Shop entities whose writes can change a customer's loans or payments. */
export const PORTAL_TRIGGERS: ReadonlySet<string> = new Set(['loans', 'payments', 'upi', 'approvals', 'auctions']);

export type PortalEntity = 'loans' | 'payments';

/** Opaque summary of one customer's own data; compared, never sent. */
export interface PortalFingerprint {
  /** Loans, part payments and closures (also feeds the statement). */
  loans: string;
  /** UPI payment requests and their status. */
  payments: string;
}

/** Whether a shop event could concern this portal session's shop data at all. */
export function portalTriggered(event: ChangeEvent, tenantId: number) {
  return event.tenantId === tenantId && event.entities.some((e) => PORTAL_TRIGGERS.has(e));
}

/** Which parts of the customer's own data changed between two fingerprints. */
export function portalChanges(prev: PortalFingerprint | null, next: PortalFingerprint): PortalEntity[] {
  if (!prev) return ['loans', 'payments'];
  const out: PortalEntity[] = [];
  if (prev.loans !== next.loans) out.push('loans');
  if (prev.payments !== next.payments) out.push('payments');
  return out;
}

export interface PortalWatcher {
  /** Resolves once the starting fingerprint is read. */
  ready: Promise<void>;
  onEvent(event: ChangeEvent): void;
  close(): void;
}

/**
 * Watches one portal session. Bursts of shop events are coalesced: at most one fingerprint
 * read per `debounceMs`, never two at once, and one message per detected change.
 */
export function createPortalWatcher(opts: {
  tenantId: number;
  fingerprint: () => Promise<PortalFingerprint>;
  send: (entities: PortalEntity[]) => void;
  debounceMs?: number;
}): PortalWatcher {
  const debounceMs = opts.debounceMs ?? 1000;
  let current: PortalFingerprint | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let closed = false;

  const ready = opts
    .fingerprint()
    .then((fp) => {
      current = fp;
    })
    .catch(() => {
      /* first check then refreshes everything */
    });

  const check = async () => {
    await ready;
    const next = await opts.fingerprint();
    if (closed) return;
    const changed = portalChanges(current, next);
    current = next;
    if (changed.length) opts.send(changed);
  };

  const schedule = () => {
    if (closed || timer) return;
    timer = setTimeout(run, debounceMs);
    timer.unref?.();
  };

  function run() {
    timer = undefined;
    if (running) {
      again = true;
      return;
    }
    running = true;
    check()
      .catch(() => {
        /* database hiccup: the next event or the browser's slow poll catches up */
      })
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          schedule();
        }
      });
  }

  return {
    ready,
    onEvent(event) {
      if (portalTriggered(event, opts.tenantId)) schedule();
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}
