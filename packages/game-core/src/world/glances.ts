import type { WorldPos } from '@deadwood/shared';
import type { DoorOpen, World } from '../contracts.js';

/** How often a pair is looked at again, and for how long somebody just seen keeps showing: nobody flickers at a corner. */
const AGAIN_MS = 150, LINGER_MS = 350;
const STAIRS = 3.4;
const RING = 8;

/**
 * Sight for those who walk among the houses instead of looking at the town from above. Only walls, floors and closed
 * doors hide people: a barrel or a cart does not, because the screen itself shows what stands in front of what. The
 * camera hangs behind the player, so whatever it can see from there counts too.
 */
export class Glances {
  private readonly known = new Map<string, { until: number; seen: boolean; last: number }>();
  /** `reach`: how far from the body its camera may hang. */
  constructor(private readonly world: World, private readonly doorOpen: DoorOpen, private readonly reach: number) {}

  sees(viewer: string, target: string, a: WorldPos, b: WorldPos, now: number): boolean {
    const key = `${viewer}|${target}`;
    let k = this.known.get(key);
    if (!k) this.known.set(key, (k = { until: -Infinity, seen: false, last: -Infinity }));
    if (now >= k.until) {
      // Spread over the ticks, so that a dozen people are not all looked at in the same one.
      k.until = now + AGAIN_MS + (key.length % 3) * 50;
      k.seen = this.look(a, b);
      if (k.seen) k.last = now;
    }
    return k.seen || now - k.last < LINGER_MS;
  }

  private look(a: WorldPos, b: WorldPos): boolean {
    const { world } = this;
    let level = a.level;
    if (a.level !== b.level) {
      const low = a.level === 0 ? a : b, high = a.level === 0 ? b : a;
      if (world.isIndoors(low)) return this.onTheStairs(low, high);
      // Out of an upper window, or up to it.
      level = 1;
    }
    const clear = (x0: number, y0: number, x1: number, y1: number): boolean => world.wallsBetween({ x: x0, y: y0, level }, { x: x1, y: y1, level }, this.doorOpen) === 0;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, sx = (-dy / d) * 0.3, sy = (dx / d) * 0.3;
    const from = (x: number, y: number): boolean => clear(x, y, b.x, b.y) || clear(x, y, b.x + sx, b.y + sy) || clear(x, y, b.x - sx, b.y - sy);
    if (from(a.x, a.y)) return true;
    for (const r of this.reach > 1 ? [0.7, this.reach / 2, this.reach] : [this.reach]) {
      for (let i = 0; i < RING; i++) {
        const x = a.x + Math.cos((i / RING) * Math.PI * 2) * r, y = a.y + Math.sin((i / RING) * Math.PI * 2) * r;
        if (clear(a.x, a.y, x, y) && from(x, y)) return true;
      }
    }
    return false;
  }
  private onTheStairs(low: WorldPos, high: WorldPos): boolean {
    return this.world.map.stairs.some((s) => Math.hypot(s.bottom.x - low.x, s.bottom.y - low.y) < STAIRS && Math.hypot(s.top.x - high.x, s.top.y - high.y) < STAIRS);
  }
}
/** The third-person camera hangs up to this far behind. Null: the town is seen from above and the old rules hold. */
export const glancesFor = (view: 'iso' | 'third' | 'first', world: World, doorOpen: DoorOpen): Glances | null =>
  view === 'iso' ? null : new Glances(world, doorOpen, view === 'third' ? 3.6 : 0.4);
