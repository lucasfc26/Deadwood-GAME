import { STOREY } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { Stance } from './stance';

describe('Stance', () => {
  it('walks up the steps without a jump, starting where the body was', () => {
    const s = new Stance();
    s.climb(-4, 0, 0, 1);
    expect([s.x, s.y, s.rise]).toEqual([-4, 0, -STOREY]);
    let last = { x: s.x, rise: s.rise };
    for (let t = 0; t < 1000; t += 16) {
      s.update(16, { x: 0, y: 0 }, null, 0);
      expect(s.x - last.x).toBeGreaterThanOrEqual(0);
      expect(s.x - last.x).toBeLessThan(0.12);
      expect(s.rise - last.rise).toBeLessThan(0.1);
      last = { x: s.x, rise: s.rise };
    }
    expect(s.riding).toBe(false);
    expect(Math.abs(s.x) + Math.abs(s.rise)).toBeLessThan(1e-6);
  });
  it('settles on a seat and comes back', () => {
    const s = new Stance();
    const settle = (rest: Parameters<Stance['update']>[2]) => { for (let i = 0; i < 60; i++) s.update(16, { x: 1, y: 1 }, rest, 0.2); };
    settle({ kind: 'seat', x: 1.7, y: 0.9 });
    expect(s.x).toBeCloseTo(0.7);
    expect(s.rise).toBeCloseTo(0.2);
    expect(s.tuck).toBe(0);
    settle(null);
    expect(Math.hypot(s.x, s.y) + s.rise).toBeLessThan(1e-3);
  });
  it('disappears into a hideout', () => {
    const s = new Stance();
    for (let i = 0; i < 60; i++) s.update(16, { x: 1, y: 1 }, { kind: 'hide', x: 2, y: 1 }, 0.2);
    expect(s.tuck).toBe(1);
    expect(s.rise).toBe(0);
  });
});
