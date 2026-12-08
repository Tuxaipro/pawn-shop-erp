import { EventEmitter } from 'node:events';

/** A data change in one shop, sent to that shop's open live-update streams. */
export interface ChangeEvent {
  tenantId: number;
  /** Branch the change belongs to; null = whole shop (every branch refreshes). */
  branchId: number | null;
  entities: string[];
}

/**
 * In-process event bus.
 *
 * One API process: publish and deliver here directly.
 * Several API processes (or the worker): each publish goes through Postgres NOTIFY and
 * every process delivers what it hears on LISTEN (see pg-bridge.ts). While that bridge
 * is not connected, changes are delivered in this process only.
 */
const local = new EventEmitter();
local.setMaxListeners(0);

type Transport = (event: ChangeEvent) => Promise<void>;
let transport: Transport | null = null;

/** Set by the Postgres bridge when connected; null falls back to local delivery. */
export function setTransport(t: Transport | null) {
  transport = t;
}

export function publishChange(event: ChangeEvent) {
  if (!event.entities.length || !Number.isInteger(event.tenantId)) return;
  const clean: ChangeEvent = { tenantId: event.tenantId, branchId: event.branchId ?? null, entities: [...new Set(event.entities)] };
  if (transport) {
    transport(clean).catch(() => deliver(clean));
  } else {
    deliver(clean);
  }
}

/** Hand an event to this process's subscribers (called directly or by the bridge). */
export function deliver(event: ChangeEvent) {
  local.emit('change', event);
}

export function subscribe(listener: (event: ChangeEvent) => void): () => void {
  local.on('change', listener);
  return () => {
    local.off('change', listener);
  };
}

export function subscriberCount() {
  return local.listenerCount('change');
}

/** Whether a user (fixed to `userBranchId`, or null for all branches) should see this event. */
export function visibleTo(event: ChangeEvent, tenantId: number, userBranchId: number | null) {
  if (event.tenantId !== tenantId) return false;
  if (userBranchId == null || event.branchId == null) return true;
  return event.branchId === userBranchId;
}
