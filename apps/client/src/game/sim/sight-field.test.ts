import type { TownMap } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { Geometry, SightField, VERTEX_FLOATS } from './sight-field.js';

/** A 4x4 room at (4,4) with a door on the south side and a window on the east side. */
function room(): TownMap {
  const map = {
    seed: 't', width: 16, height: 16, walls: [], doors: [], windows: [], props: [],
    buildings: [{ id: 'b', storeys: 1 }],
  } as unknown as TownMap;
  for (let i = 4; i < 8; i++) {
    const base = { level: 0 as const, buildingId: 'b', exterior: true };
    map.walls.push({ ...base, x: i, y: 4, side: 'N' }, { ...base, x: i, y: 8, side: 'N' });
    map.walls.push({ ...base, x: 4, y: i, side: 'W' }, { ...base, x: 8, y: i, side: 'W' });
  }
  map.doors.push({ id: 'd', x: 5, y: 8, side: 'N', level: 0, buildingId: 'b', kind: 'main', style: 'wood' });
  map.windows.push({ id: 'w', x: 8, y: 6, side: 'W', level: 0, buildingId: 'b' });
  return map;
}

/** Is a world point (relative to the origin) covered by a floor triangle? */
function covers(g: Geometry, dx: number, dy: number): boolean {
  const at = (i: number, k: number) => g.data[i * VERTEX_FLOATS + k]!;
  for (let i = 0; i < g.vertices; i += 3) {
    if (at(i, 4) !== at(i + 1, 4) || at(i, 4) !== at(i + 2, 4)) continue;
    const side = (a: number, b: number) => (at(b, 2) - at(a, 2)) * (dy - at(a, 3)) - (at(b, 3) - at(a, 3)) * (dx - at(a, 2));
    const s1 = side(i, i + 1);
    const s2 = side(i + 1, i + 2);
    const s3 = side(i + 2, i);
    if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return true;
  }
  return false;
}

describe('SightField', () => {
  it('sees the whole room, nothing behind walls, and the street through a window', () => {
    const f = new SightField(room());
    const g = new Geometry();
    f.visible(0, 6.5, 6.5, 0, 8, false, g);
    expect(covers(g, -2, -2)).toBe(true);
    expect(covers(g, 1.2, -2)).toBe(true);
    expect(covers(g, -4, 0.3)).toBe(false);
    expect(covers(g, 0, -4)).toBe(false);
    expect(covers(g, 4, 0)).toBe(true);
  });

  it('opens and closes with the door', () => {
    const f = new SightField(room());
    const g = new Geometry();
    f.visible(0, 5.5, 6, 0, 8, false, g);
    expect(covers(g, 0, 4)).toBe(false);
    expect(f.setDoor('d', true)).toBe(true);
    expect(f.setDoor('d', true)).toBe(false);
    f.visible(0, 5.5, 6, 0, 8, false, g);
    expect(covers(g, 0, 4)).toBe(true);
  });

  it('measures the free way out of a window', () => {
    const f = new SightField(room());
    expect(f.free(0, 6.5, 6.5, 0, 1, 9)).toBeLessThanOrEqual(9);
    expect(f.free(0, 6.5, 6.5, 0, 1, 0.2)).toBeCloseTo(0.2);
  });
});
