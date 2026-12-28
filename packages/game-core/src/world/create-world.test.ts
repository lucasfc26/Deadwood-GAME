import { FLOORS, Rng, SIM, type Level, type TownMap, type Vec2, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { DoorOpen, World } from '../contracts.js';
import { createWorld } from './create-world.js';
import { generateTown } from './generate-town.js';

const OPEN: DoorOpen = () => true;
const CLOSED: DoorOpen = () => false;
const R = SIM.PLAYER_RADIUS;

/** Hand-made 12x8 map: a wall along x = 6 with a door at y = 3, a window at y = 5 and an opaque crate at (3, 6). */
function bench(style: 'wood' | 'batwing' = 'wood'): World {
  const width = 12;
  const height = 8;
  const map: TownMap = {
    seed: 'bench', width, height, terrain: new Uint8Array(96), floors: [new Uint8Array(96), new Uint8Array(96).fill(FLOORS.indexOf('planks'))],
    buildings: [], props: [
      { id: 'crate', kind: 'crate_stack', x: 3, y: 6, level: 0, rot: 0, variant: 0, solid: { hx: 0.4, hy: 0.4 }, opaque: true, buildingId: null },
      { id: 'table', kind: 'table_round', x: 9, y: 6, level: 0, rot: 0, variant: 0, solid: { hx: 0.4, hy: 0.4 }, opaque: false, buildingId: null },
    ],
    walls: [0, 1, 2, 4, 6, 7].map((y) => ({ x: 6, y, level: 0, side: 'W', buildingId: 'b', exterior: true })),
    doors: [{ id: 'door', x: 6, y: 3, level: 0, side: 'W', buildingId: 'b', kind: 'main', style }],
    windows: [{ id: 'window', x: 6, y: 5, level: 0, side: 'W', buildingId: 'b' }],
    interactables: [], stairs: [], areas: [], spawns: [],
    lights: [{ id: 'l', x: 5, y: 1.5, level: 0, z: 2, radius: 5, color: 0, flicker: 0, buildingId: 'b' }],
    plaza: { x: 1, y: 1 }, trial: { center: { x: 1, y: 1 }, seats: [], stand: { x: 1, y: 1 }, cells: [] },
    lore: { townName: '', founded: 0, story: { key: '', params: {} }, mayor: '', newspaper: '' },
  };
  return createWorld(map);
}
const at = (x: number, y: number, level: Level = 0): WorldPos => ({ x, y, level });
function walk(world: World, from: WorldPos, dir: Vec2, ms: number, open: DoorOpen, speed: number = SIM.WALK_SPEED): WorldPos {
  let p = from;
  for (let t = 0; t < ms; t += SIM.TICK_MS) p = world.move(p, dir, speed, SIM.TICK_MS, open);
  return p;
}

/** Brute-force reference, deliberately sharing no code with the implementation. */
function overlap(map: TownMap, p: WorldPos, open: DoorOpen): number {
  let worst = 0;
  const box = (x0: number, y0: number, x1: number, y1: number) => {
    const dx = Math.max(x0 - p.x, 0, p.x - x1);
    const dy = Math.max(y0 - p.y, 0, p.y - y1);
    if (dx < R && dy < R) worst = Math.max(worst, R - Math.hypot(dx, dy));
  };
  const edge = (e: { x: number; y: number; level: Level; side: 'N' | 'W' }) => {
    if (e.level === p.level) box(e.x, e.y, e.side === 'N' ? e.x + 1 : e.x, e.side === 'N' ? e.y : e.y + 1);
  };
  map.walls.forEach(edge);
  map.windows.forEach(edge);
  for (const d of map.doors) if (!open(d.id)) edge(d);
  for (const q of map.props) if (q.level === p.level && q.solid) box(q.x - q.solid.hx, q.y - q.solid.hy, q.x + q.solid.hx, q.y + q.solid.hy);
  return worst;
}

describe('move', { timeout: 30_000 }, () => {
  it('covers the expected distance in the open, normalising the direction', () => {
    const world = bench();
    const p = world.move(at(2, 2), { x: 3, y: 0 }, 4, 50, CLOSED);
    expect(p.x).toBeCloseTo(2.2, 6);
    expect(world.move(at(2, 2), { x: 0.5, y: 0 }, 4, 50, CLOSED).x).toBeCloseTo(2.1, 6);
  });

  it('stops at walls, windows and closed doors, and passes open ones', () => {
    const world = bench();
    for (const y of [1.5, 3.5, 5.5]) expect(walk(world, at(4, y), { x: 1, y: 0 }, 3000, CLOSED).x).toBeLessThan(6 - R + 1e-6);
    expect(walk(world, at(4, 3.5), { x: 1, y: 0 }, 1500, OPEN).x).toBeGreaterThan(7);
  });

  it('slides along a wall at the speed of the free component', () => {
    const world = bench();
    const p = walk(world, at(5.6, 0.6), { x: 1, y: 1 }, 500, CLOSED, 3);
    expect(p.y).toBeCloseTo(0.6 + (1.5 / Math.SQRT2), 2);
  });

  it('forgives sloppy approaches to a doorway', () => {
    const world = bench();
    for (const y of [3.05, 3.2, 3.5, 3.8, 3.95]) expect(walk(world, at(4.5, y), { x: 1, y: 0 }, 1500, OPEN).x, `from y=${y}`).toBeGreaterThan(7);
  });

  it('never tunnels, whatever the speed or time step', () => {
    const world = bench();
    for (const dt of [16, 50, 250, 1000, 100000]) expect(world.move(at(4, 1.5), { x: 1, y: 0 }, 60, dt, CLOSED).x).toBeLessThan(6);
  });

  it('ignores corrupt input', () => {
    const world = bench();
    for (const dir of [{ x: NaN, y: 0 }, { x: Infinity, y: 0 }, { x: 0, y: 0 }]) expect(world.move(at(2, 2), dir, 3, 50, CLOSED)).toEqual(at(2, 2));
    expect(world.move(at(2, 2), { x: 1, y: 0 }, 3, -50, CLOSED)).toEqual(at(2, 2));
  });

  it('lets somebody caught by a closing door out without crossing it twice', () => {
    const world = bench();
    const caught = at(5.9, 3.5);
    expect(walk(world, caught, { x: -1, y: 0 }, 600, CLOSED).x).toBeLessThan(5.5);
  });

  it('survives fuzzing: random walks never overlap a wall, prop or closed door', () => {
    for (const seed of ['fuzz-1', 'fuzz-2', 'fuzz-3', 'fuzz-4']) {
      const map = generateTown(seed);
      const world = createWorld(map);
      const rng = new Rng(`walk/${seed}`);
      const shut = new Set(map.doors.filter(() => rng.chance(0.4)).map((d) => d.id));
      const open: DoorOpen = (id) => !shut.has(id);
      for (let w = 0; w < 24; w++) {
        const b = rng.pick(map.buildings);
        const level = (b.storeys === 2 && rng.chance(0.5) ? 1 : 0) as Level;
        let p = w % 3 === 0 ? { ...rng.pick(map.spawns), level: 0 as Level } : world.nearestFree(at(b.rect.x + rng.range(0.5, b.rect.w - 0.5), b.rect.y + rng.range(0.5, b.rect.h - 0.5), level));
        if (!world.isFree(p, open)) continue;
        let angle = rng.range(0, Math.PI * 2);
        for (let i = 0; i < 160; i++) {
          if (rng.chance(0.12)) angle = rng.chance(0.4) ? (rng.int(0, 7) * Math.PI) / 4 : rng.range(0, Math.PI * 2);
          const q = world.move(p, { x: Math.cos(angle), y: Math.sin(angle) }, SIM.WALK_SPEED, rng.pick([16, 50, 50, 120]), open);
          expect(overlap(map, q, open), `${seed} walk ${w} step ${i} at ${q.x},${q.y}`).toBeLessThan(1e-4);
          expect(world.isFree(q, open)).toBe(true);
          p = q;
        }
      }
    }
  });

  it('keeps people locked in when every door is shut', () => {
    const map = generateTown('locked');
    const world = createWorld(map);
    const rng = new Rng('locked');
    for (const b of map.buildings) {
      const room = rng.pick(b.rooms);
      const inside = (p: WorldPos) => p.x > room.x && p.x < room.x + room.w && p.y > room.y && p.y < room.y + room.h;
      let p = world.nearestFree(at(room.x + room.w / 2, room.y + room.h / 2, room.level));
      if (!inside(p) || b.kind === 'bank' || b.kind === 'hotel' || b.kind === 'warehouse' || b.kind === 'residence') continue; // open-plan rooms
      for (let i = 0; i < 800; i++) {
        const a = rng.range(0, Math.PI * 2);
        for (let k = 0; k < 3; k++) p = world.move(p, { x: Math.cos(a), y: Math.sin(a) }, SIM.WALK_SPEED, 50, CLOSED);
        expect(inside(p), `${b.id} ${room.kind}`).toBe(true);
      }
    }
  });

  it('walks through every door of a town in a straight line', () => {
    for (const seed of ['doors-1', 'doors-2', 'doors-3']) {
      const map = generateTown(seed);
      const world = createWorld(map);
      for (const d of map.doors) {
        for (const offset of [0.3, 0.5, 0.7]) {
          for (const sign of [1, -1]) {
            const from = d.side === 'N' ? at(d.x + offset, d.y - 0.45 * sign, d.level) : at(d.x - 0.45 * sign, d.y + offset, d.level);
            const p = walk(world, from, d.side === 'N' ? { x: 0, y: sign } : { x: sign, y: 0 }, 300, OPEN);
            const progress = d.side === 'N' ? (p.y - d.y) * sign : (p.x - d.x) * sign;
            expect(progress, `${seed} ${d.id}`).toBeGreaterThan(0.25);
          }
        }
      }
    }
  });
});

describe('sight, sound and light', { timeout: 30_000 }, () => {
  it('sees through windows and batwing doors, not through walls or closed doors', () => {
    const world = bench();
    expect(world.lineOfSight(at(4, 1.5), at(8, 1.5), OPEN)).toBe(false);
    expect(world.lineOfSight(at(4, 5.5), at(8, 5.5), CLOSED)).toBe(true);
    expect(world.lineOfSight(at(4, 3.5), at(8, 3.5), CLOSED)).toBe(false);
    expect(world.lineOfSight(at(4, 3.5), at(8, 3.5), OPEN)).toBe(true);
    expect(bench('batwing').lineOfSight(at(4, 3.5), at(8, 3.5), CLOSED)).toBe(true);
  });

  it('is blocked by tall props only, and never by the prop looked at', () => {
    const world = bench();
    expect(world.lineOfSight(at(1.5, 6), at(4.5, 6), CLOSED)).toBe(false);
    expect(world.lineOfSight(at(1.5, 6), at(3, 6), CLOSED)).toBe(true);
    expect(world.lineOfSight(at(7.5, 6), at(10.5, 6), CLOSED)).toBe(true);
  });

  it('never crosses levels, and counts walls for sound', () => {
    const world = bench();
    expect(world.lineOfSight(at(2, 2, 0), at(2.5, 2, 1), OPEN)).toBe(false);
    expect(world.wallsBetween(at(4, 1.5), at(8, 1.5), OPEN)).toBe(1);
    expect(world.wallsBetween(at(4, 3.5), at(8, 3.5), CLOSED)).toBe(1);
    expect(world.wallsBetween(at(4, 3.5), at(8, 3.5), OPEN)).toBe(0);
    expect(world.wallsBetween(at(2, 2, 0), at(2, 2, 1), OPEN)).toBe(2);
  });

  it('is symmetric: whoever sees can be seen', () => {
    const map = generateTown('mirror');
    const world = createWorld(map);
    const rng = new Rng('mirror');
    for (let i = 0; i < 20000; i++) {
      const a = at(rng.range(5, map.width - 5), rng.range(5, map.height - 5));
      const b = at(a.x + rng.range(-9, 9), a.y + rng.range(-9, 9));
      if (b.x < 0 || b.y < 0 || b.x >= map.width || b.y >= map.height) continue;
      expect(world.lineOfSight(a, b, CLOSED)).toBe(world.lineOfSight(b, a, CLOSED));
    }
  });

  it('keeps lamplight behind walls and obeys a blackout', () => {
    const world = bench();
    expect(world.lightAt(at(4, 1.5), new Set())).toBeGreaterThan(0.8);
    expect(world.lightAt(at(6.5, 1.5), new Set())).toBe(0);
    expect(world.lightAt(at(4, 1.5), new Set(['b']))).toBe(0);
    expect(world.lightAt(at(-3, 900), new Set())).toBe(0);
  });

  it('lights every room, and leaves dark corners outdoors', () => {
    const map = generateTown('lamps');
    const world = createWorld(map);
    for (const b of map.buildings) for (const r of b.rooms) expect(world.lightAt(at(r.x + r.w / 2, r.y + r.h / 2, r.level), new Set()), `${b.id} ${r.kind}`).toBeGreaterThan(0.05);
    let dark = 0;
    let total = 0;
    for (let y = 8.5; y < map.height - 8; y++) {
      for (let x = 8.5; x < map.width - 8; x++) {
        if (world.isIndoors(at(x, y))) continue;
        total++;
        if (world.lightAt(at(x, y), new Set()) < 0.15) dark++;
      }
    }
    expect(dark / total).toBeGreaterThan(0.2);
    expect(dark / total).toBeLessThan(0.8);
  });
});

describe('findPath', { timeout: 30_000 }, () => {
  /** Follows a path the way a player would: walking with move(), and using the stairs where the level changes. */
  function follow(world: World, path: WorldPos[]): WorldPos {
    let p = path[0]!;
    for (const next of path.slice(1)) {
      if (next.level !== p.level) {
        const stairs = world.map.stairs.find((s) => Math.hypot(...((p.level === 0 ? [s.bottom.x - p.x, s.bottom.y - p.y] : [s.top.x - p.x, s.top.y - p.y]) as [number, number])) < 1.3);
        expect(stairs, 'levels only change at stairs').toBeDefined();
        p = { ...next };
        continue;
      }
      for (let i = 0; i < 600 && Math.hypot(next.x - p.x, next.y - p.y) > 0.05; i++) {
        const d = { x: next.x - p.x, y: next.y - p.y };
        const left = Math.hypot(d.x, d.y);
        p = world.move(p, d, Math.min(SIM.WALK_SPEED, left * 20) / Math.min(1, left), 50, OPEN);
      }
    }
    return p;
  }

  it('leads anywhere on both levels, and can really be walked', () => {
    for (const seed of ['path-1', 'path-2']) {
      const map = generateTown(seed);
      const world = createWorld(map);
      const plaza = at(map.plaza.x, map.plaza.y);
      for (const b of map.buildings) {
        for (const r of b.rooms) {
          const goal = world.nearestFree(at(r.x + r.w / 2, r.y + r.h / 2, r.level));
          const path = world.findPath(plaza, goal);
          expect(path, `${seed} ${b.id} ${r.kind}`).not.toBeNull();
          const end = follow(world, path!);
          expect(end.level).toBe(goal.level);
          expect(Math.hypot(end.x - goal.x, end.y - goal.y), `${seed} ${b.id} ${r.kind}`).toBeLessThan(0.3);
        }
      }
      // From one upper floor to the other: down, across the street and up.
      const [s1, s2] = map.stairs;
      const path = world.findPath(at(s1!.top.x, s1!.top.y, 1), at(s2!.top.x, s2!.top.y, 1));
      expect(path!.map((p) => p.level).filter((l, i, all) => l !== all[i - 1])).toEqual([1, 0, 1]);
    }
  });

  it('returns null outside the barrier and snaps to the nearest free spot', () => {
    const map = generateTown('edge');
    const world = createWorld(map);
    expect(world.findPath({ ...map.plaza, level: 0 }, at(0.5, 0.5))).toBeNull();
    const inWall = at(map.walls[0]!.x, map.walls[0]!.y);
    expect(world.isFree(inWall, OPEN)).toBe(false);
    expect(world.isFree(world.nearestFree(inWall), OPEN)).toBe(true);
  });
});
