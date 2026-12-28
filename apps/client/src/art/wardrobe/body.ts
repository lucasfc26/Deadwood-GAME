import type { SkinFn } from '../geometry/builder';
import { surf, type Builder, type Surf, type V3 } from '../geometry/builder';
import { TEX, type TexLayer } from '../materials/layers';
import { mix, shade } from '../materials/palette';
import { B, PALM_TURN, type Rest } from '../rig/skeleton';

export const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Continuous torso surface that every garment is cut from. */
export class Torso {
  private readonly knots: { t: number; x: number; z: number }[];
  readonly y0: number;
  readonly y1: number;
  readonly skin: SkinFn;
  constructor(readonly rest: Rest) {
    const b = rest.build;
    this.y0 = b.hipY - 0.055;
    this.y1 = b.neckY + 0.005;
    this.knots = [
      { t: 0, x: b.hip[0] * 0.84, z: b.hip[1] * 0.84 }, { t: 0.14, x: b.hip[0], z: b.hip[1] }, { t: 0.42, x: b.waist[0], z: b.waist[1] },
      { t: 0.74, x: b.chest[0], z: b.chest[1] }, { t: 0.89, x: b.chest[0] * 0.86, z: b.chest[1] * 0.84 }, { t: 0.965, x: b.chest[0] * 0.55, z: b.chest[1] * 0.68 }, { t: 1, x: 0.078, z: 0.076 },
    ];
    const sp = rest.joint.spine.y, ch = rest.joint.chest.y, hp = b.hipY;
    this.skin = (_x, y) => (y < sp ? [B.hips, B.spine, smooth(hp - 0.01, sp, y)] : [B.spine, B.chest, smooth(sp, ch, y)]);
  }
  t(y: number): number { return (y - this.y0) / (this.y1 - this.y0); }
  private radii(t: number): [number, number] {
    const k = this.knots;
    const c = Math.max(0, Math.min(1, t));
    let i = 0;
    while (i < k.length - 2 && (k[i + 1]?.t ?? 1) < c) i++;
    const a = k[i]!, b = k[i + 1]!;
    const f = smooth(0, 1, (c - a.t) / (b.t - a.t)) * 0.6 + ((c - a.t) / (b.t - a.t)) * 0.4;
    return [lerp(a.x, b.x, f), lerp(a.z, b.z, f)];
  }
  /** a = 0 front, +PI/2 the character's left. `off` pushes outwards in world units. */
  at(a: number, t: number, off = 0): [number, number, number] {
    const [rx, rz] = this.radii(t);
    const s = Math.sin(a), c = Math.cos(a);
    const e = 2 / 2.35; // slightly boxy section
    const x = Math.sign(s) * Math.pow(Math.abs(s), e) * (rx + off), z = Math.sign(c) * Math.pow(Math.abs(c), e) * (rz + off);
    const belly = this.rest.build.belly * Math.exp(-Math.pow((t - 0.38) / 0.24, 2)) * Math.max(0, c);
    return [x, lerp(this.y0, this.y1, t) + (t > 0.94 ? off * 0.7 : 0), z + belly + 0.01 * Math.max(0, c) * smooth(0.5, 0.8, t)];
  }
  /** Garment panel between two angles and heights. */
  panel(b: Builder, a0: number, a1: number, t0: number, t1: number, off: number | ((u: number, v: number) => number), s: Surf, o: { nu?: number; nv?: number; hem?: (u: number) => number; edge?: Surf; uvAbs?: readonly [number, number, number, number]; tone?: (u: number, v: number) => number } = {}): void {
    const f = typeof off === 'number' ? () => off : off;
    b.skinFn = this.skin;
    const closed = Math.abs(a1 - a0) > 6.28;
    const pt = (u: number, v: number, extra = 0): [number, number, number] => this.at(a0 + (a1 - a0) * u, t0 + (o.hem ? o.hem(u) * (1 - v) : 0) + (t1 - t0) * v, f(u, v) + extra);
    b.sheet(o.nu ?? 28, o.nv ?? 12, (u, v) => pt(u, v), s, { closed, uvAbs: o.uvAbs, uv: [1.1, 0.45], tone: o.tone });
    if (o.edge) { // rolled hem along the bottom and the two free sides gives cloth its thickness
      const e = o.edge;
      const line = (g: (t: number) => [number, number, number], steps: number): void => { const p: V3[] = []; for (let i = 0; i <= steps; i++) p.push(g(i / steps)); b.tube(p, () => 0.0075, 6, e, { steps: steps * 2 }); };
      line((t) => pt(t, 0), 14);
      if (!closed) { line((t) => pt(0, t), 8); line((t) => pt(1, t), 8); }
    }
    b.skinFn = null;
  }
}

export interface LimbLook { sleeve: Surf; cuff: Surf; skin: Surf; glove?: Surf; roll?: boolean; puff?: number }

/** Arms hang straight down in the rest pose; the skeleton does the posing. */
export function buildArms(b: Builder, rest: Rest, look: LimbLook): void {
  const bd = rest.build, r = bd.armR;
  for (const s of [1, -1] as const) {
    const [up, low, hand, fing] = s > 0 ? [B.armL, B.foreL, B.handL, B.fingL] : [B.armR, B.foreR, B.handR, B.fingR];
    const x0 = s * bd.shoulderX, sy = rest.joint.armL.y, el = rest.joint.foreL.y, wr = rest.joint.handL.y;
    const len = sy - wr;
    b.skinFn = (_x, y) => (y > sy - 0.01 ? [up, B.chest, smooth(sy - 0.01, sy + 0.075, y) * 0.75] : [up, low, 1 - smooth(el - 0.035, el + 0.035, y)]);
    const puff = look.puff ?? 0;
    b.sheet(14, 14, (u, v) => {
      const a = u * 6.2832, y = sy + 0.058 - v * (len + 0.052);
      const t = v;
      let rad = r * (1.18 - 0.28 * t + puff * Math.exp(-Math.pow((t - 0.22) / 0.16, 2)) + 0.07 * Math.exp(-Math.pow((t - 0.62) / 0.08, 2)));
      if (v < 0.16) rad *= Math.sqrt(Math.max(0, 1 - Math.pow(1 - v / 0.16, 2)));
      const fold = 1 + 0.035 * Math.sin(t * 44 + a) * (t > 0.35 && t < 0.62 ? 1 : 0.25);
      return [x0 + Math.sin(a) * rad * fold - s * 0.006 * (1 - t), y, Math.cos(a) * rad * fold * 1.04];
    }, look.sleeve, { closed: true, uvAbs: [0, 0, 1, 0.9] });
    b.skinFn = null;
    b.boneId = low;
    // cuff
    b.push().move(x0, wr + 0.028, 0).lathe([[r * 0.8, -0.022], [r * 1.12, -0.022], [r * 1.16, 0], [r * 1.1, 0.02], [r * 0.85, 0.022]], 14, look.cuff);
    b.pop();
    // hand: broad palm turned to the thigh, stubby fingers and an opposable thumb in front
    const g = look.glove ?? look.skin, k = r / 0.052;
    b.boneId = hand;
    b.push().move(x0, wr, 0).rotY(s * -PALM_TURN).scale(k, k, k);
    b.ball(0, -0.036, 0.0, 0.041, 0.046, 0.028, g, 12);
    b.tube([[s * 0.03, -0.018, 0.012], [s * 0.052, -0.04, 0.026], [s * 0.05, -0.066, 0.034]], (t) => 0.0165 * Math.pow(Math.max(0, 1 - Math.pow(t, 5)), 0.5) + 0.001, 8, g, { steps: 8 });
    b.boneId = fing;
    for (let i = 0; i < 4; i++) {
      const fx = (i - 1.5) * 0.0205, l = 0.05 - Math.abs(i - 1.2) * 0.006;
      b.tube([[fx, -0.058, 0], [fx * 1.06, -0.062 - l * 0.55, 0.006], [fx * 1.02, -0.062 - l, 0.015]], (t) => 0.0132 * Math.pow(Math.max(0, 1 - Math.pow(t, 6)), 0.5) + 0.0008, 7, g, { steps: 8 });
    }
    b.pop();
  }
}

export function buildLegs(b: Builder, rest: Rest, pants: Surf, o: { chaps?: Surf; fringe?: Surf } = {}): void {
  const bd = rest.build;
  // seat
  const torso = new Torso(rest);
  b.skinFn = torso.skin;
  b.sheet(24, 7, (u, v) => {
    const a = u * 6.2832, p = torso.at(a, 0.21 * v, 0.008);
    if (v < 0.4) { const k = Math.sqrt(Math.max(0, 1 - Math.pow(1 - v / 0.4, 2))) * 0.75 + 0.25; return [p[0] * k, p[1] - 0.012 * (1 - k), p[2] * k]; }
    return p;
  }, pants, { closed: true, uvAbs: [0, 0, 1, 0.2] });
  b.skinFn = null;
  for (const s of [1, -1] as const) {
    const [th, sh] = s > 0 ? [B.thighL, B.shinL] : [B.thighR, B.shinR];
    const x0 = s * bd.legX, hy = bd.hipY, ky = rest.joint.shinL.y, ay = rest.ankleY;
    b.skinFn = (_x, y) => (y > hy - 0.015 ? [th, B.hips, smooth(hy - 0.015, hy + 0.05, y) * 0.8] : [th, sh, 1 - smooth(ky - 0.04, ky + 0.04, y)]);
    const leg = (k: number, y1: number, y0: number, su: Surf, a0 = 0, a1 = 6.2832): void => b.sheet(16, 12, (u, v) => {
      const a = a0 + (a1 - a0) * u, y = y1 + (y0 - y1) * v, t = (hy - y) / (hy - ay);
      const rad = bd.legR * (1.18 - 0.3 * Math.max(0, t) + 0.07 * Math.exp(-Math.pow((t - 0.52) / 0.1, 2))) * k * (1 + 0.03 * Math.sin(t * 30 + a * 2) * smooth(0.6, 0.9, t));
      return [x0 + Math.sin(a) * rad, y, Math.cos(a) * rad * 1.05];
    }, su, { closed: a1 - a0 > 6.28, uvAbs: [0, 0, 1, 0.6] });
    leg(1, hy + 0.035, ay + 0.03, pants);
    if (o.chaps) {
      leg(1.13, hy + 0.01, ay + 0.02, o.chaps, s > 0 ? -0.5 : -2.6, s > 0 ? 2.6 : 0.5);
      if (o.fringe) for (let i = 0; i < 13; i++) {
        const t = i / 12, y = hy - 0.02 - t * (hy - ay - 0.06), rad = bd.legR * (1.3 - 0.28 * t) * 1.12;
        b.tube([[x0 + s * rad, y, -0.012], [x0 + s * (rad + 0.018), y - 0.022, -0.016], [x0 + s * (rad + 0.02), y - 0.062, -0.02]], (q) => 0.0085 * (1 - q * 0.6), 5, o.fringe, { steps: 4 });
      }
    }
    b.skinFn = null;
  }
}

export function buildSkirt(b: Builder, rest: Rest, cloth: Surf, trim: Surf): void {
  const bd = rest.build, y1 = bd.hipY + 0.1, y0 = rest.ankleY + 0.03;
  const torso = new Torso(rest);
  b.skinFn = (x, y) => {
    const d = smooth(bd.hipY + 0.02, y0, y) * 0.72, f = Math.max(-1, Math.min(1, x / 0.11));
    return y > bd.hipY + 0.04 ? [B.hips, B.spine, smooth(bd.hipY, bd.hipY + 0.14, y) * 0.5] : [B.hips, B.thighL, d * (0.5 + 0.5 * f), B.thighR, d * (0.5 - 0.5 * f)];
  };
  const ring = (u: number, v: number, k: number): [number, number, number] => {
    const a = u * 6.2832, t0 = torso.t(y1), p = torso.at(a, Math.max(0.1, t0 - v * 0.2), 0.012);
    const y = y1 + (y0 - y1) * v, fl = smooth(0, 1, v) * 0.09 + Math.sqrt(v) * 0.035;
    const pleat = 1 + 0.055 * Math.sin(a * 12) * v;
    return [(p[0] + Math.sin(a) * fl) * pleat * k, y, (p[2] + Math.cos(a) * fl) * pleat * k];
  };
  b.sheet(48, 12, (u, v) => ring(u, v, 1), cloth, { closed: true, uv: [2, 0.5], tone: (u, v) => 1 - 0.16 * v * (0.5 - 0.5 * Math.sin(u * 6.2832 * 12)) });
  b.sheet(48, 3, (u, v) => ring(u, 0.88 + v * 0.115, 1.03), trim, { closed: true, uv: [2, 0.1] });
  b.sheet(48, 1, (u, v) => ring(u, 0.995, 1.03 - v * 0.2), surf(shade(cloth.c, 0.5), TEX.cloth), { closed: true });
  b.skinFn = null;
}

export function buildBoots(b: Builder, rest: Rest, leather: Surf, accent: number | null, spurs: boolean): void {
  const bd = rest.build, L = bd.footLen, W = 0.05 * (bd.legR / 0.062);
  const sole = surf(shade(leather.c, 0.45), TEX.leather, { spec: 0.2 });
  const trim = accent === null ? surf(shade(leather.c, 1.25), leather.t ?? TEX.leather, { spec: 0.4, gloss: 0.5 }) : surf(accent, TEX.leather, { spec: 0.4 });
  for (const s of [1, -1] as const) {
    const [sh, ft] = s > 0 ? [B.shinL, B.footL] : [B.shinR, B.footR];
    const x0 = s * bd.legX, ay = rest.ankleY, top = ay + (rest.joint.shinL.y - ay) * 0.82;
    b.skinFn = (_x, y) => [ft, sh, smooth(ay - 0.015, ay + 0.035, y)];
    const r = bd.legR * 1.12;
    // shaft with a dipped western collar
    b.sheet(18, 8, (u, v) => {
      const a = u * 6.2832, dip = 0.022 * Math.abs(Math.sin(a)) - 0.004;
      const y = ay - 0.03 + (top + dip * v - ay + 0.03) * v;
      const q = r * (0.9 + 0.22 * v * v);
      return [x0 + Math.sin(a) * q, y, Math.cos(a) * q * 1.04 - 0.004];
    }, leather, { closed: true, uv: [0.5, 0.2] });
    const col: V3[] = [];
    for (let i = 0; i <= 18; i++) { const a = (i / 18) * 6.2832; const q = r * 1.13; col.push([x0 + Math.sin(a) * q, top + 0.022 * Math.abs(Math.sin(a)) - 0.004, Math.cos(a) * q * 1.04 - 0.004]); }
    b.tube(col, () => 0.0085, 6, trim, { steps: 26 });
    b.skinFn = null;
    b.boneId = ft;
    // vamp: long almond toe, flat underside
    b.ball(x0, 0.046, L * 0.2, W * 1.12, 0.05, L * 0.56, leather, 18, (p) => {
      if (p[1] < 0) p[1] *= 0.62;
      const f = p[2];
      if (f > 0) { p[0] *= 1 - 0.28 * f * f; p[1] *= 1 - 0.3 * f; if (p[1] > 0) p[1] += 0.1 * f * f; } else p[1] *= 1 + 0.5 * -f;
    });
    b.ball(x0, 0.054, L * 0.68, W * 0.72, 0.026, L * 0.14, trim, 10);
    // sole and stacked heel
    const out: [number, number][] = [];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.2832, c = Math.cos(a), q = Math.sin(a); out.push([q * W * (c > 0 ? 1.1 - 0.2 * c * c : 0.95), c * L * 0.565]); }
    b.push().move(x0, 0.016, L * 0.2).rotX(90).slab(out, 0.017, sole, { bevel: 0.004 });
    b.pop();
    b.box(x0, 0.011, -L * 0.2, W * 1.65, 0.034, L * 0.3, sole, { bevel: 0.006 });
    if (spurs) {
      const m = surf(0xd8c08a, TEX.metal, { metal: 0.85, gloss: 0.75, spec: 0.9 });
      b.box(x0, 0.052, -L * 0.32, W * 2.3, 0.013, L * 0.12, m, { bevel: 0.004 });
      b.rod([x0, 0.055, -L * 0.36], [x0, 0.06, -L * 0.58], 0.007, 0.006, 6, m);
      b.push().move(x0, 0.06, -L * 0.62).rotY(90);
      const star: [number, number][] = [];
      for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832, q = i % 2 ? 0.013 : 0.029; star.push([Math.cos(a) * q, Math.sin(a) * q]); }
      b.slab(star, 0.01, m, { bevel: 0.002 });
      b.pop();
    }
  }
}

export const cloth = (c: number, t: TexLayer = TEX.cloth, s = 1): Surf => surf(c, t, { spec: 0.08, gloss: 0.2, s });
export const leatherOf = (c: number, t: TexLayer = TEX.leather): Surf => surf(c, t, { spec: 0.5, gloss: 0.52 });
export const metalOf = (c: number): Surf => surf(c, TEX.metal, { spec: 0.9, gloss: 0.72, metal: 0.8 });
export { mix, shade };
