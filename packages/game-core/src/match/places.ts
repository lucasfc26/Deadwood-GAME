import { facingFromVector, type Facing, type Interactable, type Prop, type PropKind, type TownMap, type Vault, type Vec2, type WorldPos } from '@deadwood/shared';
import type { DoorOpen, World } from '../contracts.js';
import { dist, living } from './core.js';
import type { Match, Player, Rest } from './state.js';

/**
 * Where a body rests when it stops standing: on the seat or inside the hideout, not on the floor beside it. The feet
 * (`Player.pos`) stay where they were, on free ground, so that collisions and prediction never notice.
 */

/** Places along each seat, from its middle, in tiles. */
const SEATS: Partial<Record<PropKind, readonly number[]>> = { chair: [0], stool: [0], bench: [-0.36, 0.36], pew: [-0.6, 0, 0.6] };

/** Unit vector from the back of a prop to its front. */
export function frontOf(rot: Prop['rot']): Vec2 {
  return ([{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }] as const)[rot];
}

const propOf = (map: TownMap, item: Interactable): Prop | undefined => (item.refId ? map.props.find((p) => p.id === item.refId) : undefined);

/** The free place of a seat closest to `from`; 'taken' if there is none; null if the thing is not a seat. */
export function freeSeat(map: TownMap, item: Interactable, from: Vec2, taken: readonly Vec2[]): Rest | 'taken' | null {
  const prop = propOf(map, item);
  const places = prop && SEATS[prop.kind];
  if (!prop || !places) return null;
  const front = frontOf(prop.rot);
  const spots = places.map((k): Rest => ({ kind: 'seat', x: prop.x + front.y * k, y: prop.y - front.x * k, facing: facingFromVector(front.x, front.y) }));
  const free = spots.filter((s) => !taken.some((q) => dist(q, s) < 0.3));
  if (free.length === 0) return 'taken';
  return free.reduce((a, b) => (dist(b, from) < dist(a, from) ? b : a));
}
export const seatOn = (m: Match, p: Player, item: Interactable): Rest | 'taken' | null =>
  freeSeat(m.map, item, p.pos, living(m).flatMap((q) => (q !== p && q.pos.level === item.level && q.rest !== null && isResting(q) ? [q.rest] : [])));

export const hideoutOf = (m: Match, p: Player, item: Interactable): Rest => hideoutAt(m.map, item, p.facing);
/** Where a jump through a window ends: beyond the wall, a step aside if something stands right behind it. Always the ground floor. */
export function overTheSill(world: World, w: TownMap['windows'][number], from: Vec2, doorOpen: DoorOpen): WorldPos | null {
  const n = w.side === 'N';
  const line = n ? w.y : w.x;
  const beyond = (n ? from.y : from.x) < line ? 1 : -1;
  const fromAbove = w.level === 1;
  const origin = world.buildingAt({ ...from, level: 0 });
  for (const depth of fromAbove ? [0.6, 0.9, 1.2, 1.6, 2.1, 2.6] : [0.45, 0.6, 0.9, 1.2]) {
    for (const aside of [0, 0.4, -0.4, 0.8, -0.8]) {
      const along = (n ? w.x : w.y) + 0.5 + aside;
      const deep = line + beyond * depth;
      const spot: WorldPos = n ? { x: along, y: deep, level: 0 } : { x: deep, y: along, level: 0 };
      if (!world.isFree(spot, doorOpen) || world.buildingAt(spot) === origin) continue;
      if (fromAbove && world.isIndoors(spot)) continue;
      // The step aside must not pass through an inner wall.
      const straight: WorldPos = n ? { x: w.x + 0.5, y: deep, level: 0 } : { x: deep, y: w.y + 0.5, level: 0 };
      if (aside === 0 || world.lineOfSight(straight, spot, doorOpen)) return spot;
    }
  }
  return null;
}

export function vaultOver(w: TownMap['windows'][number], from: WorldPos, to: WorldPos, now: number): Vault {
  const n = w.side === 'N';
  return {
    from: { ...from }, to: { ...to }, startedAt: now,
    sill: n ? { x: w.x + 0.5, y: w.y } : { x: w.x, y: w.y + 0.5 },
    way: n ? { x: 0, y: to.y > w.y ? 1 : -1 } : { x: to.x > w.x ? 1 : -1, y: 0 },
  };
}

export function hideoutAt(map: TownMap, item: Interactable, facing: Facing): Rest {
  const prop = propOf(map, item);
  const front = prop ? frontOf(prop.rot) : null;
  return { kind: 'hide', x: prop?.x ?? item.x, y: prop?.y ?? item.y, facing: front ? facingFromVector(front.x, front.y) : facing };
}

/** `rest` is only meaningful while its cause lasts, so that nobody has to remember to clear it. */
export function isResting(p: Player): boolean {
  if (!p.alive || !p.rest) return false;
  return p.rest.kind === 'hide' ? p.hidden : p.sitting || p.interacting?.item.kind === 'pray';
}
