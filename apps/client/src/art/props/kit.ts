import { surf, type Builder, type Rand, type Surf, type V2, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import type { Decals } from '../materials/decals';
import { PAL, mix, shade } from '../materials/palette';

/** Reusable carpentry, ironwork and foliage. Local space: origin on the floor, front towards +z, y up. */
export const wood = (c: number, jit = 0.09, o: Omit<Surf, 'c' | 't'> = {}): Surf => surf(c, TEX.wood, { jit, spec: 0.14, gloss: 0.32, ...o });
/** Painted boards: much calmer than bare wood. */
export const coat = (c: number, jit = 0.05, o: Omit<Surf, 'c' | 't'> = {}): Surf => surf(c, TEX.painted, { jit, spec: 0.16, gloss: 0.34, ...o });
export const polish = (c: number): Surf => surf(c, TEX.wood, { jit: 0.05, spec: 0.55, gloss: 0.62, s: 0.8 });
export const iron = (c: number = PAL.iron): Surf => surf(c, TEX.metal, { spec: 0.5, gloss: 0.5, metal: 0.35, jit: 0.05 });
export const brass: Surf = surf(PAL.brass, TEX.metal, { spec: 0.8, gloss: 0.72, metal: 0.75 });
export const gold: Surf = surf(0xe2b04c, TEX.metal, { spec: 0.9, gloss: 0.75, metal: 0.8 });
export const cloth = (c: number, jit = 0.03): Surf => surf(c, TEX.cloth, { spec: 0.05, gloss: 0.1, jit });
export const leather = (c: number = PAL.leather): Surf => surf(c, TEX.leather, { spec: 0.35, gloss: 0.45, jit: 0.05 });
export const stone = (c: number = PAL.stone): Surf => surf(c, TEX.rock, { spec: 0.1, gloss: 0.2, jit: 0.08, s: 1.2 });
export const paint = (c: number, spec = 0.3, gloss = 0.5): Surf => surf(c, TEX.flat, { spec, gloss, jit: 0.02 });
export const glassy = (c: number, glow = 0): Surf => surf(c, TEX.flat, { spec: 0.9, gloss: 0.88, glow });
export const decal = (c = 0xffffff, spec = 0.06): Surf => surf(c, TEX.decal, { spec, gloss: 0.2 });

/** Decal on a vertical board facing +z, centred at (x, y), height h. */
export function picture(b: Builder, d: Decals, key: string, x: number, y: number, z: number, w: number, h: number, tint = 0xffffff): void {
  b.quad([x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z], decal(tint), d.uv(key));
}
/** Decal lying on a horizontal surface, top edge away from the viewer (-z). */
export function flatDecal(b: Builder, d: Decals, key: string, x: number, y: number, z: number, w: number, h: number, ry = 0): void {
  b.at(x, y, z, () => b.quad([-w / 2, 0, h / 2], [w / 2, 0, h / 2], [w / 2, 0, -h / 2], [-w / 2, 0, -h / 2], decal(), d.uv(key)), ry);
}

/** Ring of bent staves: barrels, tubs, buckets. r(t) gives the radius from bottom to top. */
export function staves(b: Builder, r: (t: number) => number, h: number, n: number, s: Surf, thick = 0.03): void {
  const da = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) {
    const a0 = i * da, g = da * 0.045;
    const lift = b.rnd.range(0, 0.012);
    b.sheet(5, 2, (t, v) => {
      const a = a0 + g + (da - 2 * g) * v, k = r(t) * (v === 0.5 ? 1.012 : 1);
      return [Math.sin(a) * k, t * h + lift * t, Math.cos(a) * k];
    }, s, { flip: true, uv: [h, r(0.5) * da] });
    // Rim of each stave, so open tubs show thickness.
    const p = (a: number, k: number): V3 => [Math.sin(a) * k, h + lift, Math.cos(a) * k];
    b.quad(p(a0 + g, r(1)), p(a0 + da - g, r(1)), p(a0 + da - g, r(1) - thick), p(a0 + g, r(1) - thick), s);
  }
  b.lathe([[0, 0], [r(0) - 0.004, 0], [r(0) - 0.012, h * 0.02], [r(0.5) - 0.012, h * 0.5], [r(1) - 0.012, h * 0.98]], n, { ...s, c: shade(s.c, 0.35), jit: 0 });
}
export function hoop(b: Builder, y: number, r: number, h: number, s: Surf, seg = 20): void {
  b.at(0, y, 0, () => b.lathe([[r, -h / 2], [r + 0.012, -h / 2 + 0.004], [r + 0.012, h / 2 - 0.004], [r, h / 2]], seg, s));
}
export function barrel(b: Builder, r: number, h: number, c: number, o: { open?: number; hoops?: number; band?: number } = {}): void {
  const R = (t: number): number => r * (0.8 + 0.2 * Math.sin(Math.PI * (0.06 + 0.88 * t)));
  staves(b, R, h, 14, wood(c, 0.13));
  for (const t of [0.09, 0.3, 0.7, 0.91]) hoop(b, h * t, R(t) + 0.002, h * 0.055, iron(o.band ?? 0x5a4a40));
  if (o.open === undefined) b.at(0, h - 0.035, 0, () => { b.cyl(0, 0, 0, R(1) - 0.025, R(1) - 0.025, 0.012, 14, wood(shade(c, 0.92))); b.box(0, 0.014, 0, R(1) * 1.7, 0.012, 0.012, wood(shade(c, 0.5))); b.cyl(R(1) * 0.45, 0.01, 0.02, 0.03, 0.026, 0.02, 8, wood(shade(c, 0.6))); });
  else b.at(0, h - 0.09, 0, () => b.cyl(0, 0, 0, R(1) - 0.028, R(1) - 0.028, 0.02, 18, surf(o.open ?? 0, TEX.flat, { spec: 0.9, gloss: 0.9 })));
}

/** Framed plank box. */
export function crate(b: Builder, w: number, h: number, d: number, c: number, lid = true): void {
  const t = 0.045, dark = shade(c, 0.78);
  b.box(0, h / 2, 0, w - t, h - 0.02, d - t, wood(shade(c, 0.45), 0));
  const n = Math.max(2, Math.round(h / 0.15));
  for (let i = 0; i < n; i++) {
    const y = ((i + 0.5) / n) * h, ph = h / n - 0.012;
    for (const s of [1, -1]) {
      b.box(0, y, (s * (d - t)) / 2, w - 0.03, ph, t * 0.7, wood(c, 0.14));
      b.box((s * (w - t)) / 2, y, 0, t * 0.7, ph, d - 0.03, wood(c, 0.14));
    }
  }
  if (lid) for (let i = 0; i < 4; i++) b.box(((i + 0.5) / 4 - 0.5) * w, h, 0, w / 4 - 0.01, 0.035, d, wood(shade(c, 1.06), 0.12), { grain: 'z' });
  for (const sx of [1, -1]) for (const sz of [1, -1]) b.box((sx * w) / 2, h / 2, (sz * d) / 2, 0.07, h + 0.02, 0.07, wood(dark), { bevel: 0.012 });
  for (const sz of [1, -1]) for (const y of [0.05, h - 0.05]) { b.box(0, y, (sz * d) / 2, w, 0.075, 0.055, wood(dark)); b.box((sz * w) / 2, y, 0, 0.055, 0.075, d, wood(dark)); }
}

export function ring(b: Builder, R: number, r: number, s: Surf, seg = 24, tube = 6, squash = 1): void {
  b.sheet(tube, seg, (u, v) => {
    const a = v * Math.PI * 2, t = u * Math.PI * 2, k = R + Math.cos(t) * r;
    return [Math.sin(a) * k, Math.sin(t) * r * squash, Math.cos(a) * k];
  }, s, { closed: true, uv: [0.2, R * 6.28] });
}
/** Spoked wheel in the xy plane, axis along z. */
export function wheel(b: Builder, R: number, s: Surf, spokes = 10, rim = 0.045, tyre: Surf | null = iron()): void {
  b.push().rotX(90);
  b.lathe([[R - rim * 1.5, -rim * 0.6], [R, -rim * 0.6], [R, rim * 0.6], [R - rim * 1.5, rim * 0.6], [R - rim * 1.5, -rim * 0.6]], 28, s);
  if (tyre) b.lathe([[R, -rim * 0.68], [R + 0.014, -rim * 0.6], [R + 0.014, rim * 0.6], [R, rim * 0.68]], 28, tyre);
  b.cyl(0, -rim * 1.2, 0, R * 0.19, R * 0.16, rim * 2.4, 12, s);
  b.cyl(0, rim * 1.1, 0, R * 0.09, R * 0.06, rim * 0.5, 8, iron(0x37302b));
  b.pop();
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    b.rod([Math.cos(a) * R * 0.12, Math.sin(a) * R * 0.12, 0], [Math.cos(a) * (R - rim), Math.sin(a) * (R - rim), 0], R * 0.055, R * 0.042, 6, s);
  }
}
/** Slightly crooked timber post with a weathered top. */
export function post(b: Builder, x: number, z: number, h: number, w: number, c: number, y0 = 0): void {
  b.box(x, y0 + h / 2, z, w, h, w, wood(c), { bevel: w * 0.16, tx: b.rnd.range(0.86, 0.98), tz: b.rnd.range(0.86, 0.98), skewX: b.rnd.j(h * 0.015), skewZ: b.rnd.j(h * 0.015), grain: 'y', dark: 0.75 });
}
export function rope(b: Builder, pts: readonly V3[], r = 0.014, c = 0xc7a673): void {
  b.tube(pts, () => r, 6, surf(c, TEX.hair, { spec: 0.05, s: 2 }), { steps: pts.length * 5 });
}

/** Glass-and-iron lantern body, base at y=0, about 0.3 tall. */
export function lanternBody(b: Builder, s = 1, frame: Surf = iron(0x3b332e)): void {
  b.push().scale(s, s, s);
  b.cyl(0, 0, 0, 0.085, 0.075, 0.035, 10, frame);
  b.lathe([[0.055, 0.035], [0.078, 0.07], [0.082, 0.15], [0.062, 0.2]], 12, glassy(PAL.lamp, 0.78));
  for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.785; b.rod([Math.sin(a) * 0.082, 0.03, Math.cos(a) * 0.082], [Math.sin(a) * 0.072, 0.21, Math.cos(a) * 0.072], 0.008, 0.008, 5, frame); }
  b.lathe([[0.1, 0.2], [0.104, 0.212], [0.05, 0.262], [0.04, 0.3], [0.056, 0.31], [0, 0.33]], 12, frame);
  b.pop();
}
export function bottle(b: Builder, x: number, y: number, z: number, h: number, c: number, r = 0.032): void {
  b.at(x, y, z, () => {
    b.lathe([[0, 0], [r, 0.004], [r, h * 0.55], [r * 0.42, h * 0.74], [r * 0.38, h * 0.95], [r * 0.5, h * 0.96], [r * 0.5, h], [0, h]], 8, glassy(c, 0.05));
    b.lathe([[r + 0.0015, h * 0.16], [r + 0.0015, h * 0.42]], 8, paint(0xead9b4));
  });
}
export const BOTTLES = [0x7a4a22, 0x3f6b46, 0x9c6a2c, 0x5a7f8a, 0x7d2f2a, 0xb8894a, 0x33513b] as const;

/** Convex boulder: a sphere shaved by random planes, which leaves broad cartoon facets with soft edges. */
export function boulder(b: Builder, x: number, y: number, z: number, rx: number, ry: number, rz: number, c: number, seed: Rand, seg = 20): void {
  const planes: [number, number, number, number][] = [];
  for (let i = 0; i < 13; i++) {
    const yy = seed.range(-0.35, 1), a = i * 2.4 + seed.j(0.5), r = Math.sqrt(Math.max(0, 1 - yy * yy));
    planes.push([Math.cos(a) * r, yy, Math.sin(a) * r, seed.range(0.66, 0.92)]);
  }
  b.ball(x, y, z, rx, ry, rz, stone(c), seg, (p) => {
    let k = 1;
    for (const q of planes) {
      const d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      if (d > 0.05) k = Math.min(k, q[3] / d);
    }
    p[0] *= k; p[1] *= k; p[2] *= k;
  }, (v) => 0.72 + 0.4 * v);
}
/** Clump of foliage: noisy blob, light on top. */
export function clump(b: Builder, x: number, y: number, z: number, r: number, c: number, sq = 0.82, seg = 18): void {
  const f = b.rnd.range(0, 9), g = b.rnd.range(0, 9);
  b.ball(x, y, z, r, r * sq, r, surf(c, TEX.grass, { spec: 0.05, jit: 0.07, s: 1.5 }), seg, (p) => {
    const k = 1 + 0.10 * Math.sin(p[0] * 7 + f) * Math.sin(p[1] * 8 + g) + 0.07 * Math.sin(p[2] * 11 + f + p[0] * 5);
    p[0] *= k; p[1] *= k; p[2] *= k;
  }, (v) => 0.62 + 0.5 * v);
}
/** Curved leaf blade. */
export function blade(b: Builder, x: number, y: number, z: number, a: number, len: number, w: number, droop: number, s: Surf): void {
  const ca = Math.sin(a), sa = Math.cos(a);
  b.sheet(2, 4, (u, v) => {
    const o = len * v * (0.35 + 0.65 * droop), up = len * (v * (1.1 - droop) - v * v * droop * 0.75), k = (u - 0.5) * w * Math.sin(Math.PI * Math.min(1, 0.18 + v * 0.82));
    return [x + ca * o + sa * k, y + up - Math.abs(u - 0.5) * w * 0.25, z + sa * o - ca * k];
  }, s, { uv: [w, len], tone: (_u, v) => 0.7 + 0.4 * v });
}
export function tuft(b: Builder, x: number, y: number, z: number, h: number, c: number, n = 7): void {
  for (let i = 0; i < n; i++) blade(b, x, y, z, (i / n) * 6.283 + b.rnd.j(0.4), h * b.rnd.range(0.7, 1.15), h * 0.16, b.rnd.range(0.25, 0.6), surf(c, TEX.flat, { jit: 0.13, spec: 0.05 }));
}
export function flower(b: Builder, x: number, y: number, z: number, h: number, c: number): void {
  const tx = x + b.rnd.j(0.04), tz = z + b.rnd.j(0.04);
  b.rod([x, y, z], [tx, y + h, tz], 0.007, 0.005, 5, paint(PAL.leafDark));
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; b.ball(tx + Math.sin(a) * 0.026, y + h, tz + Math.cos(a) * 0.026, 0.023, 0.012, 0.023, paint(c, 0.1), 6); }
  b.ball(tx, y + h + 0.008, tz, 0.016, 0.013, 0.016, paint(0xe8b53e), 6);
}

/** Turned furniture leg. */
export function leg(b: Builder, x: number, z: number, h: number, r: number, s: Surf, y0 = 0): void {
  b.at(x, y0, z, () => b.lathe([[r * 0.6, 0], [r * 0.8, h * 0.04], [r * 0.55, h * 0.12], [r, h * 0.42], [r * 0.62, h * 0.56], [r * 1.05, h * 0.66], [r * 1.05, h]], 8, s));
}
/** Board with raised frame and inset panels, front towards +z. */
export function panel(b: Builder, x: number, y: number, z: number, w: number, h: number, c: number, nx: number, ny: number, s: (c: number) => Surf = polish, depth = 0.035): void {
  b.box(x, y, z - depth * 0.4, w, h, depth * 0.6, s(shade(c, 0.78)), { bevel: 0.006 });
  const f = Math.min(0.055, w * 0.14);
  for (let i = 0; i <= nx; i++) b.box(x - w / 2 + (i / nx) * (w - f) + f / 2, y, z, f, h, depth, s(c), { grain: 'y', bevel: 0.008 });
  for (let j = 0; j <= ny; j++) b.box(x, y - h / 2 + (j / ny) * (h - f) + f / 2, z, w, f, depth * 1.02, s(c), { bevel: 0.008 });
}
/** Cloth draped over a box, with a wavy hem. */
export function drape(b: Builder, x: number, y: number, z: number, w: number, d: number, drop: number, s: Surf, wave = 0.02): void {
  const n = 36;
  const P = (a: number, r: number): V2 => { // rounded rectangle outline
    const c = Math.cos(a), si = Math.sin(a), k = 1 / Math.pow(Math.pow(Math.abs(c), 7) + Math.pow(Math.abs(si), 7), 1 / 7);
    return [si * k * (w / 2 + r), c * k * (d / 2 + r)];
  };
  b.sheet(n, 7, (u, v) => {
    const a = u * Math.PI * 2;
    if (v < 0.3) { const q = P(a, 0); const t = v / 0.3; return [x + q[0] * t, y, z + q[1] * t]; }
    const t = (v - 0.3) / 0.7, f = Math.sin(a * 12) * wave * t, q = P(a, 0.012 + f + 0.018 * t);
    return [x + q[0], y - drop * t * t * 0.2 - drop * t * 0.8, z + q[1]];
  }, s, { closed: true, flip: true, uv: [(w + d) * 2, drop + 0.4] });
}
export function sackBody(b: Builder, x: number, y: number, z: number, r: number, h: number, c: number, lean = 0): void {
  const k = b.rnd.range(0, 6);
  b.at(x, y, z, () => {
    b.sheet(26, 14, (u, v) => {
      const a = u * Math.PI * 2, fold = Math.max(0, v - 0.42) * 0.42 * Math.sin(a * 9 + k), slump = 0.07 * Math.sin(a * 2 + k) * (1 - v);
      const body = v < 0.8 ? Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, v - 0.24) / 0.6, 2.4))) * (0.9 + 0.16 * Math.sin(Math.min(1, v * 3) * 2.4)) : 0.2 + (v - 0.84) * 0.9;
      const R = r * Math.max(0.2, body) * (1 + fold + slump);
      return [Math.sin(a) * R, h * (v < 0.8 ? v * 1.0 : 0.8 + (v - 0.8) * 0.75) + 0.02 * Math.sin(a * 3 + k) * v, Math.cos(a) * R * 0.86];
    }, surf(c, TEX.felt, { spec: 0.02, jit: 0.06 }), { closed: true, uv: [r * 6, h], tone: (u, v) => (0.74 + 0.32 * Math.min(1, v * 1.5)) * (1 + 0.16 * Math.max(0, v - 0.4) * Math.sin(u * Math.PI * 18 + k)) });
    b.at(0, h * 0.81, 0, () => ring(b, r * 0.21, 0.016, surf(0x7a5230, TEX.hair), 12, 5));
  }, 0, 0, lean);
}
export const tint = mix;
export function candle(b: Builder, x: number, y: number, z: number, h: number): void {
  b.cyl(x, y, z, 0.016, 0.014, h, 8, paint(0xf4e8cc, 0.3));
  b.ball(x, y + h + 0.028, z, 0.012, 0.028, 0.012, glassy(0xffcf6a, 1), 8);
}
