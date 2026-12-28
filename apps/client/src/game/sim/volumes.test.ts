import type { Building } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { compare, footprint, hides, paintOrder, type Footprint } from './volumes';

const f = (x: number, y: number, w = 4, h = 4): Footprint => ({ x0: x, y0: y, x1: x + w, y1: y + h });
const house = (x: number, y: number, storeys: 1 | 2 = 1): Building => ({
  id: `${x},${y}`, kind: 'residence', name: '', rect: { x, y, w: 4, h: 4 }, storeys, front: 'S', rooms: [], variant: 0,
});

describe('painting order', () => {
  it('puts what stands further south or east on top', () => {
    expect(compare(f(0, 5), f(0, 0))).toBe(1);
    expect(compare(f(0, 0), f(5, 0))).toBe(-1);
    expect(compare(f(6, 0), f(0, 6))).toBe(0);
  });
  it('respects every overlapping pair of a town block', () => {
    const items = [f(10, 10), f(4, 10, 5, 3), f(0, 0, 20, 4), f(16, 5, 3, 9), f(6, 6, 8, 2), { x0: 15, y0: 12, x1: 15, y1: 12 }];
    const at = new Map(paintOrder(items).map((item, i) => [item, i]));
    items.forEach((a, i) => items.forEach((b, j) => {
      if (compare(a, b) === 1) expect(at.get(i)!, `${i} over ${j}`).toBeGreaterThan(at.get(j)!);
    }));
  });
});

describe('hiding', () => {
  it('covers what is right behind it, not what is in front, beside or far behind', () => {
    const b = house(10, 10);
    expect(hides(b, 11, 9, 0)).toBe(true);
    expect(hides(b, 12, 14.5, 0)).toBe(false);
    expect(hides(b, 4, 12, 0)).toBe(false);
    expect(hides(b, 3, 3, 0)).toBe(false);
    expect(footprint(b)).toEqual({ x0: 10, y0: 10, x1: 14, y1: 14 });
  });
  it('covers further when it is taller and less when the point is raised', () => {
    expect(hides(house(10, 10, 1), 4.5, 4.5, 0)).toBe(false);
    expect(hides(house(10, 10, 2), 4.5, 4.5, 0)).toBe(true);
    expect(hides(house(10, 10, 2), 4.5, 4.5, 4)).toBe(false);
  });
});
