import { standingSpot, withinReach, type World } from '@deadwood/game-core';
import { SIM, type Door, type Interactable, type WorldPos } from '@deadwood/shared';
import type { Steering } from '../sim/predictor';

const SHUT = (): boolean => false;

/** Click-to-walk: follows a path by producing the same inputs a keyboard would. The server never knows. */
export class Autopilot {
  private path: WorldPos[] | null = null;
  private index = 0;
  private stuck = 0;
  private best = Infinity;
  private waiting = 0;
  private knocks = 0;
  private readonly doors: { item: Interactable; def: Door }[];
  /** What to use on arrival. */
  private goal: Interactable | null = null;
  run = false;

  constructor(private readonly world: World, private readonly use: (id: string) => void, private readonly isOpen: (doorId: string) => boolean) {
    const defs = new Map(world.map.doors.map((d) => [d.id, d]));
    this.doors = world.map.interactables.flatMap((item) => {
      const def = item.kind === 'door' && item.refId ? defs.get(item.refId) : undefined;
      return def ? [{ item, def }] : [];
    });
  }

  get active(): boolean {
    return this.path !== null;
  }
  get destination(): WorldPos | null {
    return this.path?.[this.path.length - 1] ?? null;
  }
  cancel(): void {
    this.path = null;
    this.goal = null;
  }

  /** Walks to an object and uses it. The spot is on the side of the wall from which it can be reached. */
  goUse(from: WorldPos, item: Interactable): boolean {
    if (!this.go(from, standingSpot(this.world, item), true) && !this.goAround(from, item)) return false;
    this.goal = item;
    return true;
  }
  /** The first choice may be a pocket between furniture: any other side will do. */
  private goAround(from: WorldPos, item: Interactable): boolean {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 6;
      const r = item.radius * (k < 12 ? 0.75 : 1.15);
      const spot = { x: item.x + Math.cos(a) * r, y: item.y + Math.sin(a) * r, level: item.level };
      if (this.world.isFree(spot, SHUT) && withinReach(this.world, spot, item, SHUT) && this.go(from, spot, true)) return true;
    }
    return false;
  }

  go(from: WorldPos, to: WorldPos, run: boolean): boolean {
    const path = this.world.findPath(from, this.world.nearestFree(to));
    if (!path || path.length === 0) return false;
    this.path = path;
    this.index = 0;
    this.stuck = this.waiting = 0;
    this.best = Infinity;
    this.knocks = 0;
    this.goal = null;
    this.run = run;
    return true;
  }

  steer(pos: WorldPos, out: Steering): void {
    const path = this.path;
    if (!path) return;
    const goal = this.goal;
    if (goal) {
      const end = path[path.length - 1]!;
      const close = pos.level === end.level && Math.hypot(end.x - pos.x, end.y - pos.y) < 0.7;
      if (close && withinReach(this.world, pos, goal, this.isOpen)) {
        this.cancel();
        this.use(goal.id);
        return;
      }
    }
    let to = path[this.index];
    while (to && to.level === pos.level && Math.hypot(to.x - pos.x, to.y - pos.y) < 0.03) {
      to = path[++this.index];
      this.best = Infinity;
    }
    if (!to) {
      this.cancel();
      return;
    }
    if (to.level !== pos.level) {
      // The next point is on another floor: we are standing at the stairs.
      if (this.waiting-- > 0) return;
      const stairs = this.nearest(pos, 'stairs', 2.4);
      if (!stairs) this.cancel();
      else this.use(stairs.id);
      this.waiting = 16;
      return;
    }
    const dx = to.x - pos.x;
    const dy = to.y - pos.y;
    const d = Math.hypot(dx, dy);
    const door = this.closedDoor(pos, dx / d, dy / d, Math.min(d, 0.95));
    if (door) {
      // Wait in front of it: pushing against a closed door only slides along the wall.
      if (this.waiting-- > 0) return;
      if (this.knocks++ >= 3) this.cancel();
      else this.use(door.id);
      this.waiting = 14;
      return;
    }
    this.waiting = this.knocks = 0;
    if (d < this.best - 0.02) {
      this.best = d;
      this.stuck = 0;
    } else if (++this.stuck > 14) {
      this.cancel();
      return;
    }
    out.run = this.run && (d > 0.5 || this.index < path.length - 1);
    // The last step before a corner is shortened to land on it: cutting corners catches on door jambs.
    const step = ((out.run ? SIM.RUN_SPEED : SIM.WALK_SPEED) * SIM.TICK_MS) / 1000;
    // The server takes anything below 0.05 for a tired joystick.
    const k = Math.min(1, Math.max(0.06, d / step));
    out.dx = (dx / d) * k;
    out.dy = (dy / d) * k;
  }

  /** The first shut door that the next `reach` tiles of the way go through. */
  private closedDoor(pos: WorldPos, ux: number, uy: number, reach: number): Interactable | null {
    for (const { item, def } of this.doors) {
      if (def.level !== pos.level || Math.abs(def.x - pos.x) > 2 || Math.abs(def.y - pos.y) > 2 || this.isOpen(def.id)) continue;
      const across = def.side === 'N' ? uy : ux;
      const gap = def.side === 'N' ? def.y - pos.y : def.x - pos.x;
      const t = gap / across;
      if (!(t >= 0 && t <= reach + 0.4)) continue;
      const along = def.side === 'N' ? pos.x + ux * t - def.x : pos.y + uy * t - def.y;
      if (along > -0.1 && along < 1.1) return item;
    }
    return null;
  }

  private nearest(pos: WorldPos, kind: Interactable['kind'], reach: number): Interactable | null {
    let found: Interactable | null = null;
    let min = reach;
    for (const i of this.world.map.interactables) {
      if (i.kind !== kind || i.level !== pos.level) continue;
      const d = Math.hypot(i.x - pos.x, i.y - pos.y);
      if (d < min) {
        min = d;
        found = i;
      }
    }
    return found;
  }
}
