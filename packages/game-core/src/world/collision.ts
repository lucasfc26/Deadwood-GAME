/**
 * Static geometry of a town compiled into flat arrays plus a one-tile uniform grid.
 *
 * Every solid is an axis-aligned box. Each grid cell lists the solids that a player standing *anywhere* in that cell
 * could touch, so a collision query reads exactly one cell and allocates nothing. This matters because the server
 * moves 12 players at 20 Hz per match, and the client replays its whole input buffer on every correction.
 */
import { SIM, type Edge, type Level, type TownMap, type Vec2, type WorldPos } from '@deadwood/shared';
import type { DoorOpen } from '../contracts.js';

export const RADIUS = SIM.PLAYER_RADIUS;
/** Half thickness of walls and closed doors: thin enough to leave 1-tile doorways and corridors comfortable. */
export const WALL_HALF = 0.08;
/** Longest displacement integrated at once. Must stay below RADIUS, otherwise a circle could jump over a wall. */
const MAX_STEP = 0.1;
/** Slack added to the cell lists, so that positions slightly off the cell (after a push) are still covered. */
const CELL_MARGIN = RADIUS + 0.12;
const EPS = 1e-6;

/** Codes stored per tile edge for sight and sound; DOOR + i refers to map.doors[i]. */
const OPEN = 0;
const WALL = 1;
const WINDOW = 2;
const DOOR = 3;

interface BoxList {
  x0: number[];
  y0: number[];
  x1: number[];
  y1: number[];
  door: number[];
}

/** Compressed list of item indices per cell. */
export class CellIndex {
  readonly start: Int32Array;
  readonly items: Int32Array;

  constructor(cells: number, pairs: readonly (readonly [cell: number, item: number])[]) {
    this.start = new Int32Array(cells + 1);
    for (const [cell] of pairs) this.start[cell + 1] = (this.start[cell + 1] as number) + 1;
    for (let i = 0; i < cells; i++) this.start[i + 1] = (this.start[i + 1] as number) + (this.start[i] as number);
    const cursor = this.start.slice();
    this.items = new Int32Array(pairs.length);
    for (const [cell, item] of pairs) {
      const at = cursor[cell] as number;
      this.items[at] = item;
      cursor[cell] = at + 1;
    }
  }
}

class LevelGeometry {
  readonly x0: Float64Array;
  readonly y0: Float64Array;
  readonly x1: Float64Array;
  readonly y1: Float64Array;
  /** Index into map.doors, or -1 for permanent solids. */
  readonly door: Int32Array;
  readonly near: CellIndex;
  /** Boxes of opaque props, 4 numbers each, indexed by the cells they overlap. */
  readonly opaque: Float64Array;
  readonly opaqueNear: CellIndex;
  readonly edgeN: Int32Array;
  readonly edgeW: Int32Array;

  constructor(map: TownMap, level: Level) {
    const { width: w, height: h } = map;
    const stride = w + 1;
    this.edgeN = new Int32Array(stride * (h + 1));
    this.edgeW = new Int32Array(stride * (h + 1));
    const put = (e: Edge, code: number) => {
      if (e.level === level) (e.side === 'N' ? this.edgeN : this.edgeW)[e.y * stride + e.x] = code;
    };
    for (const wall of map.walls) put(wall, WALL);
    for (const win of map.windows) put(win, WINDOW);
    map.doors.forEach((d, i) => put(d, DOOR + i));

    const boxes: BoxList = { x0: [], y0: [], x1: [], y1: [], door: [] };
    const add = (x0: number, y0: number, x1: number, y1: number, door: number) => {
      boxes.x0.push(x0);
      boxes.y0.push(y0);
      boxes.x1.push(x1);
      boxes.y1.push(y1);
      boxes.door.push(door);
    };
    // Collinear walls and windows are merged into one box: fewer solids, and no seams to snag on while sliding.
    const solidEdge = (code: number | undefined) => code === WALL || code === WINDOW;
    for (let y = 0; y <= h; y++) {
      for (let x = 0; x < w; x++) {
        const code = this.edgeN[y * stride + x] as number;
        if (code >= DOOR) add(x, y - WALL_HALF, x + 1, y + WALL_HALF, code - DOOR);
        if (!solidEdge(code)) continue;
        const from = x;
        while (x + 1 < w && solidEdge(this.edgeN[y * stride + x + 1])) x++;
        add(from, y - WALL_HALF, x + 1, y + WALL_HALF, -1);
      }
    }
    for (let x = 0; x <= w; x++) {
      for (let y = 0; y < h; y++) {
        const code = this.edgeW[y * stride + x] as number;
        if (code >= DOOR) add(x - WALL_HALF, y, x + WALL_HALF, y + 1, code - DOOR);
        if (!solidEdge(code)) continue;
        const from = y;
        while (y + 1 < h && solidEdge(this.edgeW[(y + 1) * stride + x])) y++;
        add(x - WALL_HALF, from, x + WALL_HALF, y + 1, -1);
      }
    }
    const opaque: number[] = [];
    const opaquePairs: [number, number][] = [];
    for (const p of map.props) {
      if (p.level !== level || !p.solid) continue;
      const { hx, hy } = p.solid;
      add(p.x - hx, p.y - hy, p.x + hx, p.y + hy, -1);
      if (!p.opaque) continue;
      const item = opaque.length / 4;
      opaque.push(p.x - hx, p.y - hy, p.x + hx, p.y + hy);
      forCells(w, h, p.x - hx, p.y - hy, p.x + hx, p.y + hy, (c) => opaquePairs.push([c, item]));
    }
    this.x0 = Float64Array.from(boxes.x0);
    this.y0 = Float64Array.from(boxes.y0);
    this.x1 = Float64Array.from(boxes.x1);
    this.y1 = Float64Array.from(boxes.y1);
    this.door = Int32Array.from(boxes.door);
    const pairs: [number, number][] = [];
    for (let i = 0; i < this.x0.length; i++) {
      const m = CELL_MARGIN;
      forCells(w, h, boxes.x0[i]! - m, boxes.y0[i]! - m, boxes.x1[i]! + m, boxes.y1[i]! + m, (c) => pairs.push([c, i]));
    }
    this.near = new CellIndex(w * h, pairs);
    this.opaque = Float64Array.from(opaque);
    this.opaqueNear = new CellIndex(w * h, opaquePairs);
  }
}

function forCells(w: number, h: number, x0: number, y0: number, x1: number, y1: number, visit: (cell: number) => void): void {
  const cx1 = Math.min(w - 1, Math.floor(x1));
  const cy1 = Math.min(h - 1, Math.floor(y1));
  for (let cy = Math.max(0, Math.floor(y0)); cy <= cy1; cy++) {
    for (let cx = Math.max(0, Math.floor(x0)); cx <= cx1; cx++) visit(cy * w + cx);
  }
}

/** Does segment a-b cross the box? Slab test. */
function segmentHitsBox(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0) {
    if (ax < x0 || ax > x1) return false;
  } else {
    const a = (x0 - ax) / dx;
    const b = (x1 - ax) / dx;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (dy === 0) {
    if (ay < y0 || ay > y1) return false;
  } else {
    const a = (y0 - ay) / dy;
    const b = (y1 - ay) / dy;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1;
}

const distToBox = (px: number, py: number, x0: number, y0: number, x1: number, y1: number): number =>
  Math.hypot(px < x0 ? x0 - px : px > x1 ? px - x1 : 0, py < y0 ? y0 - py : py > y1 ? py - y1 : 0);

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
}

export class Collision {
  private readonly levels: readonly [LevelGeometry, LevelGeometry];
  private readonly doorIds: readonly string[];
  /** Batwing and barred doors never hide what is behind them. */
  private readonly seeThrough: Uint8Array;
  private readonly w: number;
  private readonly h: number;
  // Scratch output of resolve(): avoids allocating a vector per sub-step.
  private rx = 0;
  private ry = 0;

  constructor(private readonly map: TownMap) {
    this.w = map.width;
    this.h = map.height;
    this.levels = [new LevelGeometry(map, 0), new LevelGeometry(map, 1)];
    this.doorIds = map.doors.map((d) => d.id);
    this.seeThrough = Uint8Array.from(map.doors, (d) => (d.style === 'batwing' || d.style === 'bars' ? 1 : 0));
  }

  private cell(x: number, y: number): number {
    const cx = x < 0 ? 0 : x >= this.w ? this.w - 1 : Math.floor(x);
    const cy = y < 0 ? 0 : y >= this.h ? this.h - 1 : Math.floor(y);
    return cy * this.w + cx;
  }

  private doorIsOpen(door: number, open: DoorOpen): boolean {
    return open(this.doorIds[door] as string);
  }

  /** Deepest overlap of the player's circle with anything solid. <= 0 means free. */
  penetration(x: number, y: number, level: Level, open: DoorOpen): number {
    const g = this.levels[level];
    let worst = Math.max(RADIUS - x, RADIUS - y, x - (this.w - RADIUS), y - (this.h - RADIUS));
    const c = this.cell(x, y);
    const end = g.near.start[c + 1] as number;
    for (let k = g.near.start[c] as number; k < end; k++) {
      const i = g.near.items[k] as number;
      const dx = Math.max((g.x0[i] as number) - x, x - (g.x1[i] as number));
      const dy = Math.max((g.y0[i] as number) - y, y - (g.y1[i] as number));
      if (dx >= RADIUS || dy >= RADIUS) continue;
      const d = dx > 0 && dy > 0 ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy);
      if (RADIUS - d <= worst) continue;
      const door = g.door[i] as number;
      if (door >= 0 && this.doorIsOpen(door, open)) continue;
      worst = RADIUS - d;
    }
    return worst;
  }

  isFree(x: number, y: number, level: Level, open: DoorOpen): boolean {
    if (!(x >= 0 && y >= 0 && x < this.w && y < this.h)) return false;
    // Upstairs only exists where there is a floor.
    if (level === 1 && this.map.floors[1][this.cell(x, y)] === 0) return false;
    return this.penetration(x, y, level, open) <= EPS;
  }

  /**
   * Pushes a circle out of solids, always solving the deepest contact first: that order is what makes a circle glide
   * along a counter made of several boxes, and round a door jamb, instead of catching on the seam.
   * Leaves the result in rx/ry and returns whether it ended up free.
   */
  private resolve(x: number, y: number, level: Level, open: DoorOpen): boolean {
    const g = this.levels[level];
    for (let iteration = 0; iteration < 8; iteration++) {
      x = Math.min(this.w - RADIUS, Math.max(RADIUS, x));
      y = Math.min(this.h - RADIUS, Math.max(RADIUS, y));
      const c = this.cell(x, y);
      const end = g.near.start[c + 1] as number;
      let worst = EPS;
      let nx = 0;
      let ny = 0;
      for (let k = g.near.start[c] as number; k < end; k++) {
        const i = g.near.items[k] as number;
        const left = (g.x0[i] as number) - x;
        const right = x - (g.x1[i] as number);
        const top = (g.y0[i] as number) - y;
        const bottom = y - (g.y1[i] as number);
        const dx = left > right ? left : right;
        const dy = top > bottom ? top : bottom;
        if (dx >= RADIUS || dy >= RADIUS) continue;
        const corner = dx > 0 && dy > 0;
        const d = corner ? Math.sqrt(dx * dx + dy * dy) : Math.max(dx, dy);
        if (RADIUS - d <= worst) continue;
        const door = g.door[i] as number;
        if (door >= 0 && this.doorIsOpen(door, open)) continue;
        worst = RADIUS - d;
        const sx = left > right ? -1 : 1;
        const sy = top > bottom ? -1 : 1;
        if (corner) {
          nx = (sx * dx) / d;
          ny = (sy * dy) / d;
        } else if (dx > dy) {
          nx = sx;
          ny = 0;
        } else {
          nx = 0;
          ny = sy;
        }
      }
      if (worst <= EPS) {
        this.rx = x;
        this.ry = y;
        return true;
      }
      x += nx * worst;
      y += ny * worst;
    }
    this.rx = x;
    this.ry = y;
    return this.penetration(x, y, level, open) <= EPS;
  }

  move(pos: WorldPos, dir: Vec2, speed: number, dtMs: number, open: DoorOpen): WorldPos {
    const len = Math.hypot(dir.x, dir.y);
    // Hostile or corrupt input (NaN, Infinity, negative time) must never poison the simulation.
    if (!(len > 1e-9) || !Number.isFinite(len) || !(speed > 0) || !(dtMs > 0)) return { x: pos.x, y: pos.y, level: pos.level };
    const total = speed * Math.min(1, len) * (Math.min(dtMs, 1000) / 1000);
    const ux = dir.x / len;
    const uy = dir.y / len;
    const steps = Math.max(1, Math.ceil(total / MAX_STEP));
    const step = total / steps;
    const { level } = pos;
    let { x, y } = pos;
    for (let i = 0; i < steps; i++) {
      const fromX = x;
      const fromY = y;
      const before = this.penetration(x, y, level, open);
      if (this.accept(x, y, x + ux * step, y + uy * step, level, before, open)) {
        x = this.rx;
        y = this.ry;
      } else if (Math.abs(ux) > EPS && this.accept(x, y, x + ux * step, y, level, before, open)) {
        x = this.rx;
        y = this.ry;
      } else if (Math.abs(uy) > EPS && this.accept(x, y, x, y + uy * step, level, before, open)) {
        x = this.rx;
        y = this.ry;
      }
      const progress = (x - fromX) * ux + (y - fromY) * uy;
      if (progress < step * 0.25 && this.aroundCorner(x, y, ux, uy, step, level, open)) {
        x = this.rx;
        y = this.ry;
      }
    }
    return { x, y, level };
  }

  /**
   * Resolves a candidate position and decides whether it is legal. Both ends being free and closer than a diameter
   * proves that no solid was crossed. A player who is already inside a solid (someone shut a door on them) may only
   * move in ways that reduce the overlap.
   */
  private accept(x: number, y: number, tx: number, ty: number, level: Level, before: number, open: DoorOpen): boolean {
    const free = this.resolve(tx, ty, level, open);
    if (before <= EPS) return free && Math.hypot(this.rx - x, this.ry - y) < RADIUS;
    return free || this.penetration(this.rx, this.ry, level, open) < before - EPS;
  }

  /**
   * Doorway forgiveness: walking straight at a door jamb or a post slides sideways when there is an opening within
   * 0.3 tiles, so entering a building never requires pixel precision.
   */
  private aroundCorner(x: number, y: number, ux: number, uy: number, step: number, level: Level, open: DoorOpen): boolean {
    for (const side of [1, -1]) {
      const px = -uy * side;
      const py = ux * side;
      const qx = x + px * 0.3;
      const qy = y + py * 0.3;
      if (this.penetration(qx, qy, level, open) > EPS || this.penetration(qx + ux * 0.4, qy + uy * 0.4, level, open) > EPS) continue;
      const tx = x + px * step;
      const ty = y + py * step;
      if (this.penetration(tx, ty, level, open) > EPS) continue;
      this.rx = tx;
      this.ry = ty;
      return true;
    }
    return false;
  }

  /** Can a player walk the straight segment a-b? Doors count as open: navigation opens them on the way. */
  segmentClear(ax: number, ay: number, bx: number, by: number, level: Level, radius = RADIUS - EPS): boolean {
    const g = this.levels[level];
    const len = Math.hypot(bx - ax, by - ay);
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minY = Math.min(ay, by);
    const maxY = Math.max(ay, by);
    // The cell lists are padded, so sampling finer than twice that padding cannot miss a clipped cell.
    const samples = Math.max(1, Math.ceil(len / 0.2));
    let last = -1;
    for (let s = 0; s <= samples; s++) {
      const t = s / samples;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      if (x < RADIUS || y < RADIUS || x > this.w - RADIUS || y > this.h - RADIUS) return false;
      const c = this.cell(x, y);
      if (c === last) continue;
      last = c;
      const end = g.near.start[c + 1] as number;
      for (let k = g.near.start[c] as number; k < end; k++) {
        const i = g.near.items[k] as number;
        if ((g.door[i] as number) >= 0) continue;
        const x0 = g.x0[i] as number;
        const y0 = g.y0[i] as number;
        const x1 = g.x1[i] as number;
        const y1 = g.y1[i] as number;
        if (maxX + radius < x0 || minX - radius > x1 || maxY + radius < y0 || minY - radius > y1) continue;
        if (segmentHitsBox(ax, ay, bx, by, x0, y0, x1, y1)) return false;
        if (distToBox(ax, ay, x0, y0, x1, y1) < radius || distToBox(bx, by, x0, y0, x1, y1) < radius) return false;
        if (
          distToSegment(x0, y0, ax, ay, bx, by) < radius ||
          distToSegment(x1, y0, ax, ay, bx, by) < radius ||
          distToSegment(x0, y1, ax, ay, bx, by) < radius ||
          distToSegment(x1, y1, ax, ay, bx, by) < radius
        ) {
          return false;
        }
      }
    }
    return true;
  }

  private edgeBlocks(code: number, open: DoorOpen | null): boolean {
    if (code < DOOR) return code === WALL;
    const door = code - DOOR;
    if (this.seeThrough[door] === 1) return false;
    return open === null || !this.doorIsOpen(door, open);
  }

  /**
   * Number of blocking edges between two points (grid traversal), stopping once `limit` is reached.
   * `open === null` treats every solid door as closed.
   */
  countEdges(ax: number, ay: number, bx: number, by: number, level: Level, open: DoorOpen | null, limit: number): number {
    // Canonical direction: A sees B exactly when B sees A, even for rays that graze a corner.
    if (bx < ax || (bx === ax && by < ay)) [ax, ay, bx, by] = [bx, by, ax, ay];
    const g = this.levels[level];
    const stride = this.w + 1;
    let cx = Math.floor(ax);
    let cy = Math.floor(ay);
    const ex = Math.floor(bx);
    const ey = Math.floor(by);
    const dx = bx - ax;
    const dy = by - ay;
    const stepY = dy > 0 ? 1 : -1;
    const deltaX = dx === 0 ? Infinity : 1 / dx;
    const deltaY = dy === 0 ? Infinity : 1 / Math.abs(dy);
    let tx = dx === 0 ? Infinity : (cx + 1 - ax) * deltaX;
    let ty = dy === 0 ? Infinity : (dy > 0 ? cy + 1 - ay : ay - cy) * deltaY;
    let count = 0;
    for (let guard = Math.abs(ex - cx) + Math.abs(ey - cy); guard > 0; guard--) {
      let code: number | undefined;
      // The end checks keep rounding from stepping past the destination cell.
      if (cy === ey || (cx !== ex && tx <= ty)) {
        cx++;
        tx += deltaX;
        code = g.edgeW[cy * stride + cx];
      } else {
        code = g.edgeN[(stepY > 0 ? cy + 1 : cy) * stride + cx];
        cy += stepY;
        ty += deltaY;
      }
      if (code !== undefined && code !== OPEN && this.edgeBlocks(code, open) && ++count >= limit) return count;
    }
    return count;
  }

  /** Tall props between two points. A prop that contains an endpoint never hides it (evidence on a shelf). */
  private opaqueBetween(ax: number, ay: number, bx: number, by: number, level: Level): boolean {
    const g = this.levels[level];
    if (g.opaque.length === 0) return false;
    const samples = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
    let last = -1;
    for (let s = 0; s <= samples; s++) {
      const t = s / samples;
      const c = this.cell(ax + (bx - ax) * t, ay + (by - ay) * t);
      if (c === last) continue;
      last = c;
      const end = g.opaqueNear.start[c + 1] as number;
      for (let k = g.opaqueNear.start[c] as number; k < end; k++) {
        const i = (g.opaqueNear.items[k] as number) * 4;
        const x0 = g.opaque[i] as number;
        const y0 = g.opaque[i + 1] as number;
        const x1 = g.opaque[i + 2] as number;
        const y1 = g.opaque[i + 3] as number;
        if (!segmentHitsBox(ax, ay, bx, by, x0, y0, x1, y1)) continue;
        if (distToBox(ax, ay, x0, y0, x1, y1) === 0 || distToBox(bx, by, x0, y0, x1, y1) === 0) continue;
        return true;
      }
    }
    return false;
  }

  sees(ax: number, ay: number, bx: number, by: number, level: Level, open: DoorOpen | null): boolean {
    if (this.countEdges(ax, ay, bx, by, level, open, 1) > 0) return false;
    // Canonical order here too, for the same symmetry reason.
    return bx < ax || (bx === ax && by < ay) ? !this.opaqueBetween(bx, by, ax, ay, level) : !this.opaqueBetween(ax, ay, bx, by, level);
  }
}
