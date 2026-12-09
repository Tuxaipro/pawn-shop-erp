/**
 * Caps how many live-update streams one signed-in person can hold open in this API process,
 * so a buggy page or a script cannot pile up connections (each one holds a socket and a
 * database fingerprint watcher).
 */
const open = new Map<string, number>();

/** Portal customers: a few tabs or devices. */
export const PORTAL_STREAMS_PER_CUSTOMER = 3;
/** Shop staff: one per open tab of the shop app. */
export const STAFF_STREAMS_PER_USER = 10;

/**
 * Takes a slot for `key`. Returns a release function (safe to call more than once),
 * or null when the limit is already reached.
 */
export function acquireStream(key: string, max: number): (() => void) | null {
  const n = open.get(key) ?? 0;
  if (n >= max) return null;
  open.set(key, n + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (open.get(key) ?? 1) - 1;
    if (left <= 0) open.delete(key);
    else open.set(key, left);
  };
}

/** For tests. */
export function openStreamCount(key: string) {
  return open.get(key) ?? 0;
}
