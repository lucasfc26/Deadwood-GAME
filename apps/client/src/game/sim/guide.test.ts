import { createWorld, generateTown } from '@deadwood/game-core';
import { type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import { aim, Guide, Route } from './guide';

describe('Guide', () => {
  const world = createWorld(generateTown('deadwood'));
  const guide = new Guide(world);
  const upstairs = world.map.interactables.find((i) => i.kind === 'search' && i.level === 1)!;
  const spawn: WorldPos = { ...world.map.spawns[0]!, level: 0 };

  it('leads from the street to a room upstairs and out again', () => {
    const door = guide.next(spawn, upstairs.id)!;
    expect(door.via).toBe('door');
    expect(guide.item(door.itemId)!.buildingId).toBe(upstairs.buildingId);
    const stairs = world.map.stairs.find((s) => s.buildingId === upstairs.buildingId)!;
    const inside: WorldPos = { ...stairs.bottom, level: 0 };
    expect(guide.next(inside, upstairs.id)).toMatchObject({ via: 'stairs', level: 0 });
    const above: WorldPos = { ...stairs.top, level: 1 };
    expect(guide.next(above, upstairs.id)).toMatchObject({ via: 'item', itemId: upstairs.id });

    const elsewhere = world.map.interactables.find((i) => i.kind === 'search' && i.level === 0 && i.buildingId && i.buildingId !== upstairs.buildingId)!;
    expect(guide.next(above, elsewhere.id)).toMatchObject({ via: 'stairs', level: 1 });
    expect(guide.next(inside, elsewhere.id)).toMatchObject({ via: 'exit' });
  });

  it('gives every useful object of several towns a way that ends at it', () => {
    for (const seed of ['b', 'c']) {
      const w = createWorld(generateTown(seed));
      const g = new Guide(w);
      for (const item of w.map.interactables) {
        if (item.kind === 'door' || item.kind === 'window' || item.kind === 'stairs') continue;
        let pos: WorldPos = { ...w.map.spawns[0]!, level: 0 };
        let step = g.next(pos, item.id);
        for (let k = 0; k < 6 && step && step.via !== 'item'; k++) {
          const at = g.item(step.itemId)!;
          if (step.via === 'stairs') {
            const s = w.map.stairs.find((x) => x.id === at.refId)!;
            pos = at.level === 0 ? { ...s.top, level: 1 } : { ...s.bottom, level: 0 };
          } else {
            // Through the door, to the side it leads to.
            const side = [[0, 0.8], [0, -0.8], [0.8, 0], [-0.8, 0]].map(([x, y]): WorldPos => ({ x: at.x + x!, y: at.y + y!, level: 0 }));
            pos = side.find((p) => (w.buildingAt(p) === null) === (step!.via === 'exit'))!;
          }
          step = g.next(pos, item.id);
        }
        expect(step, `${seed} ${item.id}`).toMatchObject({ via: 'item', itemId: item.id });
      }
    }
  });
});

describe('Route', () => {
  const at = (x: number, y: number): WorldPos => ({ x, y, level: 0 });
  it('goes round the corner instead of through the house', () => {
    const r = new Route();
    r.set([at(0, 0), at(4, 0), at(4, 6)]);
    expect(r.length).toBe(10);
    expect(r.ahead(at(0, 0), 1, 6)).toEqual([1, 2, 3, 4].map((x) => ({ x, y: 0 })).concat([{ x: 4, y: 1 }, { x: 4, y: 2 }]));
  });
  it('forgets what lies behind and ends at the target', () => {
    const r = new Route();
    r.set([at(0, 0), at(4, 0), at(4, 6)]);
    const left = r.ahead(at(4, 4.2), 1, 6);
    expect(left).toHaveLength(1);
    expect(left[0]!.y).toBeCloseTo(5.2);
    r.set([]);
    expect(r.ahead(at(1, 1), 1, 6)).toEqual([]);
  });
});

describe('aim', () => {
  it('hangs over what is in view and turns towards what is not', () => {
    expect(aim(500, 400, 1000, 800)).toEqual({ x: 500, y: 400, turn: null });
    const right = aim(5000, 400, 1000, 800);
    expect(right.turn).toBeCloseTo(0);
    expect(right.x).toBeLessThan(900);
    const up = aim(500, -3000, 1000, 800);
    expect(up.turn).toBeCloseTo(-Math.PI / 2);
    expect(up.y).toBeGreaterThan(100);
  });
});
