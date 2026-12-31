import { defaultSettings, randomAppearance } from '@deadwood/game-data';
import { Rng, SIM, type ViewMode, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { createMatch, createWorld, generateTown } from '../index.js';
import type { ShootoutMatch } from '../shootout/engine.js';
import { Glances } from './glances.js';

const world = createWorld(generateTown('glances'));
const { map } = world;
const none = (): boolean => false;
const look = (g: Glances, a: WorldPos, b: WorldPos): boolean => g.sees('a', 'b', a, b, 0);
const eyes = (reach = 0.4): Glances => new Glances(world, none, reach);
/** Pairs of places in the open with a clear line, `d` tiles apart. */
function* pairs(d: number): Iterable<[WorldPos, WorldPos]> {
  for (let y = 2; y < map.height - 2; y += 1.5) for (let x = 2; x + d < map.width - 2; x += 1.5) {
    const a: WorldPos = { x, y, level: 0 }, b: WorldPos = { x: x + d, y, level: 0 };
    if (world.isFree(a, none) && world.isFree(b, none) && !world.isIndoors(a) && !world.isIndoors(b)) yield [a, b];
  }
}

describe('sight among the houses', () => {
  it('reaches to the end of the town when nothing stands between', () => {
    const [a, b] = [...pairs(34)].find(([p, q]) => world.wallsBetween(p, q, none) === 0)!;
    expect(look(eyes(), a, b)).toBe(true);
  });
  it('goes past furniture and carts, which the screen itself draws in front', () => {
    const [a, b] = [...pairs(8)].find(([p, q]) => world.wallsBetween(p, q, none) === 0 && !world.lineOfSight(p, q, none))!;
    expect(look(eyes(), a, b)).toBe(true);
  });
  it('stops at walls and closed doors', () => {
    const b = map.buildings.find((x) => x.kind === 'saloon')!, d = map.doors.find((x) => x.buildingId === b.id && x.kind === 'main')!;
    const inside: WorldPos = d.side === 'N' ? { x: d.x + 0.5, y: d.y + (b.front === 'S' ? -1.5 : 1.5), level: 0 } : { x: d.x + (b.front === 'E' ? -1.5 : 1.5), y: d.y + 0.5, level: 0 };
    const outside: WorldPos = d.side === 'N' ? { ...inside, y: d.y + (b.front === 'S' ? 1.5 : -1.5) } : { ...inside, x: d.x + (b.front === 'E' ? 1.5 : -1.5) };
    if (d.style !== 'batwing') expect(look(eyes(), outside, inside)).toBe(false);
    expect(new Glances(world, () => true, 0.4).sees('a', 'b', outside, inside, 0)).toBe(true);
    // Behind the back wall nobody is seen, whatever is open.
    const c = { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 };
    const far = { x: 2 * c.x - outside.x, y: 2 * c.y - outside.y, level: 0 as const };
    expect(world.wallsBetween(outside, far, none)).toBeGreaterThan(0);
  });
  it('lets a person linger for a moment, so that nobody flickers at a corner', () => {
    const [a, b] = [...pairs(6)].find(([p, q]) => world.wallsBetween(p, q, none) === 0)!, g = eyes();
    const hidden: WorldPos = { ...b, level: 1 };
    expect(g.sees('a', 'b', a, b, 0)).toBe(true);
    const away = world.map.buildings[0]!, gone: WorldPos = { x: away.rect.x + away.rect.w / 2, y: away.rect.y + away.rect.h / 2, level: 0 };
    expect(g.sees('a', 'b', a, gone, 300)).toBe(true);
    expect(g.sees('a', 'b', a, gone, 5000)).toBe(world.wallsBetween(a, gone, none) === 0);
    void hidden;
  });

  const twoFarApart = (view: ViewMode) => {
    const settings = defaultSettings('bang'); settings.camera.view = view;
    const m = createMatch({ id: 'm', townSeed: 'far', secretSeed: 's', settings, now: 0, players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}`, appearance: randomAppearance(new Rng(`${i}`)) })) }) as ShootoutMatch;
    let now = 0; while (m.phase().phase === 'PREPARATION') m.tick((now += SIM.TICK_MS));
    const s = m.state, w = s.world;
    for (let y = 2; y < s.map.height; y++) for (let x = 2; x + 24 < s.map.width; x++) {
      const a: WorldPos = { x, y, level: 0 }, b: WorldPos = { x: x + 24, y, level: 0 };
      if (!w.isFree(a, none) || !w.isFree(b, none) || w.isIndoors(a) || w.isIndoors(b) || w.wallsBetween(a, b, none) > 0) continue;
      s.byId.get('p0')!.pos = a; s.byId.get('p1')!.pos = b;
      return m.snapshot('p0').actors.length;
    }
    throw new Error('no open line');
  };
  it('is only limited by distance when the town is seen from above', () => {
    expect(twoFarApart('first')).toBe(1);
    expect(twoFarApart('third')).toBe(1);
    expect(twoFarApart('iso')).toBe(0);
  });
});
