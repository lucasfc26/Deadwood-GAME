import { STOREY, type Edge, type Level, type TownMap } from '@deadwood/shared';

/**
 * Presentation-only visibility geometry: what the viewer could see, and where each lamp reaches. It decides nothing
 * (the server filters what is sent); it only paints darkness and light with the shape of the town.
 *
 * Walls sit on tile edges, so a ray is a walk through the grid and never tests more than the edges it crosses.
 */
const OPEN = 0;
const WALL = 1;
const WINDOW = 2;
const DOOR = 3;

export const VERTEX_FLOATS = 5;

/** Growable triangle list. Vertex: projected x, y (pixels at zoom 1) and the offset from the origin in world units. */
export class Geometry {
  data = new Float32Array(VERTEX_FLOATS * 3 * 256);
  vertices = 0;

  clear(): void {
    this.vertices = 0;
  }
  vertex(x: number, y: number, z: number, ox: number, oy: number, oz: number): void {
    const at = this.vertices * VERTEX_FLOATS;
    if (at + VERTEX_FLOATS > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    const d = this.data;
    d[at] = (x - y) * 64;
    d[at + 1] = (x + y) * 32 - z * Z_PX;
    d[at + 2] = x - ox;
    d[at + 3] = y - oy;
    d[at + 4] = z - oz;
    this.vertices++;
  }
  /** Like `vertex`, with free data in place of the offset. */
  point(x: number, y: number, z: number, a: number, b: number, c: number): void {
    this.vertex(x, y, z, x - a, y - b, z - c);
  }
  /** Projected bounding box; empty geometry lies nowhere. */
  bounds(): { left: number; right: number; top: number; bottom: number } {
    const b = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (let i = 0; i < this.vertices; i++) {
      const x = this.data[i * VERTEX_FLOATS]!;
      const y = this.data[i * VERTEX_FLOATS + 1]!;
      b.left = Math.min(b.left, x);
      b.right = Math.max(b.right, x);
      b.top = Math.min(b.top, y);
      b.bottom = Math.max(b.bottom, y);
    }
    return b;
  }
  /** Upright rectangle in projected pixels, outside any falloff. */
  rect(x0: number, y0: number, x1: number, y1: number): void {
    this.flat(x0, y0);
    this.flat(x1, y0);
    this.flat(x1, y1);
    this.flat(x0, y0);
    this.flat(x1, y1);
    this.flat(x0, y1);
  }
  flat(sx: number, sy: number): void {
    this.vertex(0, 0, 0, 0, 0, 0);
    const at = (this.vertices - 1) * VERTEX_FLOATS;
    this.data[at] = sx;
    this.data[at + 1] = sy;
  }
}
/** Same value as PX_PER_Z in shared/iso (a literal keeps this hot path free of module lookups). */
const Z_PX = (128 / Math.SQRT2) * Math.cos(Math.PI / 6);

class LevelEdges {
  readonly n: Int32Array;
  readonly w: Int32Array;
  /** Wall height in half-storeys for edges that belong to a shell; indoors every wall is one storey. */
  readonly tallN: Uint8Array;
  readonly tallW: Uint8Array;
  readonly propStart: Int32Array;
  readonly propItems: Int32Array;

  constructor(map: TownMap, level: Level, props: Float64Array, propLevel: Uint8Array) {
    const stride = map.width + 1;
    const size = stride * (map.height + 1);
    this.n = new Int32Array(size);
    this.w = new Int32Array(size);
    this.tallN = new Uint8Array(size).fill(1);
    this.tallW = new Uint8Array(size).fill(1);
    const storeys = new Map(map.buildings.map((b) => [b.id, b.storeys]));
    const put = (e: Edge & { buildingId: string }, code: number) => {
      if (e.level !== level) return;
      const at = e.y * stride + e.x;
      (e.side === 'N' ? this.n : this.w)[at] = code;
      (e.side === 'N' ? this.tallN : this.tallW)[at] = storeys.get(e.buildingId) ?? 1;
    };
    for (const wall of map.walls) put(wall, WALL);
    for (const win of map.windows) put(win, WINDOW);
    map.doors.forEach((d, i) => put(d, DOOR + i));

    const cells: number[][] = Array.from({ length: map.width * map.height }, () => []);
    for (let i = 0; i < propLevel.length; i++) {
      if (propLevel[i] !== level) continue;
      const x1 = Math.min(map.width - 1, Math.floor(props[i * 4 + 2]!));
      const y1 = Math.min(map.height - 1, Math.floor(props[i * 4 + 3]!));
      for (let y = Math.max(0, Math.floor(props[i * 4 + 1]!)); y <= y1; y++) {
        for (let x = Math.max(0, Math.floor(props[i * 4]!)); x <= x1; x++) cells[y * map.width + x]!.push(i);
      }
    }
    this.propStart = new Int32Array(cells.length + 1);
    cells.forEach((c, i) => { this.propStart[i + 1] = this.propStart[i]! + c.length; });
    this.propItems = Int32Array.from(cells.flat());
  }
}

/** Result of the last cast, kept in fields so that casting allocates nothing. */
interface Hit {
  dist: number;
  /** Identifies the obstacle's line; equal keys on neighbouring rays mean the same straight edge. 0 = nothing hit. */
  key: number;
  /** 1: obstacle parallel to x (constant y). 2: parallel to y (constant x). */
  axis: 0 | 1 | 2;
  height: number;
}

const RAYS = 300;
const MAX_POINTS = RAYS * 5;

export class SightField {
  private readonly levels: readonly [LevelEdges, LevelEdges];
  private readonly props: Float64Array;
  private readonly seeThrough: Uint8Array;
  private readonly doorOpen: Uint8Array;
  private readonly doorIndex = new Map<string, number>();
  private readonly width: number;
  private readonly height: number;
  private readonly hit: Hit = { dist: 0, key: 0, axis: 0, height: 0 };

  // Last sweep, by increasing angle.
  private readonly cos = new Float64Array(MAX_POINTS);
  private readonly sin = new Float64Array(MAX_POINTS);
  private readonly dist = new Float64Array(MAX_POINTS);
  private readonly key = new Int32Array(MAX_POINTS);
  private readonly axis = new Uint8Array(MAX_POINTS);
  private readonly tall = new Float64Array(MAX_POINTS);
  private points = 0;
  /** Sight passes glass and stops at furniture and rocks; light does the opposite, so that it fills whole facades. */
  private solid = true;

  constructor(private readonly map: TownMap) {
    this.width = map.width;
    this.height = map.height;
    const opaque = map.props.filter((p) => p.opaque && p.solid);
    this.props = new Float64Array(opaque.length * 4);
    opaque.forEach((p, i) => {
      const s = p.solid ?? { hx: 0, hy: 0 };
      this.props.set([p.x - s.hx, p.y - s.hy, p.x + s.hx, p.y + s.hy], i * 4);
    });
    const propLevel = Uint8Array.from(opaque, (p) => p.level);
    this.levels = [new LevelEdges(map, 0, this.props, propLevel), new LevelEdges(map, 1, this.props, propLevel)];
    this.seeThrough = Uint8Array.from(map.doors, (d) => (d.style === 'batwing' || d.style === 'bars' ? 1 : 0));
    this.doorOpen = new Uint8Array(map.doors.length);
    map.doors.forEach((d, i) => this.doorIndex.set(d.id, i));
  }

  /** Returns true when the state changed. */
  setDoor(id: string, open: boolean): boolean {
    const i = this.doorIndex.get(id);
    if (i === undefined || this.doorOpen[i] === (open ? 1 : 0)) return false;
    this.doorOpen[i] = open ? 1 : 0;
    return true;
  }

  private blocked(code: number): boolean {
    if (code === OPEN) return false;
    if (code === WINDOW) return !this.solid;
    return code === WALL || (!this.doorOpen[code - DOOR] && !this.seeThrough[code - DOOR]);
  }

  private cast(level: Level, ox: number, oy: number, dx: number, dy: number, reach: number): Hit {
    const h = this.hit;
    h.dist = reach;
    h.key = 0;
    h.axis = 0;
    h.height = 0;
    const g = this.levels[level];
    const stride = this.width + 1;
    let cx = Math.floor(ox);
    let cy = Math.floor(oy);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const perX = dx === 0 ? Infinity : Math.abs(1 / dx);
    const perY = dy === 0 ? Infinity : Math.abs(1 / dy);
    let tx = dx === 0 ? Infinity : (dx > 0 ? cx + 1 - ox : ox - cx) * perX;
    let ty = dy === 0 ? Infinity : (dy > 0 ? cy + 1 - oy : oy - cy) * perY;
    while (true) {
      if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return h;
      const cell = cy * this.width + cx;
      const end = this.solid ? g.propStart[cell + 1]! : 0;
      for (let k = g.propStart[cell]!; k < end; k++) this.castProp(g.propItems[k]!, ox, oy, dx, dy, h);
      const next = Math.min(tx, ty);
      if (h.dist <= next) return h;
      if (tx < ty) {
        const line = stepX > 0 ? cx + 1 : cx;
        const at = cy * stride + line;
        const key = 0x10000 + line;
        if (this.blocked(g.w[at]!)) {
          h.dist = tx;
          h.key = key;
          h.axis = 2;
          h.height = g.tallW[at]! * STOREY;
          return h;
        }
        cx += stepX;
        tx += perX;
      } else {
        const line = stepY > 0 ? cy + 1 : cy;
        const at = line * stride + cx;
        const key = 0x20000 + line;
        if (this.blocked(g.n[at]!)) {
          h.dist = ty;
          h.key = key;
          h.axis = 1;
          h.height = g.tallN[at]! * STOREY;
          return h;
        }
        cy += stepY;
        ty += perY;
      }
    }
  }

  private castProp(i: number, ox: number, oy: number, dx: number, dy: number, h: Hit): void {
    const p = this.props;
    const x0 = p[i * 4]!;
    const y0 = p[i * 4 + 1]!;
    const x1 = p[i * 4 + 2]!;
    const y1 = p[i * 4 + 3]!;
    const ax = dx === 0 ? (ox > x0 && ox < x1 ? -Infinity : Infinity) : (dx > 0 ? x0 - ox : x1 - ox) / dx;
    const ay = dy === 0 ? (oy > y0 && oy < y1 ? -Infinity : Infinity) : (dy > 0 ? y0 - oy : y1 - oy) / dy;
    const bx = dx === 0 ? Infinity : (dx > 0 ? x1 - ox : x0 - ox) / dx;
    const by = dy === 0 ? Infinity : (dy > 0 ? y1 - oy : y0 - oy) / dy;
    const enter = Math.max(ax, ay);
    // enter <= 0: standing inside or past it.
    if (enter <= 0 || enter > Math.min(bx, by) || enter >= h.dist) return;
    h.dist = enter;
    h.axis = ax > ay ? 2 : 1;
    h.key = 0x40000 + i * 2 + (h.axis === 2 ? 1 : 0);
    h.height = 1.7;
  }

  private record(angle: number, level: Level, ox: number, oy: number, reach: number): void {
    if (this.points >= MAX_POINTS) return;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const h = this.cast(level, ox, oy, c, s, reach);
    const i = this.points++;
    this.cos[i] = c;
    this.sin[i] = s;
    this.dist[i] = h.dist;
    this.key[i] = h.key;
    this.axis[i] = h.axis;
    this.tall[i] = h.height;
  }

  /**
   * Uniform rays, plus a bisection wherever two neighbours see different things: corners land within a hundredth of a
   * degree, so shadows do not crawl while walking.
   */
  private sweep(level: Level, ox: number, oy: number, reach: number): void {
    this.points = 0;
    const step = (Math.PI * 2) / RAYS;
    this.record(0, level, ox, oy, reach);
    for (let r = 1; r <= RAYS; r++) {
      const last = this.points - 1;
      const lastKey = this.key[last]!;
      const h = this.cast(level, ox, oy, Math.cos(r * step), Math.sin(r * step), reach);
      if (h.key !== lastKey) {
        let lo = (r - 1) * step;
        let hi = r * step;
        for (let k = 0; k < 7; k++) {
          const mid = (lo + hi) / 2;
          const m = this.cast(level, ox, oy, Math.cos(mid), Math.sin(mid), reach);
          if (m.key === lastKey) lo = mid;
          else hi = mid;
        }
        this.record(lo, level, ox, oy, reach);
        this.record(hi, level, ox, oy, reach);
      }
      this.record(r * step, level, ox, oy, reach);
    }
  }

  /**
   * Floor seen from (ox, oy) as a fan, plus the faces of the walls that stop the view and look at the camera: without
   * them every facade in front of the viewer would be painted as unseen. Pass `sight = false` for
   * light: it ignores furniture (the shadow of a barrel does not climb a two-storey front) and stops at glass.
   */
  visible(level: Level, ox: number, oy: number, oz: number, reach: number, outdoors: boolean, out: Geometry, sight = true): void {
    this.solid = sight;
    this.sweep(level, ox, oy, reach);
    out.clear();
    const z = level * STOREY;
    let from = 0;
    while (from < this.points - 1) {
      let to = from + 1;
      const key = this.key[from]!;
      if (key !== 0) while (to + 1 < this.points && this.key[to] === key && this.key[to + 1] === key) to++;
      const ax = ox + this.cos[from]! * this.dist[from]!;
      const ay = oy + this.sin[from]! * this.dist[from]!;
      const bx = ox + this.cos[to]! * this.dist[to]!;
      const by = oy + this.sin[to]! * this.dist[to]!;
      out.vertex(ox, oy, z, ox, oy, oz);
      out.vertex(ax, ay, z, ox, oy, oz);
      out.vertex(bx, by, z, ox, oy, oz);
      if (key !== 0 && this.key[to] === key) this.face(from, ax, ay, bx, by, z, ox, oy, oz, outdoors, out);
      from = to;
    }
  }

  private face(i: number, ax: number, ay: number, bx: number, by: number, z: number, ox: number, oy: number, oz: number, outdoors: boolean, out: Geometry): void {
    const facesCamera = this.axis[i] === 1 ? oy > ay : ox > ax;
    if (!facesCamera) return;
    const isProp = this.key[i]! >= 0x40000;
    const top = z + (isProp || outdoors ? this.tall[i]! : STOREY);
    out.vertex(ax, ay, z, ox, oy, oz);
    out.vertex(bx, by, z, ox, oy, oz);
    out.vertex(bx, by, top, ox, oy, oz);
    out.vertex(ax, ay, z, ox, oy, oz);
    out.vertex(bx, by, top, ox, oy, oz);
    out.vertex(ax, ay, top, ox, oy, oz);
  }

  /** Free distance from a point in a direction (unit vector), up to `reach`. */
  free(level: Level, ox: number, oy: number, dx: number, dy: number, reach: number): number {
    this.solid = false;
    return this.cast(level, ox, oy, dx, dy, reach).dist;
  }
}
