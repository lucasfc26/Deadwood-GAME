/**
 * A building designed in its own coordinates: x across the facade, y from the back wall (0) to the facade (d).
 * Templates only ever think "facade towards +y"; stamp.ts mirrors and turns the result when it is placed in town.
 */
import type { Door, Edge, EdgeSide, FloorKind, InteractKind, Level, PropKind, Rect, Rng, Vec2 } from '@deadwood/shared';
import { WALL_HALF } from './collision.js';
import { PROP_SPECS, PROP_VERBS } from './prop-specs.js';

export type Rot = 0 | 1 | 2 | 3;
export interface LocalRoom extends Rect {
  kind: string;
  level: Level;
  floor: FloorKind;
}
export interface LocalDoor extends Edge {
  kind: Door['kind'];
  style: Door['style'];
}
export interface LocalProp extends Vec2 {
  kind: PropKind;
  level: Level;
  rot: Rot;
  variant: number;
  solid: { hx: number; hy: number } | null;
  opaque: boolean;
}
export interface LocalInteract extends Vec2 {
  kind: InteractKind;
  level: Level;
  radius: number;
  ms: number;
  /** Index into props, or null when the thing has no prop of its own (a bell rope). */
  prop: number | null;
}
export interface LocalLight extends Vec2 {
  level: Level;
  z: number;
  radius: number;
  color: number;
  flicker: number;
}
export interface LocalStairs {
  bottom: Vec2;
  top: Vec2;
  /** Prop index on the ground floor. */
  prop: number;
}

const FREE = 0;
/** Walkable and must stay so: both sides of doors, ends of stairs. */
const KEEP = 1;
const BLOCKED = 2;

/** Unit vector a prop looks at, per rotation. */
export const FRONT: readonly Readonly<Vec2>[] = [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }];
/** Rotation that looks towards a direction. */
export const rotTowards = (dx: number, dy: number): Rot => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0);

export const WARM = 0xffb45e;
export const FIRE = 0xff7a2f;

export interface PlaceOptions {
  /** Do not register the default interaction of the prop. */
  mute?: boolean;
  /** Replace the default verb. */
  verb?: InteractKind;
  ms?: number;
  variant?: number;
}

export class Blueprint {
  readonly rooms: LocalRoom[] = [];
  readonly doors: LocalDoor[] = [];
  readonly windows: Edge[] = [];
  readonly props: LocalProp[] = [];
  readonly interacts: LocalInteract[] = [];
  readonly lights: LocalLight[] = [];
  stairs: LocalStairs | null = null;

  private readonly grid: [Int16Array, Int16Array];
  private readonly state: [Uint8Array, Uint8Array];
  private readonly openings = new Set<string>();
  private readonly edgeUse = new Map<string, 'door' | 'window'>();
  /** Wall faces already dressed, so that two things never hang on the same spot. Keyed by tile + rotation. */
  private readonly dressed = new Set<string>();
  /** Tile rectangles of props that somebody must be able to reach. */
  private readonly mustReach: { level: Level; rect: Rect }[] = [];

  constructor(readonly w: number, readonly d: number, readonly storeys: 1 | 2, readonly rng: Rng) {
    this.grid = [new Int16Array(w * d).fill(-1), new Int16Array(w * d).fill(-1)];
    this.state = [new Uint8Array(w * d), new Uint8Array(w * d)];
  }

  // ------------------------------------------------------------ structure

  room(kind: string, floor: FloorKind, level: Level, x: number, y: number, w: number, h: number): LocalRoom {
    if (x < 0 || y < 0 || x + w > this.w || y + h > this.d || w < 1 || h < 1) throw new Error(`room ${kind} out of bounds`);
    const room: LocalRoom = { kind, floor, level, x, y, w, h };
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        const i = ty * this.w + tx;
        if (this.grid[level][i] !== -1) throw new Error(`room ${kind} overlaps another`);
        this.grid[level][i] = this.rooms.length;
      }
    }
    this.rooms.push(room);
    return room;
  }

  roomIndex(level: Level, x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.w || y >= this.d ? -1 : (this.grid[level][y * this.w + x] as number);
  }

  /** What stands on an edge: walls are implied by two different rooms (or a room and the outside) meeting. */
  edgeAt(level: Level, side: EdgeSide, x: number, y: number): 'none' | 'wall' | 'door' | 'window' {
    const a = this.roomIndex(level, x, y);
    const b = side === 'N' ? this.roomIndex(level, x, y - 1) : this.roomIndex(level, x - 1, y);
    if (a === b) return 'none';
    const key = edgeKey(level, side, x, y);
    if (this.openings.has(key)) return 'none';
    return this.edgeUse.get(key) ?? 'wall';
  }

  isExterior(level: Level, side: EdgeSide, x: number, y: number): boolean {
    const a = this.roomIndex(level, x, y);
    const b = side === 'N' ? this.roomIndex(level, x, y - 1) : this.roomIndex(level, x - 1, y);
    return (a === -1) !== (b === -1);
  }

  /** Every wall edge, for the stamper. */
  *walls(): Generator<Edge & { exterior: boolean }> {
    for (const level of this.storeys === 2 ? ([0, 1] as const) : ([0] as const)) {
      for (let y = 0; y <= this.d; y++) {
        for (let x = 0; x <= this.w; x++) {
          for (const side of ['N', 'W'] as const) {
            if (this.edgeAt(level, side, x, y) === 'wall') yield { level, side, x, y, exterior: this.isExterior(level, side, x, y) };
          }
        }
      }
    }
  }

  door(level: Level, side: EdgeSide, x: number, y: number, kind: Door['kind'], style: Door['style']): void {
    if (this.edgeAt(level, side, x, y) !== 'wall') throw new Error(`door on a non-wall edge ${side} ${x},${y}`);
    this.edgeUse.set(edgeKey(level, side, x, y), 'door');
    this.doors.push({ level, side, x, y, kind, style });
    this.keep(level, x, y);
    if (side === 'N') this.keep(level, x, y - 1);
    else this.keep(level, x - 1, y);
  }

  keep(level: Level, x: number, y: number): void {
    if (this.roomIndex(level, x, y) !== -1) this.state[level][y * this.w + x] = KEEP;
  }

  /** Removes the wall between two rooms along their whole border (or `span` tiles of it), making an open plan. */
  open(a: LocalRoom, b: LocalRoom, span = Infinity): void {
    const edges = this.sharedEdges(a, b);
    const from = edges.length > span ? this.rng.int(0, edges.length - span) : 0;
    edges.slice(from, from + Math.min(span, edges.length)).forEach((e) => {
      this.openings.add(edgeKey(e.level, e.side, e.x, e.y));
      if (span === Infinity) return;
      this.keep(e.level, e.x, e.y);
      this.keep(e.level, e.side === 'N' ? e.x : e.x - 1, e.side === 'N' ? e.y - 1 : e.y);
    });
  }

  sharedEdges(a: LocalRoom, b: LocalRoom): Edge[] {
    const ia = this.rooms.indexOf(a);
    const ib = this.rooms.indexOf(b);
    const out: Edge[] = [];
    for (let y = a.y; y <= a.y + a.h; y++) {
      for (let x = a.x; x <= a.x + a.w; x++) {
        for (const side of ['N', 'W'] as const) {
          const p = this.roomIndex(a.level, x, y);
          const q = side === 'N' ? this.roomIndex(a.level, x, y - 1) : this.roomIndex(a.level, x - 1, y);
          if ((p === ia && q === ib) || (p === ib && q === ia)) out.push({ level: a.level, side, x, y });
        }
      }
    }
    return out;
  }

  /**
   * Puts a door between two rooms. Prefers edges away from corners (furniture needs the corners) and never opens on
   * a blocked tile, such as the stairwell. Returns false when the rooms do not touch usefully.
   */
  link(a: LocalRoom, b: LocalRoom, kind: Door['kind'] = 'inner', style: Door['style'] = 'wood', allowed: (e: Edge) => boolean = () => true): boolean {
    const usable = this.sharedEdges(a, b).filter((e) => {
      const other = e.side === 'N' ? { x: e.x, y: e.y - 1 } : { x: e.x - 1, y: e.y };
      return (
        this.edgeAt(e.level, e.side, e.x, e.y) === 'wall' && allowed(e) &&
        this.state[e.level][e.y * this.w + e.x] !== BLOCKED && this.state[e.level][other.y * this.w + other.x] !== BLOCKED
      );
    });
    if (usable.length === 0) return false;
    const inner = usable.length > 2 ? usable.slice(1, -1) : usable;
    const e = this.rng.pick(inner);
    this.door(e.level, e.side, e.x, e.y, kind, style);
    return true;
  }

  /** Door to the outside. `wall`: B(ack), F(ront), L(eft), R(ight). */
  exit(room: LocalRoom, wall: 'B' | 'F' | 'L' | 'R', kind: 'main' | 'back', style: Door['style'], near?: number): void {
    const options: Edge[] = [];
    if (wall === 'B' || wall === 'F') {
      for (let x = room.x; x < room.x + room.w; x++) options.push({ level: 0, side: 'N', x, y: wall === 'B' ? 0 : this.d });
    } else {
      for (let y = room.y; y < room.y + room.h; y++) options.push({ level: 0, side: 'W', x: wall === 'L' ? 0 : this.w, y });
    }
    const usable = options.filter((e) => {
      const tx = e.side === 'W' && e.x === this.w ? e.x - 1 : e.x;
      const ty = e.side === 'N' && e.y === this.d ? e.y - 1 : e.y;
      return this.edgeAt(0, e.side, e.x, e.y) === 'wall' && this.state[0][ty * this.w + tx] !== BLOCKED;
    });
    const inner = usable.length > 2 ? usable.slice(1, -1) : usable;
    if (inner.length === 0) throw new Error(`no room for an exit in ${room.kind}`);
    const pos = (e: Edge) => (e.side === 'N' ? e.x : e.y);
    const e = near === undefined ? this.rng.pick(inner) : inner.reduce((p, q) => (Math.abs(pos(q) - near) < Math.abs(pos(p) - near) ? q : p));
    this.door(0, e.side, e.x, e.y, kind, style);
  }

  /**
   * Straight staircase along x on row `y`, on both levels: three tiles of steps, the bottom end before them and the
   * top end after them. `up` is the climbing direction.
   */
  addStairs(x: number, y: number, up: 1 | -1): void {
    const bottom = { x: (up === 1 ? x - 1 : x + 3) + 0.5, y: y + 0.5 };
    const top = { x: (up === 1 ? x + 3 : x - 1) + 0.5, y: y + 0.5 };
    const rot: Rot = up === 1 ? 1 : 3;
    for (const level of [0, 1] as const) {
      for (let i = 0; i < 3; i++) this.state[level][y * this.w + x + i] = BLOCKED;
      // Upstairs the same prop is the opening with its railing: solid, but nothing to hide behind.
      this.props.push({ kind: 'stairs', x: x + 1.5, y: y + 0.5, level, rot, variant: level, solid: { hx: 1.45, hy: 0.48 }, opaque: level === 0 });
      for (let i = 0; i < 3; i++) this.dressed.add(faceKey(level, x + i, y, 0));
    }
    this.keep(0, Math.floor(bottom.x), y);
    this.keep(1, Math.floor(top.x), y);
    this.stairs = { bottom, top, prop: this.props.length - 2 };
  }

  /** Evenly spaced windows on the outer walls of each room. `density` = tiles of wall per window, 0 = none. */
  addWindows(density: (room: LocalRoom, wall: 'B' | 'F' | 'L' | 'R') => number): void {
    for (const room of this.rooms) {
      const { level } = room;
      const runs: ['B' | 'F' | 'L' | 'R', EdgeSide, number, number, number][] = [];
      if (room.y === 0) runs.push(['B', 'N', room.x, 0, room.w]);
      if (room.y + room.h === this.d) runs.push(['F', 'N', room.x, this.d, room.w]);
      if (room.x === 0) runs.push(['L', 'W', 0, room.y, room.h]);
      if (room.x + room.w === this.w) runs.push(['R', 'W', this.w, room.y, room.h]);
      for (const [wall, side, x0, y0, length] of runs) {
        const per = density(room, wall);
        if (per <= 0) continue;
        const count = Math.max(1, Math.min(Math.floor(length / 2), Math.round(length / per)));
        for (let i = 0; i < count; i++) {
          const at = Math.min(length - 1, Math.floor(((i + 0.5) * length) / count));
          const x = side === 'N' ? x0 + at : x0;
          const y = side === 'N' ? y0 : y0 + at;
          if (this.edgeAt(level, side, x, y) !== 'wall') continue;
          this.edgeUse.set(edgeKey(level, side, x, y), 'window');
          this.windows.push({ level, side, x, y });
        }
      }
    }
  }

  // ------------------------------------------------------------ furniture

  private inRoomFree(room: LocalRoom, r: Rect): boolean {
    if (r.x < room.x || r.y < room.y || r.x + r.w > room.x + room.w || r.y + r.h > room.y + room.h) return false;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (this.state[room.level][y * this.w + x] !== FREE) return false;
    return true;
  }

  private fill(level: Level, r: Rect, value: number): void {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.state[level][y * this.w + x] = value;
  }

  /** All free tiles of the level still form one region and every useful prop can still be approached. */
  private stillWalkable(level: Level): boolean {
    const { w, d } = this;
    const state = this.state[level];
    const seen = new Uint8Array(w * d);
    let total = 0;
    let first = -1;
    for (let i = 0; i < w * d; i++) {
      if (this.grid[level][i] === -1 || state[i] === BLOCKED) continue;
      total++;
      if (first < 0) first = i;
    }
    if (first < 0) return false;
    const stack = [first];
    seen[first] = 1;
    let reached = 0;
    const passable = (side: EdgeSide, x: number, y: number) => {
      const e = this.edgeAt(level, side, x, y);
      return e === 'none' || e === 'door';
    };
    while (stack.length > 0) {
      const i = stack.pop() as number;
      reached++;
      const x = i % w;
      const y = (i - x) / w;
      const go = (nx: number, ny: number, ok: boolean) => {
        if (!ok || nx < 0 || ny < 0 || nx >= w || ny >= d) return;
        const j = ny * w + nx;
        if (seen[j] === 1 || state[j] === BLOCKED || this.grid[level][j] === -1) return;
        seen[j] = 1;
        stack.push(j);
      };
      go(x, y - 1, passable('N', x, y));
      go(x, y + 1, passable('N', x, y + 1));
      go(x - 1, y, passable('W', x, y));
      go(x + 1, y, passable('W', x + 1, y));
    }
    if (reached !== total) return false;
    return this.mustReach.every((m) => m.level !== level || this.approachable(level, m.rect));
  }

  /** Some free tile of the same room touches the rectangle, diagonals included (chairs surround a card table). */
  private approachable(level: Level, r: Rect): boolean {
    const room = this.roomIndex(level, r.x, r.y);
    for (let y = r.y - 1; y <= r.y + r.h; y++) {
      for (let x = r.x - 1; x <= r.x + r.w; x++) {
        if (this.roomIndex(level, x, y) === room && this.state[level][y * this.w + x] !== BLOCKED) return true;
      }
    }
    return false;
  }

  /**
   * Places a prop with its top-left tile at (tx, ty). Refuses (null) instead of blocking a door, sealing a corner or
   * burying something useful: templates can therefore ask freely and accept what fits.
   */
  place(kind: PropKind, room: LocalRoom, tx: number, ty: number, rot: Rot, opts: PlaceOptions = {}, backed = false): LocalProp | null {
    const spec = PROP_SPECS[kind];
    const turned = rot % 2 === 1;
    const rect: Rect = { x: tx, y: ty, w: turned ? spec.td : spec.tw, h: turned ? spec.tw : spec.td };
    const { level } = room;
    if (spec.solid) {
      if (!this.inRoomFree(room, rect)) return null;
      this.fill(level, rect, BLOCKED);
      const verb = PROP_VERBS[kind] !== undefined || opts.verb !== undefined;
      if (verb && !opts.mute) this.mustReach.push({ level, rect });
      if (!this.stillWalkable(level)) {
        this.fill(level, rect, FREE);
        if (verb && !opts.mute) this.mustReach.pop();
        return null;
      }
    }
    const solid = spec.solid ? (turned ? { hx: spec.solid.hy, hy: spec.solid.hx } : { ...spec.solid }) : null;
    const pos = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    if (backed) {
      const gap = WALL_HALF + 0.02;
      const depth = spec.solid ? spec.solid.hy : 0.02;
      if (rot === 0) pos.y = rect.y + gap + depth;
      if (rot === 1) pos.x = rect.x + rect.w - gap - depth;
      if (rot === 2) pos.y = rect.y + rect.h - gap - depth;
      if (rot === 3) pos.x = rect.x + gap + depth;
    }
    const prop: LocalProp = { kind, ...pos, level, rot, variant: opts.variant ?? this.rng.int(0, 7), solid, opaque: spec.opaque };
    this.props.push(prop);
    this.addVerb(prop, opts);
    return prop;
  }

  /** Adds a prop at an exact spot without reserving tiles, for pieces that a template has already reasoned about. */
  exact(kind: PropKind, level: Level, x: number, y: number, rot: Rot, opts: PlaceOptions = {}): LocalProp {
    const spec = PROP_SPECS[kind];
    const solid = spec.solid ? (rot % 2 === 1 ? { hx: spec.solid.hy, hy: spec.solid.hx } : { ...spec.solid }) : null;
    const prop: LocalProp = { kind, x, y, level, rot, variant: opts.variant ?? this.rng.int(0, 7), solid, opaque: spec.opaque };
    this.props.push(prop);
    this.addVerb(prop, opts);
    return prop;
  }

  private addVerb(prop: LocalProp, opts: PlaceOptions): void {
    if (opts.mute) return;
    const base = PROP_VERBS[prop.kind];
    const kind = opts.verb ?? base?.kind;
    if (!kind) return;
    const spec = PROP_SPECS[prop.kind];
    // Long props are used from farther away, measured from their centre.
    const radius = 1.5 + (Math.max(spec.tw, spec.td) - 1) * 0.35;
    this.interacts.push({ kind, x: prop.x, y: prop.y, level: prop.level, radius, ms: opts.ms ?? base?.ms ?? 2000, prop: this.props.length - 1 });
  }

  /** Claims the wall face behind a tile, for pieces placed with exact(). */
  dress(level: Level, x: number, y: number, rot: Rot): void {
    this.dressed.add(faceKey(level, x, y, rot));
  }

  block(level: Level, x: number, y: number): void {
    this.state[level][y * this.w + x] = BLOCKED;
  }

  /** Puts a prop with its back to a wall, anywhere it fits. `rots` limits which walls (0 = back wall, 2 = facade). */
  against(kind: PropKind, room: LocalRoom, opts: PlaceOptions & { rots?: readonly Rot[]; corner?: boolean } = {}): LocalProp | null {
    const spec = PROP_SPECS[kind];
    const spots: { x: number; y: number; rot: Rot; score: number }[] = [];
    for (const rot of opts.rots ?? ([0, 1, 2, 3] as const)) {
      const turned = rot % 2 === 1;
      const w = turned ? spec.td : spec.tw;
      const h = turned ? spec.tw : spec.td;
      const cols = rot === 1 ? [room.x + room.w - w] : rot === 3 ? [room.x] : range(room.x, room.x + room.w - w);
      const rows = rot === 2 ? [room.y + room.h - h] : rot === 0 ? [room.y] : range(room.y, room.y + room.h - h);
      for (const x of cols) {
        for (const y of rows) {
          const faces = this.backFaces(x, y, w, h, rot);
          const ok = faces.every((f) => {
            const e = this.edgeAt(room.level, f.side, f.ex, f.ey);
            return !this.dressed.has(faceKey(room.level, f.tx, f.ty, rot)) && (e === 'wall' || (e === 'window' && !spec.opaque && spec.solid !== null));
          });
          if (!ok) continue;
          const inCorner = turned ? y === room.y || y + h === room.y + room.h : x === room.x || x + w === room.x + room.w;
          spots.push({ x, y, rot, score: this.rng.next() + (opts.corner && inCorner ? -1 : 0) });
        }
      }
    }
    spots.sort((a, b) => a.score - b.score);
    for (const spot of spots) {
      const prop = this.place(kind, room, spot.x, spot.y, spot.rot, opts, true);
      if (!prop) continue;
      const turned = spot.rot % 2 === 1;
      for (const f of this.backFaces(spot.x, spot.y, turned ? spec.td : spec.tw, turned ? spec.tw : spec.td, spot.rot)) {
        this.dressed.add(faceKey(room.level, f.tx, f.ty, spot.rot));
      }
      return prop;
    }
    return null;
  }

  private backFaces(x: number, y: number, w: number, h: number, rot: Rot): { tx: number; ty: number; side: EdgeSide; ex: number; ey: number }[] {
    if (rot === 0) return range(x, x + w - 1).map((tx) => ({ tx, ty: y, side: 'N', ex: tx, ey: y }));
    if (rot === 2) return range(x, x + w - 1).map((tx) => ({ tx, ty: y + h - 1, side: 'N', ex: tx, ey: y + h }));
    if (rot === 3) return range(y, y + h - 1).map((ty) => ({ tx: x, ty, side: 'W', ex: x, ey: ty }));
    return range(y, y + h - 1).map((ty) => ({ tx: x + w - 1, ty, side: 'W', ex: x + w, ey: ty }));
  }

  /** Free-standing prop at least `margin` tiles away from the room's walls. */
  floating(kind: PropKind, room: LocalRoom, margin = 1, opts: PlaceOptions & { rot?: Rot } = {}): LocalProp | null {
    const rot = opts.rot ?? (this.rng.int(0, 3) as Rot);
    const spec = PROP_SPECS[kind];
    const w = rot % 2 === 1 ? spec.td : spec.tw;
    const h = rot % 2 === 1 ? spec.tw : spec.td;
    const spots = this.rng.shuffle(
      range(room.x + margin, room.x + room.w - margin - w).flatMap((x) => range(room.y + margin, room.y + room.h - margin - h).map((y) => ({ x, y }))),
    );
    for (const { x, y } of spots) {
      const prop = this.place(kind, room, x, y, rot, opts);
      if (prop) return prop;
    }
    return null;
  }

  /** A table with chairs looking at it. The three-by-three block around it must be clear so people can pull a chair. */
  tableSet(kind: PropKind, room: LocalRoom, chairs: number, opts: PlaceOptions = {}): boolean {
    const spots = this.rng.shuffle(range(room.x + 1, room.x + room.w - 2).flatMap((x) => range(room.y + 1, room.y + room.h - 2).map((y) => ({ x, y }))));
    for (const { x, y } of spots) {
      if (!this.inRoomFree(room, { x, y, w: 1, h: 1 })) continue;
      let busy = 0;
      for (let ty = y - 1; ty <= y + 1; ty++) for (let tx = x - 1; tx <= x + 1; tx++) if (this.state[room.level][ty * this.w + tx] === BLOCKED) busy++;
      if (busy > 0 || !this.place(kind, room, x, y, 0, opts)) continue;
      let left = chairs;
      for (const rot of this.rng.shuffle([0, 1, 2, 3] as const)) {
        if (left === 0) break;
        const f = FRONT[rot] as Vec2;
        if (this.place('chair', room, x - f.x, y - f.y, rot)) left--;
      }
      return true;
    }
    return false;
  }

  light(level: Level, x: number, y: number, z: number, radius: number, color = WARM, flicker = 0.15): void {
    this.lights.push({ level, x, y, z, radius, color, flicker });
  }

  /** Every room is lit: chandeliers in halls, a wall lantern elsewhere. */
  illuminate(): void {
    for (const room of this.rooms) {
      const cx = room.x + room.w / 2;
      const cy = room.y + room.h / 2;
      if (room.w * room.h >= 24 && room.w >= 4 && room.h >= 4) {
        const long = Math.max(room.w, room.h);
        const count = long >= 9 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count;
          const x = room.w >= room.h ? room.x + room.w * t : cx;
          const y = room.w >= room.h ? cy : room.y + room.h * t;
          this.exact('chandelier', room.level, x, y, 0);
          this.light(room.level, x, y, 2, 6);
        }
        continue;
      }
      const length = Math.max(room.w, room.h);
      if (length >= 8) {
        // Corridors: one lamp at an end would leave the other half in the dark.
        const count = Math.ceil(length / 5);
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count;
          const x = room.w >= room.h ? room.x + room.w * t : cx;
          const y = room.w >= room.h ? cy : room.y + room.h * t;
          this.exact('chandelier', room.level, x, y, 0);
          this.light(room.level, x, y, 2, 4.5);
        }
        continue;
      }
      const lamp = this.against('lantern', room);
      this.light(room.level, lamp?.x ?? cx, lamp?.y ?? cy, 1.6, Math.min(5.5, 2.5 + Math.max(room.w, room.h) * 0.5), WARM, 0.25);
    }
  }
}

export const range = (from: number, to: number): number[] => {
  const out: number[] = [];
  for (let i = from; i <= to; i++) out.push(i);
  return out;
};
const edgeKey = (level: Level, side: EdgeSide, x: number, y: number) => `${level}${side}${x},${y}`;
const faceKey = (level: Level, x: number, y: number, rot: Rot) => `${level}:${x},${y}:${rot}`;

/** Splits `total` into parts, each at least its minimum, spreading the remainder at random but preferring small parts. */
export function splitWidths(rng: Rng, total: number, mins: readonly number[], maxs?: readonly number[]): number[] {
  const out = mins.slice();
  let left = total - out.reduce((a, b) => a + b, 0);
  if (left < 0) throw new Error(`cannot split ${total} into ${mins.join('+')}`);
  while (left > 0) {
    const open = out.map((_, i) => i).filter((i) => !maxs || (out[i] as number) < (maxs[i] ?? Infinity));
    const i = open.length > 0 ? rng.weighted(open, (k) => 1 / (out[k] as number)) : rng.int(0, out.length - 1);
    out[i] = (out[i] as number) + 1;
    left--;
  }
  return out;
}
