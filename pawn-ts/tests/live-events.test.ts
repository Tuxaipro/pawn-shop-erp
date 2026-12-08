import { describe, expect, it } from 'vitest';
import { branchForRequest, entitiesForRequest, ROUTE_ENTITIES } from '../src/modules/events/entities.js';
import { publishChange, subscribe, subscriberCount, visibleTo, type ChangeEvent } from '../src/modules/events/event-bus.js';

describe('live events: route -> entities', () => {
  it('maps writes by first path segment', () => {
    expect(entitiesForRequest('POST', '/api/v1/loans')).toEqual(ROUTE_ENTITIES.loans);
    expect(entitiesForRequest('put', '/api/v1/vault/packets/5/move?branchId=2')).toContain('vault');
    expect(entitiesForRequest('POST', '/renewals/12/renew')).toContain('payments');
    expect(entitiesForRequest('DELETE', '/api/v1/pay-advances/3')).toContain('pay-advances');
  });

  it('ignores reads and routes that change nothing shown', () => {
    expect(entitiesForRequest('GET', '/api/v1/loans')).toEqual([]);
    expect(entitiesForRequest('POST', '/api/v1/auth/login')).toEqual([]);
    expect(entitiesForRequest('POST', '/api/v1/reports/export')).toEqual([]);
    expect(entitiesForRequest('POST', '/api/v1')).toEqual([]);
    expect(entitiesForRequest('POST', '/api/v1loans')).toEqual([]);
  });

  it('picks the branch: user branch, then query, then body', () => {
    expect(branchForRequest(3, { branchId: '7' }, { branchId: 9 })).toBe(3);
    expect(branchForRequest(null, { branchId: '7' }, { branchId: 9 })).toBe(7);
    expect(branchForRequest(null, {}, { branchId: 9 })).toBe(9);
    expect(branchForRequest(null, { branchId: 'x' }, undefined)).toBeNull();
  });
});

describe('live events: bus', () => {
  const ev = (over: Partial<ChangeEvent> = {}): ChangeEvent => ({ tenantId: 1, branchId: 2, entities: ['loans'], ...over });

  it('limits events to the same shop and branch', () => {
    expect(visibleTo(ev(), 1, 2)).toBe(true);
    expect(visibleTo(ev(), 2, 2)).toBe(false);
    expect(visibleTo(ev(), 1, 3)).toBe(false);
    expect(visibleTo(ev(), 1, null)).toBe(true);
    expect(visibleTo(ev({ branchId: null }), 1, 3)).toBe(true);
  });

  it('delivers to subscribers, de-duplicates entities and cleans up', () => {
    const before = subscriberCount();
    const got: ChangeEvent[] = [];
    const off = subscribe((e) => got.push(e));
    publishChange(ev({ entities: ['loans', 'loans', 'vault'] }));
    publishChange(ev({ entities: [] }));
    off();
    publishChange(ev());
    expect(got).toEqual([{ tenantId: 1, branchId: 2, entities: ['loans', 'vault'] }]);
    expect(subscriberCount()).toBe(before);
  });
});
