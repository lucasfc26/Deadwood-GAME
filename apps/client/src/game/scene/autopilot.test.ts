import { createWorld, generateTown, walk as step, withinReach } from '@deadwood/game-core';
import { SIM, type WorldPos } from '@deadwood/shared';
import { describe, expect, it } from 'vitest';
import type { Steering } from '../sim/predictor';
import { Autopilot } from './autopilot';

/** Walks like the session does and lets doors answer like the server. */
function walk(seed: string): { tried: number; failed: string[] } {
  const world = createWorld(generateTown(seed));
  const byId = new Map(world.map.interactables.map((i) => [i.id, i]));
  const failed: string[] = [];
  let tried = 0;
  world.map.interactables.forEach((item, n) => {
    if (n % 2 !== 0) return;
    tried++;
    const open = new Set<string>();
    let pos: WorldPos = { ...world.map.spawns[n % world.map.spawns.length]!, level: 0 };
    let used = '';
    const pilot = new Autopilot(world, (id) => {
      const target = byId.get(id)!;
      if (!withinReach(world, pos, target, (d) => open.has(d))) { used = `refused ${target.kind}`; return; }
      if (id === item.id) { used = id; return; }
      if (target.kind === 'door' && target.refId) open.add(target.refId);
    }, (id) => open.has(id));
    if (!pilot.goUse(pos, item)) { failed.push(`${item.id} ${item.kind}: no path`); return; }
    const out: Steering = { dx: 0, dy: 0 };
    for (let t = 0; t < 1200 && pilot.active && !used; t++) {
      out.dx = out.dy = 0;
      pilot.steer(pos, out);
      if (out.dx || out.dy) pos = step(world, pos, { x: out.dx, y: out.dy }, SIM.WALK_SPEED, SIM.TICK_MS, (d) => open.has(d));
    }
    if (item.kind === 'stairs' && pos.level !== item.level && !pilot.active) return;
    if (used !== item.id) failed.push(`${item.id} ${item.kind} L${item.level}: ${used || (pilot.active ? 'timeout' : 'gave up')} at ${pos.x.toFixed(1)},${pos.y.toFixed(1)},${pos.level} item ${item.x.toFixed(1)},${item.y.toFixed(1)}`);
  });
  return { tried, failed };
}

describe('Autopilot', () => {
  it('reaches and uses the objects of real towns, through closed doors and up the stairs', () => {
    for (const seed of ['deadwood', 'b', 'c', 'd']) {
      const { tried, failed } = walk(seed);
      expect(tried).toBeGreaterThan(100);
      expect(failed).toEqual([]);
    }
  }, 60_000);
});
