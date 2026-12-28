import type { Appearance } from '@deadwood/shared';
import type { CosmeticDef } from '@deadwood/game-data';
import { surf, type Builder, type Surf, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { hexToNum, mix, shade } from '../materials/palette';
import { B, type Rest } from '../rig/skeleton';
import { Torso, buildArms, cloth, leatherOf, metalOf, smooth, type LimbLook } from './body';
import type { HeadShape } from './head';

export type Wear = Record<'hat' | 'shirt' | 'coat' | 'pants' | 'boots' | 'bandana' | 'glasses' | 'accessory', CosmeticDef | undefined>;
const col = (d: CosmeticDef | undefined, i: number, fallback: number): number => { const h = d?.colors[i]; return h ? hexToNum(h) : fallback; };

export function shirtSurf(d: CosmeticDef | undefined): Surf {
  const c = col(d, 0, 0xe8d8b8);
  switch (d?.shape) {
    case 'plaid': return cloth(c, TEX.plaid);
    case 'striped': return cloth(c, TEX.stripes);
    default: return cloth(c);
  }
}

export function buildShirtAndArms(b: Builder, wear: Wear, app: Appearance, rest: Rest, skin: number, torso: Torso): void {
  const d = wear.shirt, main = shirtSurf(d), c0 = col(d, 0, 0xe8d8b8), c1 = col(d, 1, shade(c0, 0.8));
  const skinS = surf(skin, TEX.skin, { spec: 0.22, gloss: 0.42 });
  const corset = d?.shape === 'corset';
  torso.panel(b, 0, 6.2832, 0.15, 1, 0.004, corset ? cloth(c1) : main, { nu: 32, nv: 16, uvAbs: [0, 0, 1, 0.8] });
  if (corset) {
    // White blouse under a boned bodice with lacing.
    torso.panel(b, 0, 6.2832, 0.1, 0.72, (u, v) => 0.012 + 0.004 * Math.pow(Math.abs(Math.sin(u * 6.2832 * 6)), 6) + 0.004 * v, cloth(c0, TEX.cloth), { nu: 48, nv: 10, hem: (u) => -0.08 * Math.pow(Math.max(0, Math.cos(u * 6.2832)), 4), edge: cloth(shade(c0, 1.3)), tone: (u) => 0.86 + 0.2 * Math.pow(Math.abs(Math.sin(u * 6.2832 * 6)), 6) });
    b.skinFn = torso.skin;
    for (let i = 0; i < 5; i++) for (const s of [1, -1]) { const p = torso.at(s * 0.2, 0.2 + i * 0.1, 0.022), q = torso.at(-s * 0.2, 0.26 + i * 0.1, 0.022); b.tube([p, torso.at(0, 0.23 + i * 0.1, 0.026), q], () => 0.0045, 5, cloth(0xf3ead8), { steps: 4 }); }
    b.skinFn = null;
  } else {
    // Button placket, collar and buttons.
    torso.panel(b, -0.13, 0.13, 0.17, 0.96, 0.0085, cloth(shade(c0, d?.shape === 'plain' ? 0.94 : 1.0), main.t), { nu: 4, nv: 12 });
    b.skinFn = torso.skin;
    for (let i = 0; i < 5; i++) { const p = torso.at(0, 0.2 + i * 0.16, 0.012); b.ball(p[0], p[1], p[2], 0.0085, 0.0085, 0.005, surf(d?.shape === 'frilled' ? c1 : mix(c0, 0x3a2a20, 0.55), TEX.flat, { spec: 0.7, gloss: 0.7 }), 6); }
    b.skinFn = null;
  }
  if (d?.shape === 'frilled') {
    b.skinFn = torso.skin;
    for (const s of [1, -1]) for (let k = 0; k < 2; k++) b.sheet(4, 26, (u, v) => { const t = 0.32 + v * 0.62, w = u * (0.055 - k * 0.018), p = torso.at(s * (0.06 + k * 0.05), t, 0.012 + k * 0.004); return [p[0] + s * w, p[1], p[2] + 0.004 + 0.013 * Math.sin(v * 46 + k) * u + 0.01 * u]; }, cloth(k ? c0 : shade(c0, 0.93)));
    b.skinFn = null;
  }
  // collar
  b.boneId = B.chest;
  const ny = rest.build.neckY;
  for (const s of [1, -1]) b.sheet(12, 4, (u, v) => { const a = s * (0.1 + u * 3.05), k = 0.08 + v * 0.022; return [Math.sin(a) * k, ny + 0.028 - v * (0.034 + 0.03 * smooth(0.35, 0, u)), Math.cos(a) * k * (1 + 0.12 * smooth(0.4, 0, u) * v)]; }, cloth(shade(corset ? c1 : c0, 1.05), corset ? TEX.cloth : main.t));

  const coat = wear.coat?.shape ?? 'none', cc = col(wear.coat, 0, c0), cc1 = col(wear.coat, 1, cc);
  const sleeved = coat === 'duster' || coat === 'suit' || coat === 'fringe';
  const coatS: Surf = coat === 'suit' ? cloth(cc) : surf(cc, TEX.leather, { spec: 0.22, gloss: 0.32, s: 0.6 });
  const look: LimbLook = {
    sleeve: sleeved ? coatS : corset ? cloth(c1) : main,
    cuff: sleeved ? (coat === 'suit' ? cloth(cc1) : { ...coatS, c: shade(cc, 0.8) }) : d?.shape === 'frilled' ? cloth(c0) : cloth(corset ? c0 : shade(c0, 0.9), corset ? TEX.cloth : main.t),
    skin: skinS, puff: corset ? 0.55 : d?.shape === 'frilled' ? 0.3 : 0.06,
  };
  buildArms(b, rest, look);
  if (coat === 'fringe') {
    const fr = leatherOf(cc1);
    for (const s of [1, -1] as const) {
      const [up, low] = s > 0 ? [B.armL, B.foreL] : [B.armR, B.foreR];
      const x0 = s * rest.build.shoulderX, r = rest.build.armR, ys = rest.joint.armL.y, el = rest.joint.foreL.y, wr = rest.joint.handL.y;
      for (let i = 0; i < 9; i++) { const y = ys - 0.03 - (i / 8) * (ys - wr - 0.07); b.boneId = y > el ? up : low; b.tube([[x0, y, -r * 0.92], [x0 + s * 0.006, y - 0.018, -r - 0.03], [x0 + s * 0.008, y - 0.06, -r - 0.034]], (t) => 0.009 * (1 - 0.5 * t), 5, fr, { steps: 4 }); }
    }
  }
  void app;
}

export function buildCoat(b: Builder, wear: Wear, rest: Rest, torso: Torso): void {
  const d = wear.coat, shape = d?.shape ?? 'none';
  if (shape === 'none') return;
  const c0 = col(d, 0, 0x563a2c), c1 = col(d, 1, 0xb88b4a), bd = rest.build;
  const skirted = wear.pants?.shape === 'skirt';
  const buttons = (n: number, a: number, t0: number, t1: number, off: number, s: Surf): void => { b.skinFn = torso.skin; for (let i = 0; i < n; i++) { const p = torso.at(a, t0 + ((t1 - t0) * i) / Math.max(1, n - 1), off); b.ball(p[0], p[1], p[2], 0.0105, 0.0105, 0.006, s, 7); } b.skinFn = null; };
  /** Long panels hanging from the waist, one per side/back bone so they swing. */
  const tails = (y0: number, flare: number, s: Surf, gap: number, off: number): void => {
    const y1 = bd.hipY + 0.05, t1 = torso.t(y1);
    const parts = [[B.tailL, gap, 2.25], [B.tailB, 2.2, 4.08], [B.tailR, 4.03, 6.2832 - gap]] as const;
    for (const [bone, a0, a1] of parts) {
      b.skinFn = (_x, y) => [B.hips, bone, smooth(y1 + 0.02, y1 - 0.12, y)];
      const at = (u: number, v: number, e = 0): [number, number, number] => { const a = a0 + (a1 - a0) * u, p = torso.at(a, Math.max(0.12, t1 - v * 0.15), off + e); const f = flare * v; return [p[0] + Math.sin(a) * f, y1 + (y0 - y1) * v, p[2] + Math.cos(a) * f * 0.85]; };
      b.sheet(12, 9, (u, v) => at(u, v), s, { uv: [0.6, 0.4], tone: (_u, v) => 1 - 0.1 * v });
      b.sheet(12, 9, (u, v) => at(u, v, -0.006), { ...s, c: shade(s.c, 0.62) }, { uv: [0.6, 0.4] });
      const hem: V3[] = []; for (let i = 0; i <= 10; i++) hem.push(at(i / 10, 1)); b.tube(hem, () => 0.0085, 6, { ...s, c: shade(s.c, 0.82) }, { steps: 14 });
      for (const u of [0, 1]) { const e: V3[] = []; for (let i = 0; i <= 6; i++) e.push(at(u, i / 6)); b.tube(e, () => 0.007, 5, { ...s, c: shade(s.c, 0.85) }, { steps: 10 }); }
    }
    b.skinFn = null;
  };
  /** Turned-over lapels. */
  const lapels = (s: Surf, a: number, t0: number, off: number, w = 0.05): void => {
    b.skinFn = torso.skin;
    for (const k of [1, -1]) b.sheet(3, 10, (u, v) => { const t = t0 + (0.985 - t0) * v, q = a * (1 - v * 0.42), p = torso.at(k * (q + u * w * 5.2 * Math.sin(0.25 + v * 2.5)), t, off + 0.012 - u * 0.004); return p; }, s, { uv: [0.3, 0.4] });
    b.skinFn = null;
  };
  switch (shape) {
    case 'vest': {
      const s = cloth(c0, TEX.cloth);
      torso.panel(b, 0.3, 5.983, 0.13, 0.965, 0.014, s, { nu: 34, nv: 14, edge: cloth(shade(c0, 0.72)), hem: (u) => -0.05 * (smooth(0.12, 0, u) + smooth(0.88, 1, u)) });
      lapels(cloth(shade(c0, 1.18)), 0.32, 0.55, 0.014, 0.034);
      buttons(4, 0.36, 0.2, 0.52, 0.02, metalOf(c1));
      b.skinFn = torso.skin;
      for (const k of [1, -1]) { const p = torso.at(k * 0.8, 0.36, 0.019); b.push().move(p[0], p[1], p[2]).rotY(k * 40); b.box(0, 0, 0, 0.055, 0.011, 0.008, cloth(shade(c0, 0.62))); b.pop(); }
      b.skinFn = null;
      break;
    }
    case 'duster': {
      const s = surf(c0, TEX.leather, { spec: 0.22, gloss: 0.32, s: 0.6 });
      torso.panel(b, 0.42, 5.863, 0.1, 0.985, 0.022, s, { nu: 34, nv: 14, edge: { ...s, c: shade(c0, 0.8) } });
      tails(rest.ankleY + (bd.hipY - rest.ankleY) * (skirted ? 0.45 : 0.2), 0.075, s, 0.42, 0.026);
      lapels({ ...s, c: c1 }, 0.46, 0.42, 0.024, 0.055);
      // shoulder cape
      b.skinFn = torso.skin;
      b.sheet(30, 5, (u, v) => { const a = 0.55 + u * 5.18, p = torso.at(a, 0.985 - v * 0.26, 0.03 + v * 0.018); return p; }, { ...s, c: shade(c0, 1.08) }, { flip: true, uv: [1.2, 0.2] });
      b.skinFn = null;
      buttons(3, 0.5, 0.2, 0.42, 0.028, metalOf(0xb88b4a));
      break;
    }
    case 'suit': {
      const s = cloth(c0);
      torso.panel(b, 0.34, 5.943, 0.1, 0.985, 0.019, s, { nu: 34, nv: 14, edge: cloth(shade(c0, 0.75)) });
      tails(bd.hipY - (bd.hipY - rest.ankleY) * 0.34, 0.03, s, 0.62, 0.021);
      lapels(cloth(shade(c0, 1.3)), 0.36, 0.44, 0.021, 0.05);
      buttons(3, 0.42, 0.2, 0.42, 0.026, surf(c1, TEX.flat, { spec: 0.7, gloss: 0.7 }));
      b.skinFn = torso.skin;
      const p = torso.at(0.7, 0.74, 0.03);
      b.push().move(p[0], p[1], p[2]).rotY(34).rotZ(8); b.box(0, 0, 0, 0.038, 0.034, 0.008, cloth(c1)); b.pop();
      b.skinFn = null;
      break;
    }
    case 'fringe': {
      const s = leatherOf(c0);
      torso.panel(b, 0.36, 5.923, 0.08, 0.985, 0.02, s, { nu: 34, nv: 14, edge: leatherOf(shade(c0, 0.75)) });
      lapels(leatherOf(shade(c0, 1.12)), 0.38, 0.5, 0.022, 0.045);
      b.skinFn = torso.skin;
      const fr = leatherOf(c1);
      for (let i = 0; i <= 26; i++) {
        const a = 0.42 + (i / 26) * 5.443;
        const p = torso.at(a, 0.66, 0.024), q = torso.at(a, 0.62, 0.036), r = torso.at(a, 0.52, 0.034);
        b.tube([p, q, r], (t) => 0.0095 * (1 - 0.45 * t), 5, fr, { steps: 4 });
        const h0 = torso.at(a, 0.1, 0.02), h1 = torso.at(a, 0.04, 0.034), h2 = torso.at(a, -0.06, 0.03);
        h2[1] -= 0.05;
        b.tube([h0, h1, h2], (t) => 0.0095 * (1 - 0.45 * t), 5, fr, { steps: 4 });
      }
      b.sheet(34, 1, (u, v) => torso.at(0.4 + u * 5.48, 0.655 + v * 0.04, 0.026), leatherOf(shade(c0, 1.2)));
      b.skinFn = null;
      break;
    }
    case 'poncho': {
      const wool = surf(c0, TEX.cloth, { spec: 0.05, s: 0.7 });
      const sh = rest.joint.armL.y, y0 = bd.hipY + 0.015, y1 = bd.neckY + 0.02;
      // Hangs from the shoulders; arms lift its sides.
      b.skinFn = (x, y) => { const side = smooth(bd.shoulderX * 0.5, bd.shoulderX * 1.25, Math.abs(x)) * 0.62; const low = smooth(sh, y0, y); return [B.chest, x > 0 ? B.armL : B.armR, side, B.hips, (1 - side) * low * 0.55]; };
      const at = (u: number, v: number): [number, number, number] => {
        const a = u * 6.2832, s = Math.sin(a), c = Math.cos(a), k = Math.pow(v, 0.72);
        const rx = 0.085 + (bd.shoulderX + 0.105 - 0.085) * k, rz = 0.085 + (bd.chest[1] + 0.085 + bd.belly * 1.6 - 0.085) * k;
        const point = 0.09 * Math.pow(Math.abs(c), 5) + 0.0 * s;
        const y = y1 - (1 - Math.cos(Math.min(1, v * 1.25) * 1.57)) * 0.08 - v * (y1 - y0 - 0.08) * (0.62 + 0.38 * Math.pow(Math.abs(c), 1.2)) - point * v;
        const w = 1 + 0.03 * Math.sin(a * 9) * v;
        return [s * rx * w, y, c * rz * w];
      };
      const band = (v: number): number => (v > 0.9 ? shade(c0, 0.55) : v > 0.78 && v < 0.86 ? c1 : v > 0.56 && v < 0.72 ? (Math.floor(v * 100) % 6 < 3 ? c1 : shade(c0, 0.55)) : v > 0.46 && v < 0.5 ? c1 : c0);
      b.sheet(44, 34, at, wool, { closed: true, uv: [2, 0.6], flip: true, color: (_u, v) => band(v) });
      b.sheet(44, 6, (u, v) => { const p = at(u, v); return [p[0] * 0.965, p[1] - 0.006, p[2] * 0.965]; }, { ...wool, c: shade(c0, 0.5) }, { closed: true });
      for (let i = 0; i < 46; i++) { const p = at(i / 46, 1); b.tube([p, [p[0] * 1.03, p[1] - 0.016, p[2] * 1.03], [p[0] * 1.03, p[1] - 0.042, p[2] * 1.03]], (t) => 0.0068 * (1 - t * 0.5), 5, cloth(i % 2 ? c1 : mix(c1, 0xf3ead8, 0.5)), { steps: 3 }); }
      const nk: V3[] = []; for (let i = 0; i <= 14; i++) nk.push(at(i / 14, 0.02)); b.tube(nk, () => 0.013, 7, cloth(c1), { steps: 22 });
      b.skinFn = null;
      break;
    }
    case 'apron': {
      const s = cloth(c0), st = leatherOf(c1);
      torso.panel(b, -0.72, 0.72, 0.42, 0.84, 0.016, s, { nu: 12, nv: 8, edge: cloth(shade(c0, 0.8)) });
      torso.panel(b, -1.5, 1.5, 0.12, 0.44, 0.016, s, { nu: 18, nv: 6 });
      const y1 = bd.hipY + 0.02, y0 = rest.ankleY + (bd.hipY - rest.ankleY) * 0.32;
      b.skinFn = (x, y) => { const w = smooth(y1, y0, y) * 0.6, f = Math.max(-1, Math.min(1, x / 0.1)); return [B.hips, B.thighL, w * (0.5 + 0.5 * f), B.thighR, w * (0.5 - 0.5 * f)]; };
      const at = (u: number, v: number): [number, number, number] => { const a = -1.5 + 3 * u, p = torso.at(a, 0.14, 0.018); return [p[0] * (1 + 0.08 * v), y1 + (y0 - y1) * v, p[2] + 0.035 * v * Math.cos(a) + 0.008 * Math.sin(a * 7) * v]; };
      b.sheet(18, 8, at, s, { uv: [0.8, 0.4] });
      const hem: V3[] = []; for (let i = 0; i <= 12; i++) hem.push(at(i / 12, 1)); b.tube(hem, () => 0.008, 6, cloth(shade(c0, 0.8)), { steps: 16 });
      const pk = (u: number, v: number): [number, number, number] => { const p = at(0.32 + u * 0.36, 0.2 + v * 0.34); return [p[0], p[1], p[2] + 0.008]; };
      b.sheet(6, 3, pk, cloth(shade(c0, 0.9)));
      b.skinFn = null;
      strap(b, torso, 0.42, 0.03, st, 0.018, 0.011);
      b.skinFn = torso.skin;
      for (const k of [1, -1]) b.tube([torso.at(k * 0.68, 0.83, 0.016), torso.at(k * 0.75, 0.97, 0.02), [k * 0.075, bd.neckY + 0.02, -0.02]], () => 0.0105, 6, st, { flat: 0.6 });
      b.skinFn = null;
      break;
    }
  }
}

/** Belt around the torso at height t. */
function strap(b: Builder, torso: Torso, t: number, h: number, s: Surf, off: number, thick = 0.012): void {
  b.skinFn = torso.skin;
  b.sheet(36, 5, (u, v) => torso.at(u * 6.2832, t + (v - 0.5) * h * 1.6, off + thick * Math.sin(v * 3.1416)), s, { closed: true, uv: [1.4, 0.05] });
  b.skinFn = null;
}

export function buildBandana(b: Builder, wear: Wear, rest: Rest, torso: Torso): void {
  const d = wear.bandana, shape = d?.shape ?? 'none';
  if (shape === 'none') return;
  const c0 = col(d, 0, 0xa8322b), c1 = col(d, 1, c0), ny = rest.build.neckY, bulk = wear.coat?.shape === 'poncho' ? 0.03 : wear.coat?.shape === 'none' ? 0 : 0.012;
  const s = cloth(c0);
  b.boneId = B.chest;
  const roll = (r: number, k: number, su: Surf): void => b.sheet(26, 9, (u, v) => { const a = u * 6.2832, t = v * 6.2832, w = 1 + 0.1 * Math.sin(a * 6 + t); return [Math.sin(a) * (0.086 + bulk * 0.6 + Math.cos(t) * r * w), ny + 0.016 + Math.sin(t) * r * 1.1 * k, Math.cos(a) * (0.09 + bulk * 0.6 + Math.cos(t) * r * w) + 0.006]; }, su, { closed: true, uv: [0.8, 0.1] });
  if (shape === 'neck') {
    roll(0.024, 1.15, s);
    const dots = mix(c0, 0xf6ead2, 0.8);
    // Triangle over the chest with a soft drape.
    b.skinFn = torso.skin;
    b.sheet(40, 26, (u, v) => { const a = (u - 0.5) * 2 * (1.5 * (1 - v) + 0.02), p = torso.at(a, 1.0 - v * 0.36, 0.026 + bulk + 0.014 * Math.sin(v * 3.1)); return [p[0], p[1], p[2] + 0.01 * Math.cos(a * 5) * (1 - v)]; }, s, { flip: true, color: (u, v) => { const x = (u - 0.5) * 11 * (1.08 - v) + 0.5, y = v * 5 + 0.1; const q = Math.hypot(((x % 1) + 1) % 1 - 0.5, ((y % 1) + 1) % 1 - 0.5); return q < 0.24 && u > 0.03 && u < 0.97 ? dots : v > 0.93 ? shade(c0, 0.75) : c0; } });
    b.skinFn = null;
    b.boneId = B.knot;
    const kz = -rest.build.chest[1] * 0.75 - 0.012 - bulk;
    b.ball(0, ny + 0.004, kz, 0.026, 0.022, 0.02, s, 8);
    for (const k of [1, -1]) b.sheet(4, 7, (u, v) => [k * (0.006 + v * 0.035) + (u - 0.5) * (0.018 + 0.04 * v), ny - v * 0.1, kz - 0.012 - 0.03 * Math.sin(v * 2.2) - 0.006 * u], cloth(shade(c0, 0.9)));
  } else if (shape === 'tie') {
    const g = cloth(c0, TEX.cloth);
    b.skinFn = torso.skin;
    const p = torso.at(0, 0.965, 0.03 + bulk);
    b.ball(0, p[1], p[2], 0.021, 0.02, 0.014, g, 8);
    for (const k of [1, -1]) b.sheet(6, 6, (u, v) => [k * (0.01 + v * 0.075), p[1] + (u - 0.5) * (0.014 + 0.066 * Math.sin(0.3 + v * 2)), p[2] - v * 0.012 + 0.008 * Math.sin(u * 6)], g);
    for (const k of [1, -1]) b.sheet(4, 8, (u, v) => { const q = torso.at(k * (0.04 + v * 0.1), 0.95 - v * 0.34, 0.03 + bulk); return [q[0] + (u - 0.5) * (0.018 + v * 0.02), q[1], q[2]]; }, cloth(shade(c0, 1.2)));
    b.ball(0, p[1], p[2] + 0.015, 0.008, 0.008, 0.006, metalOf(c1), 7);
    b.skinFn = null;
    roll(0.012, 1, g);
  } else {
    roll(0.034, 1.2, s);
    b.skinFn = torso.skin;
    const end = (k: number, len: number, a: number): void => {
      b.sheet(6, 14, (u, v) => { const q = torso.at(a + 0.05 * v, 0.99 - v * len, 0.034 + bulk + 0.006 * Math.sin(v * 9)); return [q[0] + (u - 0.5) * 0.07, q[1], q[2] + 0.008 * Math.cos((u - 0.5) * 3)]; }, s, { flip: true, color: (_u, v) => (v > 0.82 || (v > 0.66 && v < 0.74) ? c1 : c0) });
      for (let i = 0; i < 5; i++) { const q = torso.at(a + 0.05, 0.99 - len, 0.036 + bulk); b.tube([[q[0] + (i - 2) * 0.015, q[1], q[2]], [q[0] + (i - 2) * 0.016, q[1] - 0.02, q[2] + 0.002], [q[0] + (i - 2) * 0.016, q[1] - 0.036, q[2]]], () => 0.005, 4, cloth(c1), { steps: 3 }); }
      void k;
    };
    end(1, 0.52, 0.42);
    end(-1, 0.36, -0.2);
    b.skinFn = null;
  }
}

export function buildGlasses(b: Builder, wear: Wear, app: Appearance, rest: Rest, h: HeadShape): void {
  const d = wear.glasses, shape = d?.shape ?? 'none';
  if (shape === 'none') return;
  const c0 = col(d, 0, 0xb88b4a), dark = (d?.colors.length ?? 0) > 1, m = metalOf(dark ? 0x3a3534 : c0);
  b.boneId = B.head;
  const L = rest.joint.lidL, r = 0.056 * h.spec.eye, z = L.z + r * 1.32;
  const ring = (x: number, y: number, R: number, t: number, s: Surf): void => { const p: V3[] = []; for (let i = 0; i <= 18; i++) { const a = (i / 18) * 6.2832; p.push([x + Math.sin(a) * R, y + Math.cos(a) * R, z - Math.abs(Math.sin(a)) * 0.006]); } b.tube(p, () => t, 6, s, { steps: 26 }); };
  if (shape === 'round') {
    for (const s of [1, -1]) {
      ring(s * L.x, L.y - 0.004, 0.06, 0.0075, m);
      if (dark) b.ball(s * L.x, L.y - 0.004, z - 0.004, 0.058, 0.058, 0.012, surf(0x16171c, TEX.flat, { spec: 1, gloss: 0.9 }), 16);
      b.tube([[s * (L.x + 0.06), L.y + 0.004, z - 0.006], [s * R0(h) * 1.0, L.y + 0.012, z - 0.12], [s * R0(h) * 1.02, L.y + 0.0, 0]], () => 0.006, 5, m, { steps: 8 });
    }
    b.tube([[-L.x + 0.058, L.y, z], [0, L.y + 0.016, z + 0.008], [L.x - 0.058, L.y, z]], () => 0.0065, 5, m, { steps: 6 });
  } else if (shape === 'monocle') {
    ring(L.x, L.y - 0.004, 0.066, 0.0095, m);
    b.tube([[L.x + 0.05, L.y - 0.045, z], [L.x + 0.09, L.y - 0.14, z - 0.03], [L.x + 0.05, rest.build.neckY - 0.06, rest.build.chest[1] + 0.03]], () => 0.0045, 4, m, { steps: 10 });
  } else {
    const p = surf(c0, TEX.leather, { spec: 0.4, gloss: 0.5 });
    const k = h.spec.eye * 1.06;
    b.ball(L.x, L.y - 0.002, L.z + 0.012, 0.068 * k, 0.07 * k, 0.064 * k, p, 18, (q) => { if (q[1] > 0) q[0] *= 1 + q[1] * 0.12; });
    const st: V3[] = [];
    for (let i = 0; i <= 20; i++) { const a = (i / 20) * 6.2832, q = h.at(a, 0.2 + 0.2 * Math.sin(a - 0.4) * -1 + (Math.abs(a - 0.35) < 0.4 ? 0.02 : 0), app.hair === 'bald' ? 1.015 : 1.09); st.push(q); }
    b.tube(st, () => 0.0085, 5, p, { steps: 36 });
  }
}
const R0 = (h: HeadShape): number => h.at(1.5, 0, 1)[0];

export function buildAccessory(b: Builder, wear: Wear, rest: Rest, torso: Torso): void {
  const d = wear.accessory, shape = d?.shape ?? 'none', bd = rest.build;
  const skirt = wear.pants?.shape === 'skirt';
  const bulky = wear.coat?.shape === 'poncho' ? 0.05 : wear.coat?.shape === 'duster' ? 0.026 : wear.coat?.shape === 'none' ? 0.006 : 0.018;
  // Everyone gets a plain waistband so trousers never look painted on.
  if (shape !== 'belt' && !skirt) strap(b, torso, 0.17, 0.04, leatherOf(0x3a241a), 0.008, 0.008);
  if (shape === 'none') return;
  const c0 = col(d, 0, 0x563a2c), c1 = col(d, 1, 0xd4ad71), L = leatherOf(c0), M = metalOf(c1);
  /** Diagonal loop from one shoulder to the opposite hip. */
  const sash = (off: number, side: 1 | -1) => (t: number): [number, number, number] => {
    const a = t * 6.2832, k = 0.5 + 0.5 * Math.sin(a) * side; // 1 at the shoulder side
    return torso.at(a, 0.2 + 0.76 * k, off + 0.012 * k);
  };
  const band = (path: (t: number) => [number, number, number], w: number, s: Surf): void => { b.skinFn = torso.skin; b.sheet(44, 3, (u, v) => { const p = path(u); return [p[0], p[1] + (v - 0.5) * w, p[2]]; }, s, { closed: true, uv: [1.4, 0.05] }); for (const e of [0, 1]) { const q: V3[] = []; for (let i = 0; i <= 22; i++) { const p = path(i / 22); q.push([p[0], p[1] + (e - 0.5) * w, p[2]]); } b.tube(q, () => 0.006, 5, { ...s, c: shade(s.c, 0.75) }, { steps: 40 }); } b.skinFn = null; };
  switch (shape) {
    case 'belt': {
      strap(b, torso, 0.16, 0.05, L, 0.012 + bulky * 0.4, 0.012);
      b.skinFn = torso.skin;
      const p = torso.at(0, 0.16, 0.034 + bulky * 0.4);
      b.box(p[0], p[1], p[2], 0.066, 0.05, 0.014, M, { bevel: 0.006 });
      b.box(p[0], p[1], p[2] + 0.006, 0.036, 0.024, 0.012, L, { bevel: 0.004 });
      b.skinFn = null;
      // Empty pouch rather than a gun: looks must never hint at a role.
      b.boneId = B.hips;
      const q = torso.at(-1.25, 0.12, 0.034 + bulky * 0.4);
      b.push().move(q[0], q[1], q[2]).rotY(-70); b.box(0, 0, 0, 0.066, 0.066, 0.034, L, { bevel: 0.01 }); b.box(0, 0.018, 0.008, 0.07, 0.034, 0.036, leatherOf(shade(c0, 1.25)), { bevel: 0.01 }); b.ball(0, 0.0, 0.028, 0.008, 0.008, 0.006, M, 6); b.pop();
      break;
    }
    case 'bandolier': {
      const path = sash(0.024 + bulky, 1);
      band(path, 0.05, L);
      b.skinFn = torso.skin;
      for (let i = 0; i < 26; i++) { const p = path(i / 26), q = path((i + 0.5) / 26); if (p[2] < -0.02) continue; b.push().move(p[0], p[1], p[2] + 0.004); b.rod([0.006, -0.026, 0.004], [-0.006, 0.02, 0.008], 0.0085, 0.0085, 7, M); b.ball(-0.008, 0.026, 0.009, 0.0075, 0.013, 0.0075, metalOf(0xb06a40), 6); b.pop(); void q; }
      b.skinFn = null;
      break;
    }
    case 'satchel': {
      band(sash(0.022 + bulky, -1), 0.03, L);
      b.boneId = B.bag;
      const x = Math.max(bd.hip[0], bd.waist[0] * 0.95) + 0.045 + bulky, y = bd.hipY + 0.02;
      b.push().move(x, y, 0.01).rotZ(6).rotY(90);
      b.box(0, 0, 0, 0.15, 0.12, 0.06, L, { bevel: 0.016 });
      b.box(0, 0.026, 0.012, 0.156, 0.075, 0.062, leatherOf(shade(c0, 1.2)), { bevel: 0.016 });
      b.box(0, -0.012, 0.04, 0.026, 0.05, 0.012, leatherOf(c1), { bevel: 0.004 });
      b.ball(0, -0.028, 0.049, 0.011, 0.011, 0.007, metalOf(0xd4ad71), 7);
      b.pop();
      break;
    }
    case 'watch': {
      b.skinFn = torso.skin;
      const o = 0.026 + bulky;
      b.tube([torso.at(0.12, 0.46, o), torso.at(0.36, 0.36, o + 0.01), torso.at(0.68, 0.42, o)], () => 0.0058, 5, metalOf(c0), { steps: 12 });
      const p = torso.at(0.78, 0.38, o + 0.004);
      b.push().move(p[0], p[1], p[2]).rotY(40).rotX(90);
      b.cyl(0, -0.007, 0, 0.034, 0.034, 0.018, 16, metalOf(c0)); b.cyl(0, 0.0095, 0, 0.026, 0.026, 0.004, 16, surf(0xf6efe0, TEX.flat, { spec: 0.8, gloss: 0.9 }));
      b.box(0.004, 0.0145, -0.006, 0.0035, 0.002, 0.018, surf(0x1d1a19)); b.box(-0.006, 0.0145, 0.002, 0.013, 0.002, 0.0035, surf(0x1d1a19));
      b.pop();
      b.skinFn = null;
      break;
    }
    case 'guitar': {
      band(sash(0.02 + bulky, 1), 0.022, L);
      // Slung across the back, neck over the right shoulder.
      b.boneId = B.capeU;
      const wood = surf(c0, TEX.wood, { spec: 0.7, gloss: 0.7, s: 2 }), dk = surf(c1, TEX.wood, { spec: 0.5, gloss: 0.6 });
      b.push().move(0.03, bd.hipY + 0.16, -bd.chest[1] - 0.075 - bulky).rotY(180).rotZ(-32);
      const o: [number, number][] = [];
      for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.2832, y = Math.cos(a), r = 0.1 + 0.022 * Math.cos(2 * a) - 0.02 * y; o.push([Math.sin(a) * r * (1 - 0.18 * Math.exp(-Math.pow((y - 0.12) / 0.22, 2))), y * 0.135]); }
      b.slab(o, 0.062, wood, { bevel: 0.01, side: dk });
      b.push().move(0, 0.02, 0.032).rotX(90); b.cyl(0, 0, 0, 0.034, 0.034, 0.003, 18, dk); b.cyl(0, 0.002, 0, 0.026, 0.026, 0.003, 18, surf(0x120d0a)); b.pop();
      b.box(0, -0.07, 0.034, 0.06, 0.012, 0.01, dk);
      b.box(0, 0.24, 0.02, 0.03, 0.26, 0.02, dk);
      b.box(0, 0.39, 0.016, 0.044, 0.07, 0.016, wood);
      for (let i = 0; i < 3; i++) for (const s of [1, -1]) b.ball(s * 0.029, 0.37 + i * 0.02, 0.016, 0.009, 0.006, 0.009, metalOf(0xd8c8a0), 6);
      for (let i = -1; i <= 1; i++) b.rod([i * 0.007, -0.07, 0.04], [i * 0.007, 0.36, 0.032], 0.0014, 0.0014, 4, metalOf(0xe8e0d0));
      b.pop();
      break;
    }
    case 'cape': {
      const y1 = bd.neckY - 0.02, y0 = rest.ankleY + 0.06, lin = cloth(c1), out = cloth(c0);
      const yU = rest.joint.capeL.y;
      b.skinFn = (_x, y) => (y > yU ? [B.chest, B.capeU, smooth(y1 + 0.01, yU, y)] : [B.capeU, B.capeL, smooth(yU, yU - 0.14, y)]);
      const at = (u: number, v: number, k: number): [number, number, number] => { const a = 1.25 + u * 3.78, f = 0.04 + v * 0.12, p = torso.at(a, Math.max(0.3, 0.97 - v * 1.2), 0.03 + bulky); const w = 1 + 0.045 * Math.sin(a * 8) * v; return [(p[0] + Math.sin(a) * f) * w * k, y1 + 0.012 * Math.cos(a) - (y1 - y0) * v, (p[2] + Math.cos(a) * f * 1.1) * w * k]; };
      b.sheet(32, 14, (u, v) => at(u, v, 1), out, { uv: [1.2, 0.8], tone: (u, v) => 1 + 0.12 * Math.sin((1.25 + u * 3.78) * 8) * v });
      b.sheet(32, 14, (u, v) => at(u, v, 0.955), lin, { uv: [1.2, 0.8] });
      const hem: V3[] = []; for (let i = 0; i <= 20; i++) hem.push(at(i / 20, 1, 0.98)); b.tube(hem, () => 0.013, 6, cloth(c1), { steps: 40 });
      for (const u of [0, 1]) { const e: V3[] = []; for (let i = 0; i <= 8; i++) e.push(at(u, i / 8, 0.98)); b.tube(e, () => 0.01, 6, cloth(c1), { steps: 14 }); }
      b.skinFn = torso.skin;
      for (const s of [1, -1]) { const p = torso.at(s * 0.85, 0.93, 0.03 + bulky); b.ball(p[0], p[1], p[2], 0.022, 0.022, 0.012, metalOf(c1), 10); }
      b.tube([torso.at(0.85, 0.93, 0.036 + bulky), torso.at(0, 0.88, 0.04 + bulky), torso.at(-0.85, 0.93, 0.036 + bulky)], () => 0.0065, 5, metalOf(c1), { steps: 10 });
      b.skinFn = null;
      break;
    }
  }
}
