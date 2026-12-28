import * as THREE from 'three';
import { TEX, type TexLayer } from '../materials/layers';

export type V2 = readonly [number, number];
export type V3 = readonly [number, number, number];

/** Surface description: paint plus the detail layer that breaks it up. */
export interface Surf {
  c: number;
  t?: TexLayer;
  /** Multiplies the layer's natural repeat. */
  s?: number;
  spec?: number;
  gloss?: number;
  /** 0..1, unlit self illumination. */
  glow?: number;
  metal?: number;
  /** Random brightness variation applied per primitive. */
  jit?: number;
}
export const surf = (c: number, t: TexLayer = TEX.flat, o: Omit<Surf, 'c' | 't'> = {}): Surf => ({ c, t, ...o });

/** Cheap deterministic hash stream: geometry must be identical for identical props. */
export class Rand {
  private s: number;
  constructor(seed: number) { this.s = (seed * 2654435761 + 0x9e3779b9) >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  /** Symmetric noise in [-a, a]. */
  j(a: number): number { return (this.next() * 2 - 1) * a; }
  int(a: number, b: number): number { return a + Math.floor(this.next() * (b - a + 1)); }
  chance(p: number): boolean { return this.next() < p; }
  pick<T>(l: readonly T[]): T { return l[Math.floor(this.next() * l.length)] as T; }
}
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Returns [bone0, bone1, weight1] and optionally [.., bone2, weight2]; bone0 takes the rest. */
export type SkinFn = (x: number, y: number, z: number) => readonly [number, number, number, number?, number?];

const DEG = Math.PI / 180;

/**
 * Accumulates chunky primitives into one interleaved-free vertex soup that a single material can draw.
 * Axes: x and z are the ground plane, y is up. Angles are in degrees.
 */
export class Builder {
  private pos = new Float32Array(3 * 4096);
  private nor = new Int8Array(4 * 4096);
  private uvs = new Float32Array(2 * 4096);
  private col = new Uint8Array(4 * 4096);
  private par = new Uint8Array(4 * 4096);
  private bone = new Uint8Array(4 * 4096);
  private wgt = new Uint8Array(4 * 4096);
  private idx = new Uint32Array(3 * 8192);
  private cap = 4096;
  nv = 0;
  ni = 0;
  /** Row-major 3x4. */
  private m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  private stack: number[][] = [];
  readonly box3 = new THREE.Box3();
  rnd: Rand;
  /** Non-linear deformation applied after the transform: this is what makes the town crooked. */
  warp: ((p: [number, number, number]) => void) | null = null;
  /** Single bone used by rigid primitives; `skinFn` overrides it per vertex (local space before the transform). */
  boneId = 0;
  skinFn: SkinFn | null = null;
  private cur = { r: 0, g: 0, b: 0, t: 0, sp: 0, gl: 0, em: 0, me: 0, s: 1, uo: 0, vo: 0 };

  constructor(readonly skinned = false, seed = 1) { this.rnd = new Rand(seed); }

  // ---------------------------------------------------------------- transform stack
  push(): this { this.stack.push(this.m.slice()); return this; }
  pop(): this { this.m = this.stack.pop() ?? this.m; return this; }
  /** Runs `fn` with the transform restored afterwards. */
  at(x: number, y: number, z: number, fn: () => void, ry = 0, rx = 0, rz = 0, s = 1): this {
    this.push().move(x, y, z);
    if (ry) this.rotY(ry);
    if (rx) this.rotX(rx);
    if (rz) this.rotZ(rz);
    if (s !== 1) this.scale(s, s, s);
    fn();
    return this.pop();
  }
  private mul(b: readonly number[]): void {
    const a = this.m;
    const o = new Array<number>(12);
    for (let r = 0; r < 3; r++) {
      const a0 = a[r * 4]!, a1 = a[r * 4 + 1]!, a2 = a[r * 4 + 2]!;
      for (let c = 0; c < 4; c++) o[r * 4 + c] = a0 * b[c]! + a1 * b[4 + c]! + a2 * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0);
    }
    this.m = o;
  }
  move(x: number, y: number, z: number): this { this.mul([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]); return this; }
  scale(x: number, y: number, z: number): this { this.mul([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]); return this; }
  rotX(d: number): this { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); this.mul([1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]); return this; }
  rotY(d: number): this { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); this.mul([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]); return this; }
  rotZ(d: number): this { const c = Math.cos(d * DEG), s = Math.sin(d * DEG); this.mul([c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]); return this; }

  // ---------------------------------------------------------------- vertices
  private grow(v: number, i: number): void {
    if (this.nv + v > this.cap) {
      while (this.nv + v > this.cap) this.cap *= 2;
      const f = <T extends Float32Array | Uint8Array | Int8Array>(a: T, k: number): T => {
        const n = new (a.constructor as new (len: number) => T)(k * this.cap);
        n.set(a as never);
        return n;
      };
      this.pos = f(this.pos, 3); this.nor = f(this.nor, 4); this.uvs = f(this.uvs, 2); this.col = f(this.col, 4); this.par = f(this.par, 4);
      this.bone = f(this.bone, 4); this.wgt = f(this.wgt, 4);
    }
    if (this.ni + i > this.idx.length) {
      let n = this.idx.length;
      while (this.ni + i > n) n *= 2;
      const a = new Uint32Array(n);
      a.set(this.idx);
      this.idx = a;
    }
  }
  /** Select paint for the following vertices. */
  use(s: Surf): this {
    const k = 1 + (s.jit ? this.rnd.j(s.jit) : 0);
    const w = s.jit ? this.rnd.j(s.jit * 0.35) : 0; // slight warm/cool drift as well as brightness
    const u = this.cur;
    u.r = Math.min(255, Math.max(0, ((s.c >> 16) & 255) * (k + w)));
    u.g = Math.min(255, Math.max(0, ((s.c >> 8) & 255) * k));
    u.b = Math.min(255, Math.max(0, (s.c & 255) * (k - w)));
    u.t = s.t ?? 0;
    u.sp = (s.spec ?? 0.18) * 255;
    u.gl = (s.gloss ?? 0.35) * 255;
    u.em = (s.glow ?? 0) * 255;
    u.me = (s.metal ?? 0) * 255;
    u.s = s.s ?? 1;
    if (u.t === 255) { u.uo = 0; u.vo = 0; } else { u.uo = this.rnd.next() * 8; u.vo = this.rnd.next() * 8; }
    return this;
  }
  /** Changes only the paint colour, keeping the rest of the current surface. */
  paint(c: number): void { this.cur.r = (c >> 16) & 255; this.cur.g = (c >> 8) & 255; this.cur.b = c & 255; }
  private tmp: [number, number, number] = [0, 0, 0];
  /** Adds one vertex in local space; `tone` multiplies the paint (painted occlusion, gradients). */
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, tone = 1): number {
    if (this.nv + 1 > this.cap) this.grow(1, 0);
    const m = this.m as [number, number, number, number, number, number, number, number, number, number, number, number];
    const p = this.tmp;
    p[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
    p[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    p[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    if (this.warp) this.warp(p);
    // Cofactor matrix handles non-uniform scale and mirroring.
    let a = (m[5] * m[10] - m[6] * m[9]) * nx + (m[6] * m[8] - m[4] * m[10]) * ny + (m[4] * m[9] - m[5] * m[8]) * nz;
    let b = (m[2] * m[9] - m[1] * m[10]) * nx + (m[0] * m[10] - m[2] * m[8]) * ny + (m[1] * m[8] - m[0] * m[9]) * nz;
    let c = (m[1] * m[6] - m[2] * m[5]) * nx + (m[2] * m[4] - m[0] * m[6]) * ny + (m[0] * m[5] - m[1] * m[4]) * nz;
    const l = 127 / (Math.hypot(a, b, c) || 1);
    a *= l; b *= l; c *= l;
    const i = this.nv++;
    const q = this.cur;
    this.pos[i * 3] = p[0]; this.pos[i * 3 + 1] = p[1]; this.pos[i * 3 + 2] = p[2];
    const bx = this.box3;
    if (p[0] < bx.min.x) bx.min.x = p[0]; if (p[0] > bx.max.x) bx.max.x = p[0];
    if (p[1] < bx.min.y) bx.min.y = p[1]; if (p[1] > bx.max.y) bx.max.y = p[1];
    if (p[2] < bx.min.z) bx.min.z = p[2]; if (p[2] > bx.max.z) bx.max.z = p[2];
    this.nor[i * 4] = a; this.nor[i * 4 + 1] = b; this.nor[i * 4 + 2] = c;
    this.uvs[i * 2] = u * q.s + q.uo; this.uvs[i * 2 + 1] = w * q.s + q.vo;
    this.col[i * 4] = Math.min(255, q.r * tone); this.col[i * 4 + 1] = Math.min(255, q.g * tone); this.col[i * 4 + 2] = Math.min(255, q.b * tone); this.col[i * 4 + 3] = q.t;
    this.par[i * 4] = q.sp; this.par[i * 4 + 1] = q.gl; this.par[i * 4 + 2] = q.em; this.par[i * 4 + 3] = q.me;
    if (this.skinned) {
      if (this.skinFn) {
        const s = this.skinFn(x, y, z);
        const w1 = Math.round(s[2] * 255), w2 = Math.round((s[4] ?? 0) * 255);
        this.bone[i * 4] = s[0]; this.bone[i * 4 + 1] = s[1]; this.bone[i * 4 + 2] = s[3] ?? 0;
        this.wgt[i * 4] = 255 - w1 - w2; this.wgt[i * 4 + 1] = w1; this.wgt[i * 4 + 2] = w2;
      } else { this.bone[i * 4] = this.boneId; this.wgt[i * 4] = 255; }
    }
    return i;
  }
  tri(a: number, b: number, c: number): void {
    if (this.ni + 3 > this.idx.length) this.grow(0, 3);
    this.idx[this.ni++] = a; this.idx[this.ni++] = b; this.idx[this.ni++] = c;
  }
  quadI(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  // ---------------------------------------------------------------- primitives
  /** Flat quad from 4 corners, counter-clockwise. UV follows world size (u along a->b). */
  quad(a: V3, b: V3, c: V3, d: V3, s: Surf, uv?: readonly [number, number, number, number]): void {
    this.use(s);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const wx = d[0] - a[0], wy = d[1] - a[1], wz = d[2] - a[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const U = Math.hypot(ux, uy, uz), W = Math.hypot(wx, wy, wz);
    const t = uv ?? [0, 0, U, W];
    const i = this.v(a[0], a[1], a[2], nx, ny, nz, t[0], t[1]);
    this.v(b[0], b[1], b[2], nx, ny, nz, t[2], t[1]);
    this.v(c[0], c[1], c[2], nx, ny, nz, t[2], t[3]);
    this.v(d[0], d[1], d[2], nx, ny, nz, t[0], t[3]);
    this.quadI(i, i + 1, i + 2, i + 3);
  }
  /**
   * Chamfered box centred on (x, y, z). Bevels share the face normals, so edges catch light like worn wood.
   * `tx`/`tz` shrink the top (taper); `skew` shifts it.
   */
  box(x: number, y: number, z: number, w: number, h: number, d: number, s: Surf, o: { bevel?: number; tx?: number; tz?: number; skewX?: number; skewZ?: number; grain?: 'x' | 'y' | 'z'; dark?: number } = {}): void {
    this.use(s);
    const min = Math.min(w, h, d);
    const b = Math.min(o.bevel ?? 0.018, min * 0.42);
    const hx = w / 2, hy = h / 2, hz = d / 2;
    const grain = o.grain ?? (w >= h && w >= d ? 'x' : h >= d ? 'y' : 'z');
    const base = this.nv;
    this.grow(24, 132);
    for (let k = 0; k < 8; k++) {
      const sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1, sz = k & 4 ? 1 : -1;
      const tx = sy > 0 ? (o.tx ?? 1) : 1, tz = sy > 0 ? (o.tz ?? 1) : 1;
      const ox = sy > 0 ? (o.skewX ?? 0) : 0, oz = sy > 0 ? (o.skewZ ?? 0) : 0;
      const tone = sy < 0 ? (o.dark ?? 1) : 1;
      const px = x + ox + sx * hx * tx, py = y + sy * hy, pz = z + oz + sz * hz * tz;
      const ix = px - sx * b, iy = py - sy * b, iz = pz - sz * b;
      // One vertex per adjacent face.
      if (grain === 'x') {
        this.v(px, iy, iz, sx, 0, 0, iz, iy, tone); this.v(ix, py, iz, 0, sy, 0, ix, iz, tone); this.v(ix, iy, pz, 0, 0, sz, ix, iy, tone);
      } else if (grain === 'y') {
        this.v(px, iy, iz, sx, 0, 0, iy, iz, tone); this.v(ix, py, iz, 0, sy, 0, ix, iz, tone); this.v(ix, iy, pz, 0, 0, sz, iy, ix, tone);
      } else {
        this.v(px, iy, iz, sx, 0, 0, iz, iy, tone); this.v(ix, py, iz, 0, sy, 0, iz, ix, tone); this.v(ix, iy, pz, 0, 0, sz, ix, iy, tone);
      }
    }
    const F = (k: number, f: number): number => base + k * 3 + f;
    this.quadI(F(1, 0), F(3, 0), F(7, 0), F(5, 0)); this.quadI(F(0, 0), F(4, 0), F(6, 0), F(2, 0));
    this.quadI(F(2, 1), F(6, 1), F(7, 1), F(3, 1)); this.quadI(F(0, 1), F(1, 1), F(5, 1), F(4, 1));
    this.quadI(F(4, 2), F(5, 2), F(7, 2), F(6, 2)); this.quadI(F(0, 2), F(2, 2), F(3, 2), F(1, 2));
    // edges: pairs of corners along each axis, joining the two faces that meet there
    const E = (k0: number, k1: number, f0: number, f1: number): void => this.quadI(F(k0, f0), F(k1, f0), F(k1, f1), F(k0, f1));
    E(0, 1, 1, 2); E(2, 3, 1, 2); E(4, 5, 1, 2); E(6, 7, 1, 2);
    E(0, 2, 0, 2); E(1, 3, 0, 2); E(4, 6, 0, 2); E(5, 7, 0, 2);
    E(0, 4, 0, 1); E(1, 5, 0, 1); E(2, 6, 0, 1); E(3, 7, 0, 1);
    for (let k = 0; k < 8; k++) this.tri(F(k, 0), F(k, 1), F(k, 2));
  }
  /** Beam between two points with a rectangular section. */
  beam(a: V3, b: V3, w: number, h: number, s: Surf, bevel?: number): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    this.push().move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    this.rotY(-Math.atan2(dz, dx) / DEG).rotZ(Math.asin(dy / (l || 1)) / DEG);
    this.box(0, 0, 0, l, h, w, s, { bevel, grain: 'x' });
    this.pop();
  }
  /** Surface of revolution around y. profile: [radius, y] from bottom to top; sharp corners are split automatically. */
  lathe(profile: readonly V2[], seg: number, s: Surf, o: { sx?: number; sz?: number; smooth?: boolean; tone?: (t: number) => number; wob?: (a: number, t: number) => number } = {}): void {
    this.use(s);
    const sx = o.sx ?? 1, sz = o.sz ?? 1;
    const rows: { r: number; y: number; nr: number; ny: number; t: number }[] = [];
    const n = profile.length;
    const seN = (i: number): V2 => {
      const p = profile[i] as V2, q = profile[i + 1] as V2;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
    };
    for (let i = 0; i < n; i++) {
      const p = profile[i] as V2;
      const t = i / (n - 1);
      const a = i > 0 ? seN(i - 1) : seN(0), c = i < n - 1 ? seN(i) : seN(n - 2);
      const dot = a[0] * c[0] + a[1] * c[1];
      if (dot < 0.72 && !o.smooth) { rows.push({ r: p[0], y: p[1], nr: a[0], ny: a[1], t }); rows.push({ r: p[0], y: p[1], nr: c[0], ny: c[1], t }); }
      else rows.push({ r: p[0], y: p[1], nr: a[0] + c[0], ny: a[1] + c[1], t });
    }
    const base = this.nv;
    let len = 0;
    this.grow(rows.length * (seg + 1), rows.length * seg * 6);
    rows.forEach((q, ri) => {
      if (ri > 0) len += Math.hypot(q.r - (rows[ri - 1]?.r ?? 0), q.y - (rows[ri - 1]?.y ?? 0));
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const w = o.wob ? o.wob(a, q.t) : 1;
        const ca = Math.sin(a), sa = Math.cos(a);
        this.v(ca * q.r * sx * w, q.y, sa * q.r * sz * w, (ca * q.nr) / sx, q.ny, (sa * q.nr) / sz, (k / seg) * Math.max(1, Math.round(q.r * 6.28)) , len, o.tone ? o.tone(q.t) : 1);
      }
    });
    for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < seg; k++) {
      const a = base + r * (seg + 1) + k;
      if ((rows[r] as { y: number }).y === (rows[r + 1] as { y: number }).y && rows[r]?.r === rows[r + 1]?.r) continue;
      this.quadI(a, a + 1, a + seg + 2, a + seg + 1);
    }
  }
  /** Cylinder or cone standing on y0 with softened rims and closed caps. */
  cyl(x: number, y0: number, z: number, r0: number, r1: number, h: number, seg: number, s: Surf, bevel = 0.012): void {
    const b = Math.min(bevel, h * 0.3, Math.max(r0, r1) * 0.4);
    this.push().move(x, y0, z);
    this.lathe([[0, 0], [Math.max(0, r0 - b), 0], [r0, b], [r1, h - b], [Math.max(0, r1 - b), h], [0, h]], seg, s);
    this.pop();
  }
  /** Round bar between two points. */
  rod(a: V3, b: V3, r0: number, r1: number, seg: number, s: Surf, bevel = 0.006): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz);
    this.push().move(a[0], a[1], a[2]);
    this.rotY(Math.atan2(dx, dz) / DEG).rotX(Math.acos(Math.max(-1, Math.min(1, dy / (l || 1)))) / DEG);
    this.cyl(0, 0, 0, r0, r1, l, seg, s, bevel);
    this.pop();
  }
  /** Ellipsoid with an optional sculpting function applied to the unit sphere point. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, s: Surf, seg = 14, sculpt?: (p: [number, number, number]) => void, tone?: (y: number) => number, color?: (u: number, v: number) => number): void {
    const rows = Math.max(4, Math.round(seg * 0.62));
    this.sheet(seg, rows, (u, v) => {
      const a = u * Math.PI * 2, b = (v - 0.5) * Math.PI;
      const p: [number, number, number] = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
      if (sculpt) sculpt(p);
      return [x + p[0] * rx, y + p[1] * ry, z + p[2] * rz];
    }, s, { closed: true, uv: [2 * Math.PI * Math.max(rx, rz), Math.PI * ry], tone: tone ? (_u, v) => tone(v) : undefined, color });
  }
  /**
   * Parametric surface with smooth normals. `closed` wraps u. Degenerate poles are fine.
   * Orientation: for a closed tube with u running counter-clockwise seen from +v, normals point outwards.
   */
  sheet(nu: number, nv: number, fn: (u: number, v: number) => V3, s: Surf, o: { closed?: boolean; uv?: V2; flip?: boolean; tone?: (u: number, v: number) => number; color?: (u: number, v: number) => number; uvAbs?: readonly [number, number, number, number] } = {}): void {
    this.use(s);
    const W = nu + 1, H = nv + 1;
    const p = new Float32Array(W * H * 3);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const q = fn(i / nu, j / nv);
      const k = (j * W + i) * 3;
      p[k] = q[0]; p[k + 1] = q[1]; p[k + 2] = q[2];
    }
    const at = (i: number, j: number, c: number): number => p[(j * W + i) * 3 + c] as number;
    const base = this.nv;
    this.grow(W * H, nu * nv * 6);
    const [U, V] = o.uv ?? [1, 1];
    const sg = o.flip ? -1 : 1;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const i0 = i > 0 ? i - 1 : o.closed ? nu - 1 : 0, i1 = i < nu ? i + 1 : o.closed ? 1 : nu;
      const j0 = j > 0 ? j - 1 : 0, j1 = j < nv ? j + 1 : nv;
      let ax = at(i1, j, 0) - at(i0, j, 0), ay = at(i1, j, 1) - at(i0, j, 1), az = at(i1, j, 2) - at(i0, j, 2);
      const bx = at(i, j1, 0) - at(i, j0, 0), by = at(i, j1, 1) - at(i, j0, 1), bz = at(i, j1, 2) - at(i, j0, 2);
      if (ax * ax + ay * ay + az * az < 1e-12) { // pole: borrow the tangent of the neighbouring ring
        const jj = j === 0 ? Math.min(1, nv) : j === nv ? nv - 1 : j;
        ax = at(i1, jj, 0) - at(i0, jj, 0); ay = at(i1, jj, 1) - at(i0, jj, 1); az = at(i1, jj, 2) - at(i0, jj, 2);
      }
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const u = i / nu, v = j / nv;
      const tu = o.uvAbs ? o.uvAbs[0] + (o.uvAbs[2] - o.uvAbs[0]) * u : u * U;
      const tv = o.uvAbs ? o.uvAbs[1] + (o.uvAbs[3] - o.uvAbs[1]) * v : v * V;
      if (o.color) this.paint(o.color(u, v));
      this.v(at(i, j, 0), at(i, j, 1), at(i, j, 2), nx * sg, ny * sg, nz * sg, tu, tv, o.tone ? o.tone(u, v) : 1);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * W + i;
      this.quadI(a, a + 1, a + W + 1, a + W);
    }
  }
  /** Swept tube through points with a radius per point (rounded ends when the radius shrinks to 0). */
  tube(pts: readonly V3[], radius: (t: number) => number, seg: number, s: Surf, o: { steps?: number; flat?: number; uvLen?: number } = {}): void {
    const n = pts.length - 1;
    const steps = o.steps ?? Math.max(4, n * 4);
    const cr = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    const P = (t: number): [number, number, number] => {
      const f = Math.min(n - 1e-6, Math.max(0, t * n)), i = Math.floor(f), k = f - i;
      const p0 = pts[Math.max(0, i - 1)] as V3, p1 = pts[i] as V3, p2 = pts[Math.min(n, i + 1)] as V3, p3 = pts[Math.min(n, i + 2)] as V3;
      return [cr(p0[0], p1[0], p2[0], p3[0], k), cr(p0[1], p1[1], p2[1], p3[1], k), cr(p0[2], p1[2], p2[2], p3[2], k)];
    };
    // Parallel-transport frame keeps the section from twisting.
    const frames: { c: [number, number, number]; a: [number, number, number]; b: [number, number, number] }[] = [];
    let ref: [number, number, number] = [0, 1, 0];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, c = P(t), q0 = P(Math.max(0, t - 0.01)), q1 = P(Math.min(1, t + 0.01));
      let d: [number, number, number] = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]];
      const l = Math.hypot(d[0], d[1], d[2]) || 1;
      d = [d[0] / l, d[1] / l, d[2] / l];
      if (i === 0 && Math.abs(d[1]) > 0.9) ref = [0, 0, 1];
      const k = ref[0] * d[0] + ref[1] * d[1] + ref[2] * d[2];
      let a: [number, number, number] = [ref[0] - d[0] * k, ref[1] - d[1] * k, ref[2] - d[2] * k];
      const m = Math.hypot(a[0], a[1], a[2]) || 1;
      a = [a[0] / m, a[1] / m, a[2] / m];
      ref = a;
      frames.push({ c, a, b: [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]] });
    }
    const flat = o.flat ?? 1;
    this.sheet(seg, steps, (u, v) => {
      const f = frames[Math.round(v * steps)]!;
      const r = Math.max(0.0005, radius(v)), an = u * Math.PI * 2, ca = Math.cos(an) * r * flat, sa = Math.sin(an) * r;
      return [f.c[0] + f.a[0] * ca + f.b[0] * sa, f.c[1] + f.a[1] * ca + f.b[1] * sa, f.c[2] + f.a[2] * ca + f.b[2] * sa];
    }, s, { closed: true, uv: [1, o.uvLen ?? 1] });
  }
  /** Extruded outline in the xy plane, centred in z, with a bevelled front and back rim. `uvRect` maps the front to a decal. */
  slab(outline: readonly V2[], depth: number, s: Surf, o: { bevel?: number; side?: Surf; uvRect?: readonly [number, number, number, number]; back?: boolean } = {}): void {
    const pts = outline.map((p) => new THREE.Vector2(p[0], p[1]));
    if (THREE.ShapeUtils.area(pts) < 0) pts.reverse();
    const n = pts.length, bev = o.bevel ?? 0.012, hz = depth / 2;
    const inset = pts.map((p, i) => {
      const a = pts[(i + n - 1) % n]!, c = pts[(i + 1) % n]!;
      const d0 = new THREE.Vector2(p.y - a.y, a.x - p.x).normalize(), d1 = new THREE.Vector2(c.y - p.y, p.x - c.x).normalize();
      const m = d0.add(d1).normalize();
      return new THREE.Vector2(p.x - m.x * bev, p.y - m.y * bev);
    });
    const tris = THREE.ShapeUtils.triangulateShape(inset, []);
    const lo = new THREE.Vector2(Infinity, Infinity), hi = new THREE.Vector2(-Infinity, -Infinity);
    for (const p of pts) { lo.min(p); hi.max(p); }
    const uv = (p: THREE.Vector2): V2 => o.uvRect
      ? [o.uvRect[0] + ((p.x - lo.x) / (hi.x - lo.x)) * (o.uvRect[2] - o.uvRect[0]), o.uvRect[1] + ((p.y - lo.y) / (hi.y - lo.y)) * (o.uvRect[3] - o.uvRect[1])]
      : [p.x, p.y];
    for (const f of o.back === false ? [1] : [1, -1]) {
      this.use(f < 0 && o.side ? o.side : s);
      const b = this.nv;
      for (const p of inset) { const t = uv(p); this.v(p.x, p.y, f * hz, 0, 0, f, t[0], t[1]); }
      for (const t of tris) this.tri(b + t[0]!, b + t[f > 0 ? 1 : 2]!, b + t[f > 0 ? 2 : 1]!);
    }
    this.use(o.side ?? s);
    let len = 0;
    for (let i = 0; i < n; i++) {
      const p = pts[i]!, q = pts[(i + 1) % n]!, ip = inset[i]!, iq = inset[(i + 1) % n]!;
      const l = p.distanceTo(q), nx = (q.y - p.y) / (l || 1), ny = (p.x - q.x) / (l || 1);
      const b = this.nv;
      this.v(ip.x, ip.y, hz, nx * 0.4, ny * 0.4, 1, len, 0); this.v(iq.x, iq.y, hz, nx * 0.4, ny * 0.4, 1, len + l, 0);
      this.v(p.x, p.y, hz - bev, nx, ny, 0.25, len, bev); this.v(q.x, q.y, hz - bev, nx, ny, 0.25, len + l, bev);
      this.v(p.x, p.y, bev - hz, nx, ny, -0.25, len, depth); this.v(q.x, q.y, bev - hz, nx, ny, -0.25, len + l, depth);
      this.v(ip.x, ip.y, -hz, nx * 0.4, ny * 0.4, -1, len, depth); this.v(iq.x, iq.y, -hz, nx * 0.4, ny * 0.4, -1, len + l, depth);
      for (let k = 0; k < 6; k += 2) this.quadI(b + k, b + k + 2, b + k + 3, b + k + 1);
      len += l;
    }
  }

  get triangles(): number { return this.ni / 3; }
  /** Geometry ready for the shared materials. Instance count switches between lit (1) and depth passes. */
  build(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    const n = this.nv;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uvs.slice(0, n * 2), 2));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col.slice(0, n * 4), 4, true));
    g.setAttribute('aPar', new THREE.BufferAttribute(this.par.slice(0, n * 4), 4, true));
    if (this.skinned) {
      g.setAttribute('aBone', new THREE.BufferAttribute(this.bone.slice(0, n * 4), 4, false));
      g.setAttribute('aWgt', new THREE.BufferAttribute(this.wgt.slice(0, n * 4), 4, true));
    }
    // Decals go last, in their own group, so they can be blended over the finished surfaces.
    const idx = this.idx.slice(0, this.ni), late: number[] = [];
    let k = 0;
    for (let i = 0; i < this.ni; i += 3) {
      if (this.col[(idx[i] as number) * 4 + 3] === 255) late.push(idx[i] as number, idx[i + 1] as number, idx[i + 2] as number);
      else { idx[k] = idx[i] as number; idx[k + 1] = idx[i + 1] as number; idx[k + 2] = idx[i + 2] as number; k += 3; }
    }
    if (late.length > 0) { idx.set(late, k); g.addGroup(0, k, 0); g.addGroup(k, late.length, 1); }
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? idx : new Uint16Array(idx), 1));
    g.instanceCount = 1;
    g.boundingBox = this.box3.clone();
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    return g;
  }
  /** Raw arrays for the bounds pass of the character baker. */
  raw(): { pos: Float32Array; bone: Uint8Array; wgt: Uint8Array; count: number } { return { pos: this.pos, bone: this.bone, wgt: this.wgt, count: this.nv }; }
}
