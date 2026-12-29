import type { World } from '@deadwood/game-core';
import type { Door, Interactable, Level, WorldPos } from '@deadwood/shared';
import type { GuideMark } from '../../contracts';

export interface GuideStep {
  via: GuideMark['via'];
  x: number;
  y: number;
  level: Level;
  /** Interactable to point at. */
  itemId: string;
  /** Tiles from here to the final target, going through this step. */
  distance: number;
}

const far = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Leads somebody to a thing one visible landmark at a time: out of this house, into that one, up the stairs. */
export class Guide {
  private readonly items = new Map<string, Interactable>();
  /** Ways between the street and each building. */
  private readonly entrances = new Map<string, Interactable[]>();

  /** Things that come and go: what a crisis asks for, traps. */
  extras: readonly Interactable[] = [];

  constructor(private readonly world: World) {
    const doors = new Map<string, Door>(world.map.doors.map((d) => [d.id, d]));
    for (const i of world.map.interactables) {
      this.items.set(i.id, i);
      const door = i.kind === 'door' && i.refId ? doors.get(i.refId) : undefined;
      if (!door || door.level !== 0 || (door.kind !== 'main' && door.kind !== 'back')) continue;
      const list = this.entrances.get(door.buildingId);
      if (list) list.push(i);
      else this.entrances.set(door.buildingId, [i]);
    }
  }

  item(id: string): Interactable | undefined {
    return this.items.get(id) ?? this.extras.find((i) => i.id === id);
  }
  /** The closest front door that is not locked away in some yard: where to run from a storm. */
  nearestDoor(pos: WorldPos): Interactable | null {
    let best: Interactable | null = null;
    for (const list of this.entrances.values()) for (const i of list) if (!best || far(pos, i) < far(pos, best)) best = i;
    return best;
  }
  nearestOf(pos: WorldPos, kind: Interactable['kind']): Interactable | null {
    let best: Interactable | null = null;
    for (const i of this.items.values()) if (i.kind === kind && (!best || far(pos, i) < far(pos, best))) best = i;
    return best;
  }

  next(pos: WorldPos, targetId: string): GuideStep | null {
    const target = this.item(targetId);
    if (!target) return null;
    const here = this.world.buildingAt(pos);
    // Not `target.buildingId`: a mailbox belongs to a house but hangs outside it.
    const there = this.world.buildingAt({ x: target.x, y: target.y, level: target.level });
    if (here === there && pos.level === target.level) return this.step('item', target, pos, target);
    if (here !== null && (here === there || pos.level === 1)) {
      const stairs = this.closest([...this.items.values()].filter((i) => i.kind === 'stairs' && i.level === pos.level && i.buildingId === here), pos, target);
      return stairs && this.step('stairs', stairs, pos, target);
    }
    const door = this.closest(this.entrances.get(here ?? there ?? '') ?? [], pos, target);
    return door ? this.step(here ? 'exit' : 'door', door, pos, target) : this.step('item', target, pos, target);
  }

  private closest(list: readonly Interactable[], pos: WorldPos, target: Interactable): Interactable | null {
    let best: Interactable | null = null;
    let min = Infinity;
    for (const i of list) {
      const d = far(pos, i) + far(i, target);
      if (d >= min) continue;
      min = d;
      best = i;
    }
    return best;
  }
  private step(via: GuideStep['via'], i: Interactable, pos: WorldPos, target: Interactable): GuideStep {
    return { via, x: i.x, y: i.y, level: i.level, itemId: i.id, distance: far(pos, i) + (i === target ? 0 : far(i, target)) };
  }
}

/** The way on foot to the next landmark, seen from somebody who keeps walking along it. */
export class Route {
  private points: WorldPos[] = [];

  set(points: readonly WorldPos[]): void {
    this.points = [...points];
  }
  /** Points every `gap` tiles from `from`, as far as `reach`. The last one is where to head for. */
  ahead(from: WorldPos, gap: number, reach: number): { x: number; y: number }[] {
    // Straighten what has already been walked: start at the closest leg.
    let leg = 0;
    let best = Infinity;
    this.points.forEach((p, i) => {
      const d = far(p, from);
      if (d < best) {
        best = d;
        leg = i;
      }
    });
    const out: { x: number; y: number }[] = [];
    let at: { x: number; y: number } = from;
    let left = gap;
    for (let i = leg + (this.points.length > leg + 1 ? 1 : 0); i < this.points.length; i++) {
      const to = this.points[i]!;
      let d = far(at, to);
      while (d >= left) {
        at = { x: at.x + ((to.x - at.x) * left) / d, y: at.y + ((to.y - at.y) * left) / d };
        out.push(at);
        if (out.length * gap >= reach) return out;
        d = far(at, to);
        left = gap;
      }
      left -= d;
      at = to;
    }
    return out;
  }
  get length(): number {
    return this.points.reduce((sum, p, i) => sum + (i === 0 ? 0 : far(this.points[i - 1]!, p)), 0);
  }
}

/** Puts the arrow above a point on screen or, when that is out of view, on an ellipse around the centre, turned to it. */
/** `top` is the share of the screen that notices cover. */
export function aim(x: number, y: number, width: number, height: number, top = 0.27): Pick<GuideMark, 'x' | 'y' | 'turn'> {
  if (x > width * 0.06 && x < width * 0.94 && y > height * top && y < height * 0.86) return { x, y, turn: null };
  const dx = x - width / 2;
  const dy = y - height / 2;
  const k = 1 / Math.max(1e-6, Math.hypot(dx / (width * 0.33), dy / (height * (dy < 0 ? 0.54 - top : 0.27))));
  return { x: width / 2 + dx * k, y: height / 2 + dy * k, turn: Math.atan2(dy, dx) };
}
