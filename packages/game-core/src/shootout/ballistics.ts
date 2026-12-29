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
