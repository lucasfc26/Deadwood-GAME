/**
 * Navigation on a half-tile lattice laid over the real collision geometry (no hand-made navmesh that could disagree
 * with move()). Links between lattice nodes are verified with the exact swept-circle test, then A* + string pulling.
 */
import type { Level, TownMap, Vec2, WorldPos } from '@deadwood/shared';
import { RADIUS, type Collision } from './collision.js';

const ALWAYS_OPEN = () => true;
/** E, SE, S, SW and their opposites: bit k goes to DX[k], DY[k]; bit k + 4 is the way back. */
const DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;
const STAIRS_COST = 3;

export class Navigation {
  private readonly gw: number;
  private readonly gh: number;
  /** Nodes per level. */
  private readonly n: number;
  private readonly links: Uint8Array;
  private readonly free: Uint8Array;
  /** Connected component per node, with stairs joined. -1 = not walkable. */
  private readonly component: Int32Array;
  /** Stairs hop: node -> node on the other level. */
  private readonly hop = new Map<number, number>();
  private readonly ends: { bottom: number; top: number; b: Vec2; t: Vec2 }[] = [];
  // A* state, reused between searches; `stamp` avoids clearing the arrays.
  private readonly g: Float64Array;
  private readonly parent: Int32Array;
  private readonly stamp: Int32Array;
  private readonly closed: Int32Array;
  private search = 0;

  constructor(private readonly map: TownMap, private readonly collision: Collision) {
    this.gw = map.width * 2 + 1;
    this.gh = map.height * 2 + 1;
    this.n = this.gw * this.gh;
    const total = this.n * 2;
    this.free = new Uint8Array(total);
    this.links = new Uint8Array(total);
    this.component = new Int32Array(total).fill(-1);
    this.g = new Float64Array(total);
    this.parent = new Int32Array(total);
    this.stamp = new Int32Array(total);
    this.closed = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (collision.isFree(this.xOf(i), this.yOf(i), this.levelOf(i), ALWAYS_OPEN)) this.free[i] = 1;
    }
    for (let i = 0; i < total; i++) {
      if (this.free[i] !== 1) continue;
      for (let k = 0; k < 4; k++) {
        const j = this.step(i, k);
        if (j < 0 || this.free[j] !== 1) continue;
        if (!collision.segmentClear(this.xOf(i), this.yOf(i), this.xOf(j), this.yOf(j), this.levelOf(i))) continue;
        this.links[i] = (this.links[i] as number) | (1 << k);
        this.links[j] = (this.links[j] as number) | (1 << (k + 4));
      }
    }
    for (const s of map.stairs) {
      const bottom = this.nodeNear({ ...s.bottom, level: 0 });
      const top = this.nodeNear({ ...s.top, level: 1 });
      if (bottom < 0 || top < 0) continue;
      this.hop.set(bottom, top);
      this.hop.set(top, bottom);
      this.ends.push({ bottom, top, b: s.bottom, t: s.top });
    }
    let label = 0;
    const stack: number[] = [];
    for (let i = 0; i < total; i++) {
      if (this.free[i] !== 1 || this.component[i] !== -1) continue;
      this.component[i] = label;
      stack.push(i);
      while (stack.length > 0) {
        const a = stack.pop() as number;
        const visit = (b: number) => {
          if (this.component[b] === -1) {
            this.component[b] = label;
            stack.push(b);
          }
        };
        for (let k = 0; k < 8; k++) if (((this.links[a] as number) >> k) & 1) visit(this.step(a, k));
        const other = this.hop.get(a);
        if (other !== undefined) visit(other);
      }
      label++;
    }
  }

  private levelOf(i: number): Level {
    return i >= this.n ? 1 : 0;
  }
  private xOf(i: number): number {
    return ((i % this.n) % this.gw) / 2;
  }
  private yOf(i: number): number {
    return Math.floor((i % this.n) / this.gw) / 2;
  }
  private step(i: number, k: number): number {
    const x = ((i % this.n) % this.gw) + (DX[k] as number);
    const y = Math.floor((i % this.n) / this.gw) + (DY[k] as number);
    if (x < 0 || y < 0 || x >= this.gw || y >= this.gh) return -1;
    return (i >= this.n ? this.n : 0) + y * this.gw + x;
  }

  /** Closest lattice node that can be walked to in a straight line; falls back to the closest free one. -1 = none. */
  nodeNear(pos: WorldPos): number {
    const base = pos.level * this.n;
    const cx = Math.round(pos.x * 2);
    const cy = Math.round(pos.y * 2);
    let fallback = -1;
    let fallbackD = Infinity;
    for (let ring = 0; ring < Math.max(this.gw, this.gh); ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let y = cy - ring; y <= cy + ring; y++) {
        if (y < 0 || y >= this.gh) continue;
        const inside = y > cy - ring && y < cy + ring;
        for (let x = cx - ring; x <= cx + ring; x += inside && ring > 0 ? 2 * ring : 1) {
          if (x < 0 || x >= this.gw) continue;
          const i = base + y * this.gw + x;
          if (this.free[i] !== 1) continue;
          const d = Math.hypot(x / 2 - pos.x, y / 2 - pos.y);
          if (d < fallbackD) {
            fallbackD = d;
            fallback = i;
          }
          if (d < bestD && ring <= 2 && this.collision.segmentClear(pos.x, pos.y, x / 2, y / 2, pos.level)) {
            bestD = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
      // Later rings can only be farther than (ring + 0.5) / 2 away.
      if (ring >= 2 && fallback >= 0 && fallbackD <= ring / 2) return fallback;
    }
    return fallback;
  }

  posOf(node: number): WorldPos {
    return { x: this.xOf(node), y: this.yOf(node), level: this.levelOf(node) };
  }

  /** Are both positions part of the same walkable region (doors open, stairs used)? */
  connected(a: WorldPos, b: WorldPos): boolean {
    const na = this.nodeNear(a);
    const nb = this.nodeNear(b);
    return na >= 0 && nb >= 0 && this.component[na] === this.component[nb];
  }

  /** Walkable nodes within `radius` of a point that belong to the same region as `region`. */
  reachableAround(pos: WorldPos, radius: number, region: WorldPos): WorldPos[] {
    const home = this.nodeNear(region);
    const out: WorldPos[] = [];
    if (home < 0) return out;
    for (let y = Math.ceil((pos.y - radius) * 2); y <= (pos.y + radius) * 2; y++) {
      for (let x = Math.ceil((pos.x - radius) * 2); x <= (pos.x + radius) * 2; x++) {
        if (x < 0 || y < 0 || x >= this.gw || y >= this.gh) continue;
        const i = pos.level * this.n + y * this.gw + x;
        if (this.component[i] === -1 || this.component[i] !== this.component[home]) continue;
        if (Math.hypot(x / 2 - pos.x, y / 2 - pos.y) <= radius) out.push(this.posOf(i));
      }
    }
    return out;
  }

  nearestFree(pos: WorldPos): WorldPos {
    if (this.collision.isFree(pos.x, pos.y, pos.level, ALWAYS_OPEN)) return { ...pos };
    const node = this.nodeNear(pos);
    return node < 0 ? { ...pos } : this.posOf(node);
  }

  /** Lower bound of the walking distance, taking the stairs when the goal is on the other level. */
  private estimate(i: number, goal: WorldPos): number {
    const x = this.xOf(i);
    const y = this.yOf(i);
    if (this.levelOf(i) === goal.level) return Math.hypot(goal.x - x, goal.y - y);
    let best = Infinity;
    for (const e of this.ends) {
      const [here, there] = goal.level === 1 ? [e.b, e.t] : [e.t, e.b];
      best = Math.min(best, Math.hypot(here.x - x, here.y - y) + STAIRS_COST + Math.hypot(goal.x - there.x, goal.y - there.y));
    }
    return best;
  }

  findPath(from: WorldPos, to: WorldPos): WorldPos[] | null {
    const target = this.nearestFree(to);
    const start = this.nodeNear(from);
    const goal = this.nodeNear(target);
    if (start < 0 || goal < 0 || this.component[start] !== this.component[goal]) return null;
    if (from.level === target.level && this.collision.segmentClear(from.x, from.y, target.x, target.y, from.level)) {
      return [{ ...from }, target];
    }
    const id = ++this.search;
    const goalPos = this.posOf(goal);
    const heap = new MinHeap();
    this.g[start] = 0;
    this.parent[start] = -1;
    this.stamp[start] = id;
    heap.push(start, this.estimate(start, goalPos));
    while (heap.size > 0) {
      const a = heap.pop();
      if (a === goal) break;
      if (this.closed[a] === id) continue;
      this.closed[a] = id;
      const relax = (b: number, cost: number) => {
        const g = (this.g[a] as number) + cost;
        if (this.stamp[b] === id && g >= (this.g[b] as number)) return;
        this.stamp[b] = id;
        this.g[b] = g;
        this.parent[b] = a;
        heap.push(b, g + this.estimate(b, goalPos));
      };
      const links = this.links[a] as number;
      for (let k = 0; k < 8; k++) if ((links >> k) & 1) relax(this.step(a, k), k % 2 === 0 ? 0.5 : Math.SQRT1_2);
      const other = this.hop.get(a);
      if (other !== undefined) relax(other, STAIRS_COST);
    }
    const raw: WorldPos[] = [];
    for (let i = goal; i >= 0; i = this.parent[i] as number) raw.push(this.posOf(i));
    raw.push({ ...from });
    raw.reverse();
    raw.push(target);
    return this.smooth(raw);
  }

  /** Keeps only the corners. Both ends of a staircase always survive, so followers know where to change level. */
  private smooth(path: readonly WorldPos[]): WorldPos[] {
    const out: WorldPos[] = [path[0]!];
    let anchor = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[anchor]!;
      const next = path[i + 1];
      const here = path[i]!;
      if (here.level !== a.level) {
        if (i - 1 !== anchor) out.push(path[i - 1]!);
        out.push(here);
        anchor = i;
      } else if (!next || (next.level === a.level && !this.collision.segmentClear(a.x, a.y, next.x, next.y, a.level, RADIUS + 0.01))) {
        out.push(here);
        anchor = i;
      }
    }
    return out;
  }
}

class MinHeap {
  private readonly keys: number[] = [];
  private readonly nodes: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, key: number): void {
    let i = this.nodes.length;
    this.nodes.push(node);
    this.keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.keys[p] as number) <= key) break;
      this.keys[i] = this.keys[p] as number;
      this.nodes[i] = this.nodes[p] as number;
      i = p;
    }
    this.keys[i] = key;
    this.nodes[i] = node;
  }

  pop(): number {
    const top = this.nodes[0] as number;
    const key = this.keys.pop() as number;
    const node = this.nodes.pop() as number;
    const size = this.nodes.length;
    if (size === 0) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && (this.keys[c + 1] as number) < (this.keys[c] as number)) c++;
      if ((this.keys[c] as number) >= key) break;
      this.keys[i] = this.keys[c] as number;
      this.nodes[i] = this.nodes[c] as number;
      i = c;
    }
    this.keys[i] = key;
    this.nodes[i] = node;
    return top;
  }
}
