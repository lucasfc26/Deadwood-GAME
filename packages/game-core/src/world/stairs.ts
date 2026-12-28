import type { Vec2, WorldPos } from '@deadwood/shared';
import type { DoorOpen, World } from '../contracts.js';

/** How far past the end of the stairs, towards the steps, somebody must be. The steps themselves stop them at 0.27. */
const FOOT = 0.12;
const HALF_WIDTH = 0.5;
/** Cosine between the walk and the steps: with the keyboard, walking is diagonal to them. */
const HEADING = 0.5;

/**
 * Walking into the steps climbs them. Returns where that leads, or null. There is nothing to remember between calls:
 * whoever arrives is still walking away from the steps, so holding the key does not bring them back.
 */
export function climb(world: World, pos: WorldPos, dir: Vec2): WorldPos | null {
  const len = Math.hypot(dir.x, dir.y);
  if (len < 0.05) return null;
  for (const s of world.map.stairs) {
    const here = pos.level === 0 ? s.bottom : s.top;
    const there = pos.level === 0 ? s.top : s.bottom;
    const dx = pos.x - here.x;
    const dy = pos.y - here.y;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) continue;
    const length = Math.hypot(there.x - here.x, there.y - here.y);
    if (length < 1) continue;
    const ux = (there.x - here.x) / length;
    const uy = (there.y - here.y) / length;
    const along = dx * ux + dy * uy;
    if (along < FOOT || Math.abs(dx * uy - dy * ux) > HALF_WIDTH || (dir.x * ux + dir.y * uy) / len < HEADING) continue;
    return world.nearestFree({ x: there.x, y: there.y, level: pos.level === 0 ? 1 : 0 });
  }
  return null;
}

/** One step on foot: `World.move` plus the stairs. The server and the client's prediction must both use it. */
export function walk(world: World, pos: WorldPos, dir: Vec2, speed: number, dtMs: number, doorOpen: DoorOpen): WorldPos {
  const next = world.move(pos, dir, speed, dtMs, doorOpen);
  return climb(world, next, dir) ?? next;
}
