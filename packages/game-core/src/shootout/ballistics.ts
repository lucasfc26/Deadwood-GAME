import { GUN, type WorldPos } from '@deadwood/shared';
import type { DoorOpen, World } from '../contracts.js';

/** How far a bullet flies before a wall, a closed door or something tall stops it. The client draws its cone with this. */
export function bulletReach(world: World, doorOpen: DoorOpen, from: WorldPos, angle: number, steps = 9): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const clear = (d: number): boolean => world.lineOfSight(from, { x: from.x + cos * d, y: from.y + sin * d, level: from.level }, doorOpen);
  if (clear(GUN.RANGE)) return GUN.RANGE;
  let near = 0;
  let far: number = GUN.RANGE;
  for (let i = 0; i < steps; i++) {
    const mid = (near + far) / 2;
    if (clear(mid)) near = mid;
    else far = mid;
  }
  return near;
}

/** A point `aside` tiles across the line of fire (positive to the left on the map's axes), but never beyond a wall. */
export function besideTheGun(world: World, doorOpen: DoorOpen, pos: WorldPos, angle: number, aside: number): WorldPos {
  for (const part of [1, 0.6, 0.3]) {
    const at: WorldPos = { x: pos.x - Math.sin(angle) * aside * part, y: pos.y + Math.cos(angle) * aside * part, level: pos.level };
    if (world.lineOfSight(pos, at, doorOpen)) return at;
  }
  return pos;
}
