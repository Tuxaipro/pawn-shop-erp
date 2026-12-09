import { describe, expect, it } from 'vitest';
import { acquireStream, openStreamCount } from '../src/modules/events/stream-limits.js';

describe('live-update stream limits', () => {
  it('refuses streams over the limit and frees a slot on release', () => {
    const key = 'portal:9:1';
    const a = acquireStream(key, 2);
    const b = acquireStream(key, 2);
    expect(a && b).toBeTruthy();
    expect(acquireStream(key, 2)).toBeNull();
    a!();
    a!(); // releasing twice frees only one slot
    expect(openStreamCount(key)).toBe(1);
    const c = acquireStream(key, 2);
    expect(c).toBeTruthy();
    b!();
    c!();
    expect(openStreamCount(key)).toBe(0);
  });

  it('counts each person separately', () => {
    const x = acquireStream('portal:9:1', 1);
    expect(acquireStream('portal:9:2', 1)).toBeTruthy();
    expect(acquireStream('portal:10:1', 1)).toBeTruthy();
    x!();
  });
});
