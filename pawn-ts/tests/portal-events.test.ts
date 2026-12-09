import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEvent } from '../src/modules/events/event-bus.js';
import {
  createPortalWatcher,
  portalChanges,
  portalTriggered,
  type PortalEntity,
  type PortalFingerprint,
} from '../src/modules/events/portal-events.js';
import { JOB_ENTITIES, planChanged } from '../src/modules/events/job-events.js';

const ev = (over: Partial<ChangeEvent> = {}): ChangeEvent => ({ tenantId: 1, branchId: null, entities: ['loans'], ...over });

describe('portal events: which shop events are looked at', () => {
  it('only this shop and only loan/payment-related entities', () => {
    expect(portalTriggered(ev(), 1)).toBe(true);
    expect(portalTriggered(ev({ entities: ['upi'] }), 1)).toBe(true);
    expect(portalTriggered(ev(), 2)).toBe(false);
    expect(portalTriggered(ev({ entities: ['notifications', 'settings', 'masters'] }), 1)).toBe(false);
  });

  it('reports only the parts of the fingerprint that changed', () => {
    const a: PortalFingerprint = { loans: '1|10|0|0', payments: '' };
    expect(portalChanges(a, a)).toEqual([]);
    expect(portalChanges(a, { ...a, loans: '1|11|1|5' })).toEqual(['loans']);
    expect(portalChanges(a, { ...a, payments: '3:confirmed' })).toEqual(['payments']);
    expect(portalChanges(null, a)).toEqual(['loans', 'payments']);
  });
});

describe('portal events: per-customer watcher', () => {
  // A tiny "database": each customer's loans and UPI payments.
  let db: Record<number, { loans: number; updated: number; intents: string }>;
  const fingerprintOf = (customerIds: number[]) => async (): Promise<PortalFingerprint> => ({
    loans: customerIds.map((c) => `${db[c]!.loans}|${db[c]!.updated}`).join(';'),
    payments: customerIds.map((c) => db[c]!.intents).join(';'),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    db = {
      10: { loans: 1, updated: 100, intents: '' },
      20: { loans: 2, updated: 100, intents: '' },
    };
  });
  afterEach(() => vi.useRealTimers());

  const watch = (customerIds: number[], tenantId = 1) => {
    const sent: PortalEntity[][] = [];
    const fp = vi.fn(fingerprintOf(customerIds));
    const w = createPortalWatcher({ tenantId, fingerprint: fp, send: (e) => sent.push(e), debounceMs: 500 });
    return { w, sent, fp };
  };

  it("never sends another customer's change", async () => {
    const { w, sent } = watch([10]);
    await w.ready;
    db[20]!.updated = 200; // customer 20 paid
    db[20]!.intents = '7:confirmed';
    w.onEvent(ev({ entities: ['upi', 'loans', 'payments'] }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
  });

  it("sends the customer's own payment and loan changes, without data", async () => {
    const { w, sent } = watch([10]);
    await w.ready;
    db[10]!.intents = '3:confirmed';
    w.onEvent(ev({ entities: ['upi'] }));
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([['payments']]);

    db[10]!.updated = 300; // loan closed
    w.onEvent(ev({ entities: ['loans', 'payments'] }));
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([['payments'], ['loans']]);
  });

  it('ignores other shops and unrelated entities without reading the database', async () => {
    const { w, sent, fp } = watch([10]);
    await w.ready;
    db[10]!.updated = 999;
    w.onEvent(ev({ tenantId: 2 }));
    w.onEvent(ev({ entities: ['settings'] }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(fp).toHaveBeenCalledTimes(1); // the starting read only
    expect(sent).toEqual([]);
  });

  it('coalesces a burst of shop events into one read and one message', async () => {
    const { w, sent, fp } = watch([10]);
    await w.ready;
    db[10]!.updated = 400;
    for (let i = 0; i < 20; i++) w.onEvent(ev());
    await vi.advanceTimersByTimeAsync(600);
    expect(fp).toHaveBeenCalledTimes(2);
    expect(sent).toEqual([['loans']]);
  });

  it('stops after close', async () => {
    const { w, sent } = watch([10]);
    await w.ready;
    db[10]!.updated = 500;
    w.onEvent(ev());
    w.close();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([]);
  });
});

describe('worker job events', () => {
  it('announces only runs that changed something', () => {
    expect(JOB_ENTITIES.send({ processed: 0, deferred: 0 })).toEqual([]);
    expect(JOB_ENTITIES.send({ processed: 4, deferred: 4 })).toEqual([]);
    expect(JOB_ENTITIES.send({ processed: 3, deferred: 0 })).toEqual(['notifications']);
    expect(JOB_ENTITIES.queued({ queued: 0 })).toEqual([]);
    expect(JOB_ENTITIES.queued({ queued: 2 })).toEqual(['notifications']);
    expect(JOB_ENTITIES.riskScores({ scored: 0 })).toEqual([]);
    expect(JOB_ENTITIES.riskScores({ scored: 9 })).toEqual(['loans', 'dashboard']);
  });

  it('plan sync announces only a real change', () => {
    const p = { issuedAt: '2026-12-01T00:00:00Z', status: 'active', plan: 'pro', features: ['upi', 'portal'] };
    expect(planChanged(p, { ...p, features: ['portal', 'upi'] })).toBe(false);
    expect(planChanged(p, { ...p, status: 'read_only' })).toBe(true);
    expect(planChanged(p, { ...p, issuedAt: '2026-12-02T00:00:00Z' })).toBe(true);
    expect(planChanged(null, p)).toBe(true);
    expect(JOB_ENTITIES.plan(false)).toEqual([]);
    expect(JOB_ENTITIES.plan(true)).toEqual(['subscription']);
  });
});
