import { surf, type Builder } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { PAL, pickBy, shade } from '../materials/palette';
import { BOTTLES, bottle, brass, boulder, candle, cloth, glassy, iron, leather, paint, polish, rope, sackBody, stone, tuft, wood } from './kit';
import type { PropBook } from './types';

const coals = (b: Builder, x: number, y: number, z: number, w: number, d: number, n: number, k: number): void => {
  for (let i = 0; i < n; i++) {
    const hot = b.rnd.next() + 0.25 * Math.sin(i * 2.3 + k * 2.1);
    boulder(b, x + b.rnd.j(w), y + b.rnd.next() * 0.05, z + b.rnd.j(d), 0.055, 0.045, 0.055, 0x3a2a24, b.rnd, 8);
    if (hot > 0.35) b.ball(x + b.rnd.j(w), y + 0.035 + b.rnd.next() * 0.04, z + b.rnd.j(d), 0.04, 0.032, 0.04, surf(hot > 0.8 ? 0xffc24a : 0xf2702a, TEX.flat, { glow: 0.95 }), 7);
  }
};
const flames = (b: Builder, x: number, y: number, z: number, w: number, h: number, n: number, k: number): void => {
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1) - 0.5, s = 0.72 + 0.4 * Math.sin(i * 1.9 + k * 1.571), sway = 0.035 * Math.sin(i * 2.7 + k * 1.571);
    for (const [c, q] of [[0xf2682a, 1], [0xffb53c, 0.68], [0xffe9a0, 0.38]] as const) b.tube([[x + t * w, y, z + (1 - q) * 0.05], [x + t * w + sway * 0.4, y + h * s * q * 0.4, z + (1 - q) * 0.06], [x + t * w + sway * 1.6, y + h * s * q, z + (1 - q) * 0.05]], (v) => 0.055 * q * (0.55 + 0.9 * Math.sin(Math.min(1, v * 1.4 + 0.2) * 2.6)) * (1 - v * 0.95), 7, surf(c, TEX.flat, { glow: 1 }), { steps: 7 });
  }
};

export const TRADE: PropBook = {
  shelf_goods: { variants: 4, build(b, v) {
    const c = pickBy([0x9a7350, 0x8a6243, 0xa5805c, 0x7d5a42], v);
    for (const x of [-0.45, 0.45]) for (const z of [-0.2, 0.2]) b.box(x, 0.9, z, 0.055, 1.8, 0.055, wood(shade(c, 0.8)), { grain: 'y' });
    b.beam([-0.45, 0.2, -0.22], [0.45, 1.7, -0.22], 0.02, 0.05, wood(shade(c, 0.7)));
    [0.14, 0.62, 1.1, 1.6].forEach((y, r) => {
      b.box(0, y, 0, 0.96, 0.04, 0.46, wood(c, 0.1));
      const k = (r + v) % 4, Y = y + 0.02;
      if (k === 0) for (let i = 0; i < 4; i++) b.at(-0.33 + i * 0.22, Y, b.rnd.j(0.03), () => { b.lathe([[0, 0], [0.085, 0], [0.09, 0.02], [0.09, 0.24], [0.08, 0.26], [0, 0.26]], 12, surf(pickBy([0xa8453a, 0x5f7a68, 0xc2a05c, 0x4d6180], i + v), TEX.metal, { spec: 0.4, gloss: 0.5 })); b.lathe([[0.0915, 0.07], [0.0915, 0.19]], 12, paint(0xefe0bc)); });
      else if (k === 1) { sackBody(b, -0.26, Y, 0, 0.15, 0.32, 0xcfb083, 3); sackBody(b, 0.06, Y, 0.02, 0.14, 0.29, 0xbd9a6c, -4); b.box(0.32, Y + 0.12, 0, 0.22, 0.24, 0.3, wood(0xb98a5a)); b.box(0.32, Y + 0.12, 0.152, 0.14, 0.1, 0.006, paint(0x3a2417)); }
      else if (k === 2) for (let i = 0; i < 7; i++) bottle(b, -0.36 + i * 0.12, Y, b.rnd.j(0.06), b.rnd.range(0.2, 0.3), pickBy(BOTTLES, i + v), 0.036);
      else { for (let i = 0; i < 3; i++) { b.push().move(-0.3 + i * 0.13, Y + 0.075 + (i === 1 ? 0.13 : 0), 0).rotX(90); b.cyl(0, -0.19, 0, 0.07, 0.07, 0.38, 10, surf(pickBy([0x8d3832, 0x6c7f9b, 0xc2a05c], i), TEX.stripes)); b.pop(); } b.at(0.25, Y, 0, () => { b.box(0, 0.09, 0, 0.32, 0.18, 0.32, wood(0x9c6b45)); for (let i = 0; i < 9; i++) b.ball(b.rnd.j(0.11), 0.19, b.rnd.j(0.11), 0.045, 0.045, 0.045, paint(v % 2 ? 0xc8452f : 0xd9a441, 0.4), 8); }); }
    });
    if (v % 2) b.at(0.1, 1.62, 0, () => b.box(0, 0.12, 0, 0.44, 0.24, 0.34, wood(0xb98a5a)), 8);
  } },
  anvil: { variants: 2, build(b) {
    const s = surf(0x57534f, TEX.metal, { spec: 0.7, gloss: 0.6, metal: 0.4 });
    b.lathe([[0.2, 0], [0.21, 0.03], [0.185, 0.36], [0.18, 0.38], [0, 0.38]], 14, surf(0x7a563c, TEX.bark)); b.lathe([[0, 0.381], [0.178, 0.382]], 14, wood(0xc79a66)); for (const y of [0.1, 0.3]) b.at(0, y, 0, () => b.lathe([[0.2, -0.02], [0.212, 0], [0.2, 0.02]], 14, iron()));
    b.box(0, 0.42, 0, 0.32, 0.08, 0.2, s, { tx: 0.8, tz: 0.8, bevel: 0.02 }); b.box(0, 0.5, 0, 0.17, 0.12, 0.11, s, { bevel: 0.02 }); b.box(0.02, 0.61, 0, 0.36, 0.12, 0.15, s, { bevel: 0.016 }); b.box(0.02, 0.673, 0, 0.34, 0.012, 0.13, surf(0xb5b0a8, TEX.metal, { spec: 1, gloss: 0.8, metal: 0.6 }), { bevel: 0.004 }); b.push().move(-0.15, 0.615, 0).rotZ(90); b.lathe([[0.07, 0], [0.062, 0.07], [0.035, 0.16], [0, 0.2]], 12, s); b.pop();
    b.beam([0.05, 0.71, 0.03], [0.32, 0.76, 0.12], 0.024, 0.024, wood(0xb07c4e)); b.at(0.04, 0.715, 0.02, () => b.box(0, 0, 0, 0.07, 0.07, 0.16, iron(0x857d75)), 20);
  } },
  forge: { variants: 1, cycle: { frames: 4, fps: 8 }, halo: [{ x: -0.1, y: 0.95, z: 0.1, r: 1.0, color: 0xff8a3c }], build(b, _v, _d, k) {
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6; i++) { const x = -0.68 + i * 0.28 + (r % 2 ? 0.0 : -0.04); b.box(x, 0.1 + r * 0.18, 0.34, 0.27, 0.172, 0.14, stone(shade(0xa58f78, b.rnd.range(0.84, 1.08))), { bevel: 0.03 }); } for (let r = 0; r < 4; r++) for (let i = 0; i < 3; i++) b.box(0.79, 0.1 + r * 0.18, -0.26 + i * 0.27, 0.14, 0.172, 0.26, stone(shade(0xa58f78, b.rnd.range(0.84, 1.08))), { bevel: 0.03 });
    b.box(0, 0.35, 0, 1.56, 0.68, 0.72, stone(0x6a5a4e)); b.box(0, 0.74, 0.02, 1.7, 0.08, 0.84, stone(0xb09a84), { bevel: 0.025 }); b.box(-0.1, 0.79, 0.04, 0.96, 0.05, 0.52, paint(0x231a17)); coals(b, -0.1, 0.8, 0.04, 0.42, 0.2, 46, k); flames(b, -0.1, 0.82, 0.0, 0.62, 0.34, 6, k);
    b.box(-0.1, 0.36, 0.415, 0.42, 0.32, 0.02, paint(0x1d1512)); for (let i = 0; i < 4; i++) b.push().move(-0.23 + i * 0.09, 0.26, 0.37).rotX(90), b.cyl(0, 0, 0, 0.045, 0.045, 0.1, 8, wood(0x8a6243)), b.pop();
    b.sheet(4, 6, (u, t) => { const a = u * 6.2832 + 0.785, w = 0.86 - 0.5 * Math.pow(t, 0.8), d = 0.5 - 0.22 * Math.pow(t, 0.8); return [-0.06 + Math.sign(Math.sin(a)) * w * 0.86, 1.42 + 0.72 * t, -0.08 + Math.sign(Math.cos(a)) * d * 0.72]; }, stone(0x9a8672), { closed: true });
    b.box(-0.06, 1.42, -0.06, 1.62, 0.1, 0.82, stone(0xb09a84), { bevel: 0.025 }); for (let i = 0; i < 3; i++) b.box(-0.06, 2.2 + i * 0.16, -0.1, 0.56, 0.155, 0.4, surf(0x9c5a42, TEX.brick)); for (const x of [-0.76, 0.66]) b.box(x, 1.08, -0.3, 0.16, 0.62, 0.18, stone(0x9a8672), { bevel: 0.025 }); b.rod([0.42, 0.83, 0.3], [0.72, 0.9, 0.38], 0.012, 0.012, 5, iron()); b.rod([0.36, 0.82, 0.12], [0.1, 0.83, 0.05], 0.014, 0.014, 5, surf(0xff9a3a, TEX.flat, { glow: 0.9 }));
  } },
  bellows: { variants: 1, build(b) {
    for (const x of [-0.2, 0.2]) for (const z of [-0.26, 0.2]) b.box(x, 0.24, z, 0.055, 0.48, 0.055, wood(0x7a563a), { grain: 'y' }); const o = (y: number, tilt: number, c: number): void => { b.at(0, y, 0, () => { b.push().rotX(-90); b.slab([[-0.07, -0.42], [0.07, -0.42], [0.25, -0.02], [0.24, 0.2], [0.12, 0.33], [-0.12, 0.33], [-0.24, 0.2], [-0.25, -0.02]], 0.04, wood(c), { bevel: 0.012 }); b.pop(); }, 0, tilt); };
    o(0.5, 0, 0x9a6a42); o(0.72, -9, 0xa87a50); b.sheet(26, 8, (u, t) => { const a = u * 6.2832, w = 0.225 - 0.12 * Math.max(0, Math.cos(a)), z = Math.cos(a) * 0.34, f = 0.02 * Math.cos(t * 6.2832 * 3); return [Math.sin(a) * (w + f), 0.51 + (0.2 - z * 0.12) * t, z * (1 + f)]; }, leather(0x7a4630), { closed: true, tone: (_u, t) => 0.8 + 0.2 * Math.cos(t * 18.8) }); b.rod([0, 0.56, 0.38], [0, 0.52, 0.52], 0.035, 0.022, 9, brass); b.beam([0, 0.74, -0.2], [0, 0.86, -0.46], 0.04, 0.035, wood(0xb07c4e));
  } },
  stove: { variants: 2, halo: [{ x: 0, y: 0.5, z: 0.3, r: 0.55, color: 0xff8a3c }], build(b) {
    const s = surf(0x4a4642, TEX.metal, { spec: 0.6, gloss: 0.55, metal: 0.25 }); for (const x of [-0.28, 0.28]) for (const z of [-0.24, 0.24]) b.tube([[x, 0.16, z], [x * 1.12, 0.07, z * 1.1], [x * 1.2, 0, z * 1.2]], (t) => 0.035 - t * 0.012, 7, s); b.box(0, 0.45, 0, 0.68, 0.6, 0.58, s, { bevel: 0.03 }); b.box(0, 0.78, 0, 0.78, 0.055, 0.68, s, { bevel: 0.02 }); b.box(0, 0.755, 0, 0.8, 0.02, 0.7, brass, { bevel: 0.006 });
    b.box(-0.08, 0.5, 0.3, 0.36, 0.3, 0.025, iron(0x625c56), { bevel: 0.012 }); for (let i = 0; i < 4; i++) b.box(-0.18 + i * 0.065, 0.46, 0.316, 0.028, 0.13, 0.006, surf(0xff9a3a, TEX.flat, { glow: 0.9 }), { bevel: 0.002 }); b.rod([0.06, 0.52, 0.33], [0.06, 0.62, 0.33], 0.012, 0.012, 6, brass); b.box(0.24, 0.5, 0.3, 0.13, 0.42, 0.02, iron(0x625c56), { bevel: 0.01 });
    for (const [x, z] of [[-0.18, 0.13], [0.18, 0.13]] as const) { b.cyl(x, 0.805, z, 0.12, 0.12, 0.012, 18, iron(0x6b645e)); } b.at(-0.18, 0.82, 0.13, () => { b.lathe([[0, 0], [0.1, 0], [0.12, 0.03], [0.11, 0.12], [0.07, 0.16], [0.02, 0.17], [0.02, 0.2], [0, 0.2]], 14, surf(0x5f7f94, TEX.flat, { spec: 0.7, gloss: 0.8 })); b.tube([[0.1, 0.05, 0], [0.17, 0.1, 0], [0.2, 0.16, 0]], (t) => 0.024 - 0.01 * t, 7, surf(0x5f7f94, TEX.flat, { spec: 0.7, gloss: 0.8 })); b.tube([[-0.07, 0.15, 0], [-0.05, 0.27, 0], [0.05, 0.27, 0], [0.07, 0.15, 0]], () => 0.009, 6, iron()); }); b.at(0.19, 0.82, 0.12, () => { b.lathe([[0, 0], [0.11, 0], [0.12, 0.1], [0.13, 0.105], [0.11, 0.1], [0, 0.085]], 14, iron(0x7a746c)); b.lathe([[0, 0.088], [0.105, 0.088]], 14, paint(0xa5582e, 0.5)); });
    b.cyl(0, 0.8, -0.2, 0.085, 0.085, 1.8, 12, s); for (const y of [1.2, 1.9]) b.at(0, y, -0.2, () => b.lathe([[0.085, -0.02], [0.1, 0], [0.085, 0.02]], 12, iron(0x6b645e)));
  } },
  fireplace: { variants: 2, cycle: { frames: 4, fps: 8 }, halo: [{ x: 0, y: 0.45, z: 0.25, r: 0.95, color: 0xff8a3c }], build(b, v, _d, k) {
    const c = v ? 0xa6603f : 0xa58f78, s = (q: number) => (v ? surf(shade(c, q), TEX.brick) : stone(shade(c, q))); for (const x of [-0.53, 0.53]) for (let r = 0; r < 5; r++) b.box(x + b.rnd.j(0.006), 0.12 + r * 0.19, 0, 0.3, 0.183, 0.44, s(b.rnd.range(0.88, 1.06)), { bevel: 0.025 }); for (let i = 0; i < 5; i++) b.box(-0.54 + i * 0.27, 1.04, 0.02, 0.262, 0.19, 0.46, s(b.rnd.range(0.9, 1.08)), { bevel: 0.025, tx: 1.06 }); b.box(0, 1.19, 0.04, 1.52, 0.08, 0.56, polish(0x7a4c34), { bevel: 0.022 }); b.box(0, 1.9, -0.05, 1.0, 1.36, 0.36, s(0.95), { bevel: 0.025 });
    b.box(0, 0.5, -0.17, 0.8, 0.96, 0.06, paint(0x231814)); b.box(0, 0.02, 0.06, 1.44, 0.05, 0.62, stone(0x8d7a68), { bevel: 0.016 }); for (const x of [-0.2, 0.2]) b.rod([x, 0.13, -0.1], [x, 0.13, 0.17], 0.014, 0.014, 5, iron()); for (const [z, y] of [[-0.03, 0.18], [0.08, 0.18], [0.02, 0.27]] as const) b.rod([-0.3, y, z], [0.3, y + 0.01, z + 0.02], 0.05, 0.045, 8, surf(0x5a3a28, TEX.bark)); coals(b, 0, 0.08, 0.03, 0.26, 0.1, 18, k); flames(b, 0, 0.2, 0.0, 0.5, 0.46, 6, k);
    b.at(-0.48, 1.23, 0.08, () => { b.lathe([[0, 0], [0.05, 0], [0.02, 0.03], [0.035, 0.05], [0, 0.05]], 10, brass); candle(b, 0, 0.05, 0, 0.12); }); b.at(0.42, 1.23, 0.08, () => b.lathe([[0, 0], [0.04, 0], [0.07, 0.07], [0.03, 0.15], [0.045, 0.18], [0, 0.16]], 12, paint(0x5f7f94, 0.7))); b.at(0, 1.74, 0.14, () => { for (const a of [35, -35]) b.at(0, 0, 0, () => { b.rod([-0.36, 0, 0], [0.26, 0, 0], 0.014, 0.014, 6, iron(0x6b645e)); b.box(0.32, 0, 0, 0.18, 0.05, 0.03, polish(0x8a5433)); }, 0, 0, a); }); b.rod([0.66, 0.03, 0.24], [0.7, 0.75, 0.15], 0.01, 0.01, 5, iron());
  } },
};
void cloth; void glassy; void rope; void tuft; void PAL; void leather;
