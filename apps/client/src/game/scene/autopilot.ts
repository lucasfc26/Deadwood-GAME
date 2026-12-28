import { standingSpot, withinReach, type World } from '@deadwood/game-core';
import { SIM, type Door, type Interactable, type Vec2, type WorldPos } from '@deadwood/shared';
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
    if (item.kind === 'stairs') {
      // Stairs are not used but climbed: the goal is their other end.
      const s = this.world.map.stairs.find((x) => x.id === item.refId);
      return s !== undefined && this.go(from, item.level === 0 ? { ...s.top, level: 1 } : { ...s.bottom, level: 0 });
    }
    if (!this.go(from, standingSpot(this.world, item)) && !this.goAround(from, item)) return false;
    this.goal = item;
    return true;
  }
  /** The first choice may be a pocket between furniture: any other side will do. */
  private goAround(from: WorldPos, item: Interactable): boolean {
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 6;
      const r = item.radius * (k < 12 ? 0.75 : 1.15);
      const spot = { x: item.x + Math.cos(a) * r, y: item.y + Math.sin(a) * r, level: item.level };
      if (this.world.isFree(spot, SHUT) && withinReach(this.world, spot, item, SHUT) && this.go(from, spot)) return true;
    }
    return false;
  }

  go(from: WorldPos, to: WorldPos): boolean {
    const path = this.world.findPath(from, this.world.nearestFree(to));
    if (!path || path.length === 0) return false;
    this.path = path;
    this.index = 0;
    this.stuck = this.waiting = 0;
    this.best = Infinity;
    this.knocks = 0;
    this.goal = null;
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
      // Walking into the steps may have climbed them already, a little before the end of the leg.
      const resume = path.findIndex((p, i) => i > this.index && p.level === pos.level && Math.hypot(p.x - pos.x, p.y - pos.y) < 1.5);
      if (resume > 0) {
        this.index = resume;
        this.best = Infinity;
        return this.steer(pos, out);
      }
      // Otherwise we are standing in front of them: walk on.
      const ends = this.stairsAt(pos);
      if (!ends || this.waiting++ > 20) {
        this.cancel();
        return;
      }
      const dx = ends.there.x - pos.x;
      const dy = ends.there.y - pos.y;
      const d = Math.hypot(dx, dy);
      out.dx = dx / d;
      out.dy = dy / d;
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
    // The last step before a corner is shortened to land on it: cutting corners catches on door jambs.
    const step = (SIM.WALK_SPEED * SIM.TICK_MS) / 1000;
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

  /** The end of the stairs the walker is standing at, and the other one. */
  private stairsAt(pos: WorldPos): { here: Vec2; there: Vec2 } | null {
    for (const s of this.world.map.stairs) {
      const [here, there] = pos.level === 0 ? [s.bottom, s.top] : [s.top, s.bottom];
      if (Math.hypot(here.x - pos.x, here.y - pos.y) < 1) return { here, there };
    }
    return null;
  }
}
