import { facingFromVector, type Interactable, type Prop, type PropKind, type Vec2 } from '@deadwood/shared';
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

const propOf = (m: Match, item: Interactable): Prop | undefined => (item.refId ? m.map.props.find((p) => p.id === item.refId) : undefined);

/** The free place of this seat closest to the player; 'taken' if there is none; null if the thing is not a seat. */
export function seatOn(m: Match, p: Player, item: Interactable): Rest | 'taken' | null {
  const prop = propOf(m, item);
  const places = prop && SEATS[prop.kind];
  if (!prop || !places) return null;
  const front = frontOf(prop.rot);
  const spots = places.map((k): Rest => ({ kind: 'seat', x: prop.x + front.y * k, y: prop.y - front.x * k, facing: facingFromVector(front.x, front.y) }));
  const free = spots.filter((s) => !living(m).some((q) => q !== p && q.pos.level === prop.level && q.rest !== null && isResting(q) && dist(q.rest, s) < 0.3));
  if (free.length === 0) return 'taken';
  return free.reduce((a, b) => (dist(b, p.pos) < dist(a, p.pos) ? b : a));
}

export function hideoutOf(m: Match, p: Player, item: Interactable): Rest {
  const prop = propOf(m, item);
  const front = prop ? frontOf(prop.rot) : null;
  return { kind: 'hide', x: prop?.x ?? item.x, y: prop?.y ?? item.y, facing: front ? facingFromVector(front.x, front.y) : p.facing };
}

/** `rest` is only meaningful while its cause lasts, so that nobody has to remember to clear it. */
export function isResting(p: Player): boolean {
  if (!p.alive || !p.rest) return false;
  return p.rest.kind === 'hide' ? p.hidden : p.sitting || p.interacting?.item.kind === 'pray';
}
