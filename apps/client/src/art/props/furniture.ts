import { surf, type Builder, type V2, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { PAL, mix, pickBy, shade } from '../materials/palette';
import {
  BOTTLES, bottle, brass, candle, cloth, drape, flatDecal, glassy, gold, iron, leather, leg, paint, panel, picture, polish, ring, wood,
} from './kit';
import type { PropBook } from './types';

const WOODS = [0x8a5433, 0x6f4230, 0x9c6a42, 0x7a4c34] as const;

function chair(b: Builder, v: number): void {
  const c = pickBy(WOODS, v), s = polish(c);
  for (const [x, z] of [[-0.16, 0.16], [0.16, 0.16]] as const) leg(b, x, z, 0.4, 0.028, s);
  for (const x of [-0.16, 0.16]) b.tube([[x, 0, -0.18], [x, 0.4, -0.15], [x * 1.05, 0.68, -0.18], [x * 1.08, 0.92, -0.24]], (t) => 0.026 - t * 0.004, 7, s, { steps: 9 });
  for (const y of [0.16, 0.27]) { b.rod([-0.16, y, 0.16], [0.16, y, 0.16], 0.013, 0.013, 6, s); for (const x of [-0.16, 0.16]) b.rod([x, y - 0.03, 0.16], [x, y - 0.03, -0.17], 0.013, 0.013, 6, s); }
  b.box(0, 0.415, 0, 0.42, 0.045, 0.4, s, { bevel: 0.018 });
  if (v % 4 === 1) b.box(0, 0.45, 0, 0.36, 0.05, 0.34, cloth(PAL.wine), { bevel: 0.022 });
  if (v % 2 === 0) { for (let i = 0; i < 4; i++) { const x = -0.105 + i * 0.07; b.rod([x, 0.43, -0.155], [x * 1.05, 0.8, -0.215], 0.011, 0.01, 5, s); } b.sheet(10, 3, (u, t) => { const k = u * 2 - 1; return [k * 0.21, 0.78 + t * (0.15 - 0.03 * k * k), -0.205 - t * 0.04 + 0.03 * k * k]; }, s, { flip: true }); b.box(0, 0.86, -0.232, 0.4, 0.14, 0.035, s, { bevel: 0.014, tx: 0.9 }); }
  else for (const y of [0.58, 0.72, 0.86]) b.box(0, y, -0.165 - (y - 0.55) * 0.18, 0.34, 0.075, 0.025, s, { bevel: 0.01 });
}
function roundTop(b: Builder, r: number, y: number, c: number): void {
  b.at(0, y, 0, () => b.lathe([[0, -0.03], [r - 0.03, -0.03], [r, -0.012], [r, 0.012], [r - 0.015, 0.026], [0, 0.028]], 26, polish(c)));
  for (let i = 0; i < 4; i++) { const x = -r * 0.6 + i * r * 0.4; const hz = Math.sqrt(r * r - x * x) - 0.02; b.box(x, y + 0.0285, 0, 0.007, 0.004, hz * 2, wood(shade(c, 0.5)), { bevel: 0.001 }); }
}
function pedestal(b: Builder, h: number, c: number): void {
  b.lathe([[0.06, 0.05], [0.1, 0.1], [0.07, 0.18], [0.055, h * 0.55], [0.09, h * 0.75], [0.07, h * 0.85], [0.16, h]], 12, polish(c));
  for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; b.tube([[Math.sin(a) * 0.04, 0.2, Math.cos(a) * 0.04], [Math.sin(a) * 0.17, 0.13, Math.cos(a) * 0.17], [Math.sin(a) * 0.28, 0.025, Math.cos(a) * 0.28]], (t) => 0.038 - t * 0.008, 7, polish(c), { steps: 7 }); }
}
const mug = (b: Builder, x: number, y: number, z: number): void => { b.at(x, y, z, () => { b.lathe([[0, 0], [0.034, 0], [0.036, 0.075], [0, 0.076]], 10, glassy(0xd9952f, 0.05)); b.ball(0, 0.08, 0, 0.036, 0.018, 0.036, paint(0xfff6e2, 0.2), 8); b.tube([[0.033, 0.06, 0], [0.062, 0.055, 0], [0.06, 0.022, 0], [0.034, 0.018, 0]], () => 0.007, 5, glassy(0xe6d6b4)); }); };
const tumbler = (b: Builder, x: number, y: number, z: number): void => { b.at(x, y, z, () => b.lathe([[0, 0], [0.02, 0], [0.025, 0.05], [0.02, 0.05], [0.018, 0.03], [0, 0.03]], 8, glassy(0xc98a3a, 0.05))); };
const plate = (b: Builder, x: number, y: number, z: number, food = 0x9a5a34): void => { b.at(x, y, z, () => { b.lathe([[0, 0], [0.05, 0], [0.085, 0.014], [0.08, 0.016], [0.045, 0.007], [0, 0.007]], 14, paint(0xf0e4cc, 0.5)); b.ball(0.01, 0.018, 0, 0.034, 0.02, 0.028, paint(food, 0.3), 8); b.ball(-0.03, 0.014, 0.018, 0.018, 0.012, 0.018, paint(0x86a04a, 0.2), 6); }); };
const chips = (b: Builder, x: number, y: number, z: number, n: number, c: number): void => { for (let i = 0; i < n; i++) b.cyl(x + b.rnd.j(0.003), y + i * 0.011, z + b.rnd.j(0.003), 0.021, 0.021, 0.0095, 10, paint(c, 0.35), 0.002); };


function bed(b: Builder, v: number): void {
  const c = pickBy(WOODS, v), q = pickBy([0x8d3832, 0x4f6a82, 0x5f7a55, 0xb5743c, 0x7b4a5c, 0xc2a05c], v), quilt = surf(q, v % 3 === 0 ? TEX.plaid : v % 3 === 1 ? TEX.paperDamask : TEX.stripes, { spec: 0.04, s: v % 3 === 1 ? 1.6 : 1.2 });
  // head at -z
  for (const x of [-0.39, 0.39]) { b.at(x, 0, -0.86, () => b.lathe([[0.035, 0], [0.045, 0.1], [0.035, 0.5], [0.05, 0.62], [0.035, 0.72], [0.035, 1.02], [0.055, 1.08], [0.045, 1.14], [0, 1.18]], 10, polish(c))); b.at(x, 0, 0.86, () => b.lathe([[0.035, 0], [0.045, 0.1], [0.035, 0.3], [0.045, 0.52], [0.055, 0.58], [0, 0.65]], 10, polish(c))); }
  b.at(0, 0.7, -0.86, () => { const o: V2[] = [[-0.37, -0.35], [0.37, -0.35], [0.37, 0.18]]; for (let i = 0; i <= 10; i++) { const t = 1 - i / 5; o.push([t * 0.37, 0.2 + 0.18 * Math.cos(t * 1.57)]); } o.push([-0.37, 0.18]); b.slab(o, 0.05, polish(c), { bevel: 0.015 }); }); b.box(0, 0.36, 0.86, 0.74, 0.28, 0.045, polish(c)); for (const x of [-0.4, 0.4]) b.box(x, 0.27, 0, 0.04, 0.12, 1.7, polish(shade(c, 0.9)));
  b.box(0, 0.38, 0, 0.74, 0.2, 1.64, cloth(0xefe2c8), { bevel: 0.05 });
  b.sheet(18, 14, (u, t) => { const x = (u - 0.5) * 2, z = -0.3 + 1.14 * t, e = Math.pow(Math.abs(x), 6); return [x * 0.43, 0.52 + 0.012 * Math.sin(z * 9) * Math.cos(x * 5) + 0.03 * (1 - x * x) - 0.24 * e - (t > 0.93 ? (t - 0.93) * 1.0 : 0), z]; }, quilt, { flip: true, uv: [0.9, 1.1] });
  b.sheet(18, 3, (u, t) => { const x = (u - 0.5) * 2, z = -0.43 + 0.2 * t, e = Math.pow(Math.abs(x), 6); return [x * 0.452, 0.562 + 0.03 * Math.sin(t * 3.14) + 0.03 * (1 - x * x) - 0.24 * e, z]; }, cloth(0xf4ead4), { flip: true });
  b.ball(0, 0.55, -0.62, 0.32, 0.095, 0.17, cloth(0xf7eedb), 18, (p) => { const k = 1 + 0.1 * Math.pow(Math.abs(p[0]), 3) * Math.abs(p[2]); p[0] *= k; p[2] = Math.sign(p[2]) * Math.pow(Math.abs(p[2]), 0.75); });
}

function desk(b: Builder, w: number, v: number): void {
  const c = pickBy(WOODS, v);
  b.box(0, 0.7, 0, w, 0.06, 0.66, polish(c), { bevel: 0.02 }); b.box(0, 0.735, 0.02, w * 0.6, 0.008, 0.42, leather(0x4f6a4a), { bevel: 0.003 });
  for (const s of [1, -1]) { b.box(s * (w / 2 - 0.24), 0.35, -0.0, 0.4, 0.64, 0.56, polish(shade(c, 0.9))); for (let i = 0; i < 3; i++) { b.box(s * (w / 2 - 0.24), 0.55 - i * 0.19, -0.285, 0.34, 0.16, 0.025, polish(shade(c, 1.12)), { bevel: 0.008 }); b.ball(s * (w / 2 - 0.24), 0.55 - i * 0.19, -0.305, 0.016, 0.016, 0.016, brass, 6); } b.at(s * (w / 2 - 0.245), 0.35, 0.285, () => panel(b, 0, 0, 0, 0.38, 0.6, shade(c, 1.08), 1, 1)); }
  b.at(0, 0.42, 0.27, () => panel(b, 0, 0, 0, w - 0.86, 0.5, shade(c, 1.0), 2, 1));
}

/** Upholstered plank counter: identical profile end to end so neighbours join. */
function counter(b: Builder, c: number, top: number, h: number): void {
  b.box(0, h / 2, -0.02, 1.0, h, 0.42, wood(shade(c, 0.8)), { bevel: 0.004 }); b.box(0, h + 0.02, 0, 1.0, 0.07, 0.62, polish(top), { bevel: 0.006 }); b.box(0, h + 0.015, 0.31, 1.0, 0.05, 0.04, polish(shade(top, 1.2)), { bevel: 0.012 });
  b.at(0, h * 0.5, 0.2, () => panel(b, 0, 0, 0, 1.0, h * 0.86, c, 2, 1)); b.box(0, 0.06, 0.22, 1.0, 0.12, 0.05, polish(shade(c, 0.7)), { bevel: 0.006 });
  // service side: open shelves
  b.box(0, h * 0.45, -0.235, 0.96, h * 0.8, 0.02, wood(shade(c, 0.32))); b.box(0, h * 0.42, -0.26, 1.0, 0.03, 0.09, wood(c)); b.box(0, 0.04, -0.25, 1.0, 0.08, 0.06, wood(shade(c, 0.8)));
}

export const FURNITURE: PropBook = {
  bar_counter: { variants: 4, build(b, v) {
    counter(b, 0x7a4630, 0x9a5c38, 0.86); b.rod([-0.5, 0.16, 0.33], [0.5, 0.16, 0.33], 0.02, 0.02, 8, brass); b.beam([0, 0.16, 0.33], [0, 0.16, 0.22], 0.03, 0.03, brass);
    if (v === 0) { mug(b, -0.2, 0.915, 0.12); mug(b, 0.24, 0.915, 0.02); } else if (v === 1) { bottle(b, 0.1, 0.915, 0.0, 0.26, 0x7a4a22); tumbler(b, -0.05, 0.915, 0.13); tumbler(b, 0.24, 0.915, 0.1); } else if (v === 2) { b.box(-0.1, 0.93, 0.05, 0.3, 0.012, 0.16, cloth(0xeadfc6)); mug(b, 0.25, 0.915, 0.1); } else { for (let i = 0; i < 5; i++) tumbler(b, -0.25 + i * 0.07, 0.915, -0.12 + (i % 2) * 0.06); }
    for (let i = 0; i < 6; i++) bottle(b, -0.38 + i * 0.15, h0 * 0.42 + 0.02, -0.265, 0.22, pickBy(BOTTLES, i + v), 0.028);
  } },
  bar_shelf: { variants: 3, build(b, v) {
    const c = 0x7a4630; b.box(0, 1.05, -0.1, 1.0, 2.0, 0.05, wood(shade(c, 0.55)), { bevel: 0.004 }); b.box(0, 0.34, 0, 1.0, 0.68, 0.24, polish(shade(c, 0.85)), { bevel: 0.006 }); b.at(0, 0.34, 0.12, () => panel(b, 0, 0, 0, 1.0, 0.6, c, 2, 1)); b.box(0, 0.7, 0, 1.0, 0.045, 0.28, polish(0x9a5c38), { bevel: 0.006 });
    b.box(0, 1.4, -0.07, 0.84, 1.0, 0.012, surf(0x9fb4b4, TEX.flat, { spec: 1, gloss: 0.9 }), { bevel: 0.002 }); for (const s of [1, -1]) b.box(s * 0.48, 1.35, 0.01, 0.045, 1.3, 0.2, polish(c));
    for (const y of [1.0, 1.36, 1.7]) { b.box(0, y, 0.01, 0.94, 0.03, 0.19, polish(shade(c, 1.15)), { bevel: 0.006 }); for (let i = 0; i < 9; i++) if (b.rnd.chance(0.9)) bottle(b, -0.4 + i * 0.1, y + 0.015, 0.02 + b.rnd.j(0.03), b.rnd.range(0.19, 0.28), pickBy(BOTTLES, i * 3 + v + Math.round(y * 5)), b.rnd.range(0.025, 0.034)); }
    b.box(0, 2.06, 0.0, 1.0, 0.1, 0.27, polish(c), { bevel: 0.006 }); b.box(0, 2.13, 0.0, 1.0, 0.04, 0.32, polish(shade(c, 1.2)), { bevel: 0.006 });
  } },
  table_round: { variants: 4, build(b, v) {
    const c = pickBy(WOODS, v); pedestal(b, 0.66, shade(c, 0.85)); roundTop(b, 0.42, 0.68, c); const y = 0.71;
    if (v === 0) { mug(b, 0.15, y, 0.1); mug(b, -0.16, y, -0.08); bottle(b, 0.0, y, -0.03, 0.26, 0x3f6b46); }
    else if (v === 1) { plate(b, 0.17, y, 0.12); plate(b, -0.17, y, 0.02, 0xc28a4a); candle(b, 0.0, y + 0.01, -0.08, 0.1); b.lathe([[0, y], [0.035, y], [0.03, y + 0.012], [0, y + 0.014]], 10, brass); mug(b, 0.02, y, 0.24); }
    else if (v === 2) { b.push(); drape(b, 0, y + 0.004, 0, 0.55, 0.55, 0.14, cloth(0xefe2c8), 0.012); b.pop(); b.at(0, y, 0, () => { b.lathe([[0, 0], [0.045, 0], [0.06, 0.06], [0.03, 0.12], [0.04, 0.14], [0, 0.12]], 12, paint(0x4f7a78, 0.6)); for (let i = 0; i < 6; i++) b.ball(Math.sin(i) * 0.045, 0.18 + (i % 3) * 0.022, Math.cos(i) * 0.045, 0.03, 0.028, 0.03, paint(pickBy([0xd8674a, 0xe9b949, 0xf0e4c4], i), 0.1), 7); }); }
    else { bottle(b, 0.12, y, -0.06, 0.24, 0x7a4a22); for (let i = 0; i < 3; i++) tumbler(b, -0.12 + i * 0.1, y, 0.12 - i * 0.03); b.at(-0.16, y + 0.02, -0.12, () => { b.lathe([[0, 0.0], [0.13, 0.0], [0.14, 0.012], [0.075, 0.025], [0.066, 0.09], [0, 0.1]], 14, leather(0x7a5238)); }); }
  } },
  table_poker: { variants: 3, build(b, v, d) {
    const c = pickBy([0x7a4630, 0x6a4030, 0x8a5a3a], v); pedestal(b, 0.62, shade(c, 0.85));
    b.lathe([[0, 0.62], [0.4, 0.62], [0.445, 0.65], [0.455, 0.69], [0.43, 0.715], [0.385, 0.705], [0.37, 0.69], [0, 0.69]], 28, polish(c)); b.lathe([[0, 0.698], [0.372, 0.698]], 28, surf(pickBy([PAL.felt, 0x8d3832, 0x3f6478], v), TEX.felt, { spec: 0.02 })); b.at(0, 0.7, 0, () => ring(b, 0.3, 0.0035, paint(0xd9b56a), 28, 4));
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.5, x = Math.sin(a) * 0.24, z = Math.cos(a) * 0.24; flatDecal(b, d, 'cards', x, 0.706 + i * 0.001, z, 0.12, 0.085, (a * 180) / Math.PI); chips(b, x * 1.15 + z * 0.35, 0.7, z * 1.15 - x * 0.35, 2 + ((i * 2 + v) % 4), pickBy([0xa8322b, 0xf0e2c0, 0x3f5f8f, 0x2f2a28], i)); }
    chips(b, 0.02, 0.7, 0.0, 6, 0xa8322b); chips(b, -0.03, 0.7, 0.03, 4, 0xf0e2c0); chips(b, 0.03, 0.7, 0.05, 3, 0x3f5f8f); for (let i = 0; i < 5; i++) b.cyl(-0.06 + b.rnd.j(0.04), 0.7, -0.05 + b.rnd.j(0.04), 0.018, 0.018, 0.008, 9, gold, 0.002);
    bottle(b, 0.27, 0.71, -0.17, 0.24, 0x7a4a22); tumbler(b, -0.28, 0.71, 0.14);
  } },
  table_square: { variants: 3, build(b, v) {
    const c = pickBy([0x8f6a4a, 0x7a5a44, 0x9c6b45], v); for (const x of [-0.33, 0.33]) for (const z of [-0.33, 0.33]) b.box(x, 0.33, z, 0.07, 0.66, 0.07, wood(shade(c, 0.85)), { grain: 'y', tx: 1.15, tz: 1.15 }); for (let i = 0; i < 4; i++) b.box(0, 0.68, -0.3 + i * 0.2, 0.84, 0.05, 0.193, wood(c, 0.12)); b.box(0, 0.61, 0.36, 0.66, 0.08, 0.03, wood(shade(c, 0.8))); b.box(0.36, 0.61, 0, 0.03, 0.08, 0.66, wood(shade(c, 0.8)));
    if (v === 0) { b.box(0.1, 0.712, 0.05, 0.2, 0.008, 0.26, paint(0xefe0bc)); b.box(-0.12, 0.712, -0.08, 0.19, 0.008, 0.25, paint(0xe2cf9f)); candle(b, -0.24, 0.705, 0.2, 0.08); } else if (v === 1) { plate(b, 0.14, 0.706, 0.16); mug(b, -0.18, 0.706, -0.1); } else { b.at(0.15, 0.706, 0, () => { b.ball(0, 0.035, 0, 0.08, 0.05, 0.05, paint(0xc08a4c, 0.2), 10); }); tumbler(b, -0.1, 0.706, 0.12); }
  } },
  chair: { variants: 4, build(b, v) { chair(b, v); } },
  stool: { variants: 3, build(b, v) {
    const c = pickBy(WOODS, v); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4; b.rod([Math.sin(a) * 0.16, 0, Math.cos(a) * 0.16], [Math.sin(a) * 0.09, 0.56, Math.cos(a) * 0.09], 0.024, 0.022, 7, polish(shade(c, 0.85))); } b.at(0, 0.22, 0, () => ring(b, 0.125, 0.012, v % 2 ? brass : polish(c), 18, 5)); b.lathe([[0, 0.54], [0.14, 0.54], [0.165, 0.565], [0.16, 0.59], [0, 0.6]], 18, polish(c)); if (v !== 1) b.lathe([[0.155, 0.59], [0.16, 0.62], [0.12, 0.65], [0, 0.655]], 18, leather(v ? 0x8d3832 : 0x6b3a2a));
  } },
  piano: { variants: 2, build(b, v, d) {
    const c = v ? 0x5a3428 : 0x6f4230; b.box(0, 0.62, -0.14, 1.42, 1.24, 0.36, polish(c), { bevel: 0.02 }); b.box(0, 1.26, -0.12, 1.5, 0.06, 0.44, polish(shade(c, 1.15)), { bevel: 0.02 }); b.at(0, 0.98, 0.045, () => panel(b, 0, 0, 0, 1.34, 0.42, shade(c, 1.12), 3, 1)); b.at(0, 0.32, 0.045, () => panel(b, 0, 0, 0, 1.34, 0.52, shade(c, 1.05), 2, 1));
    b.box(0, 0.66, 0.16, 1.44, 0.1, 0.34, polish(c), { bevel: 0.02 }); flatDecal(b, d, 'keys', -0.31, 0.713, 0.2, 0.62, 0.17); flatDecal(b, d, 'keys', 0.31, 0.713, 0.2, 0.62, 0.17); for (const s of [1, -1]) { b.box(s * 0.68, 0.73, 0.18, 0.1, 0.07, 0.3, polish(c)); b.at(s * 0.62, 0, 0.27, () => leg(b, 0, 0, 0.62, 0.05, polish(c))); b.at(s * 0.5, 1.06, 0.09, () => { b.beam([0, 0, 0], [0, 0, 0.1], 0.02, 0.02, brass); candle(b, 0, 0.0, 0.1, 0.1); }); }
    b.at(0, 0.95, 0.1, () => { b.box(0, 0, 0, 0.44, 0.26, 0.012, paint(0xf0e2c0), { bevel: 0.002 }); for (let i = 0; i < 4; i++) b.box(0, 0.08 - i * 0.05, 0.007, 0.36, 0.008, 0.003, paint(0x5a4433), { bevel: 0.001 }); }, 0, -12); mug(b, 0.42, 1.29, -0.1); bottle(b, -0.45, 1.29, -0.12, 0.24, 0x7a4a22); b.box(-0.1, 0.03, 0.16, 0.03, 0.02, 0.14, brass); b.box(0.1, 0.03, 0.16, 0.03, 0.02, 0.14, brass);
  } },
  bell_rope: { variants: 1, build(b) {
    // comes down through a trap in the ceiling; the tail is coiled on the floor
    const c = 0xcbb07c, pts: V3[] = []; for (let i = 0; i <= 10; i++) pts.push([0.02 * Math.sin(i * 0.7), 2.55 - i * 0.185, 0.015 * Math.cos(i * 0.9)]);
    b.tube(pts, () => 0.022, 7, cloth(c, 0)); b.rod([0, 1.52, 0], [0, 1.16, 0], 0.04, 0.045, 10, cloth(0xa5382e)); b.rod([0, 0.98, 0], [0, 0.88, 0], 0.045, 0.05, 10, cloth(0xa5382e)); b.ball(0, 0.66, 0, 0.05, 0.06, 0.05, cloth(shade(c, 0.9)), 9);
    const coil: V3[] = []; for (let i = 0; i <= 46; i++) { const a = i * 0.42, k = 0.24 - i * 0.0028; coil.push([0.12 + Math.cos(a) * k, 0.025 + i * 0.0011, 0.14 + Math.sin(a) * k]); } b.tube(coil, () => 0.021, 6, cloth(shade(c, 0.96), 0), { steps: 90 });
    for (const [x, z] of [[-0.24, 0], [0.24, 0], [0, -0.24], [0, 0.24]] as const) b.box(x, 2.56, z, x ? 0.07 : 0.55, 0.06, z ? 0.07 : 0.55, wood(0x6a4836));
  } },
  stage: { variants: 2, build(b, v) {
    const c = 0x9a6340; for (let i = 0; i < 9; i++) b.box(0, 0.28, -0.8 + i * 0.2, 2.8, 0.06, 0.194, polish(shade(c, b.rnd.range(0.9, 1.1)))); b.box(0, 0.13, 0.87, 2.76, 0.26, 0.05, wood(0x7a3a2c)); b.box(1.37, 0.13, 0, 0.05, 0.26, 1.76, wood(0x7a3a2c)); b.box(0, 0.13, -0.05, 2.7, 0.24, 1.7, wood(0x3a2218)); for (let i = 0; i < 7; i++) b.at(-1.2 + i * 0.4, 0.26, 0.9, () => { b.lathe([[0.05, 0.03], [0.06, 0.05], [0.055, 0.12], [0, 0.13]], 10, brass); b.ball(0, 0.14, 0, 0.02, 0.035, 0.02, glassy(0xffcf6a, 0.9), 7); });
    if (v === 1) { for (const s of [1, -1]) b.box(s * 1.3, 0.55, -0.84, 0.08, 0.5, 0.08, gold); b.box(0, 0.6, -0.85, 2.62, 0.34, 0.03, cloth(0x9c2f2b)); b.box(0, 0.79, -0.85, 2.74, 0.05, 0.07, gold); return; }
    const red = cloth(0x9c2f2b, 0); for (const s of [1, -1]) { b.sheet(26, 10, (u, t) => { const y = 0.31 + 1.95 * t, tie = 1 - 0.45 * Math.exp(-Math.pow((t - 0.36) * 5, 2)); return [s * (1.36 - 0.55 * u * tie), y, -0.78 + 0.05 * Math.sin(u * 28)]; }, red, { tone: (u) => 0.82 + 0.25 * Math.sin(u * 28) }); b.box(s * 1.18, 1.02, -0.72, 0.34, 0.05, 0.12, gold); b.box(s * 1.37, 1.2, -0.84, 0.09, 1.9, 0.09, polish(0x7a4630)); }
    b.sheet(60, 6, (u, t) => { const x = (u - 0.5) * 2.7, sc = 0.16 + 0.14 * Math.abs(Math.sin(u * Math.PI * 5)); return [x, 2.3 - (0.12 + sc) * t, -0.74 + 0.03 * Math.sin(u * 90)]; }, red, { flip: true, tone: (u, t) => (0.86 + 0.18 * Math.sin(u * 90)) * (t > 0.86 ? 1.25 : 1) }); b.box(0, 2.31, -0.8, 2.9, 0.09, 0.12, gold); b.box(0, 1.25, -0.87, 2.7, 1.9, 0.02, surf(0x5a2a28, TEX.paperDamask));
  } },
  bed: { variants: 6, build(b, v) { bed(b, v); } },
  wardrobe: { variants: 3, build(b, v) {
    const c = pickBy([0x7a4c34, 0x9c6a42, 0x5f6f60], v); b.box(0, 0.06, 0, 0.86, 0.12, 0.52, polish(shade(c, 0.75))); b.box(0, 0.98, -0.01, 0.84, 1.74, 0.48, polish(c), { bevel: 0.02 }); b.box(0, 1.88, 0, 0.94, 0.08, 0.58, polish(shade(c, 1.15)), { bevel: 0.025 }); b.at(0, 1.92, 0.24, () => b.slab([[-0.42, 0], [0.42, 0], [0.3, 0.08], [0.12, 0.1], [0, 0.17], [-0.12, 0.1], [-0.3, 0.08]], 0.05, polish(shade(c, 1.1))));
    for (const s of [1, -1]) { b.at(s * 0.205, 1.12, 0.24, () => panel(b, 0, 0, 0, 0.39, 1.36, shade(c, 1.12), 1, 2)); b.ball(s * 0.045, 1.08, 0.275, 0.02, 0.02, 0.02, brass, 7); b.at(s * 0.205, 0.26, 0.24, () => panel(b, 0, 0, 0, 0.39, 0.26, shade(c, 1.05), 1, 1)); b.ball(s * 0.205, 0.26, 0.27, 0.018, 0.018, 0.018, brass, 6); }
    if (v === 1) b.at(0.1, 1.92, -0.05, () => { b.lathe([[0, 0], [0.17, 0], [0.175, 0.02], [0.17, 0.17], [0, 0.18]], 16, paint(0xd9a58a)); });
  } },
  nightstand: { variants: 3, build(b, v) {
    const c = pickBy(WOODS, v); for (const x of [-0.18, 0.18]) for (const z of [-0.15, 0.15]) leg(b, x, z, 0.3, 0.025, polish(c)); b.box(0, 0.42, 0, 0.42, 0.28, 0.36, polish(c)); b.box(0, 0.58, 0, 0.48, 0.04, 0.42, polish(shade(c, 1.15))); b.box(0, 0.43, 0.185, 0.34, 0.18, 0.02, polish(shade(c, 1.12)), { bevel: 0.008 }); b.ball(0, 0.43, 0.205, 0.018, 0.018, 0.018, brass, 6);
    if (v === 1) { b.at(0, 0.6, 0, () => { b.lathe([[0, 0], [0.1, 0], [0.15, 0.07], [0.14, 0.075], [0.09, 0.02], [0, 0.02]], 16, paint(0xe9e2d2, 0.6)); b.lathe([[0, 0.02], [0.05, 0.02], [0.065, 0.1], [0.035, 0.17], [0.05, 0.21], [0, 0.19]], 12, paint(0xdfe6e2, 0.6)); }); } else { b.at(0.04, 0.6, -0.02, () => { b.lathe([[0, 0], [0.06, 0], [0.03, 0.025], [0.05, 0.07], [0.03, 0.11], [0.03, 0.12]], 12, brass); b.lathe([[0.032, 0.12], [0.052, 0.17], [0.03, 0.27], [0.026, 0.27]], 12, glassy(0xffdf9a, 0.6)); }); b.box(-0.12, 0.62, 0.08, 0.13, 0.03, 0.1, leather(0x8d3832), { bevel: 0.006 }); }
  } },
  toilet: { variants: 2, build(b, v) {
    const c = v ? 0x9c6a42 : 0x8a5433; b.lathe([[0.1, 0], [0.13, 0.02], [0.09, 0.14], [0.15, 0.3], [0.2, 0.37], [0.2, 0.4]], 18, paint(0xf0e8d6, 0.7, 0.8), { sz: 1.15 }); b.at(0, 0.41, 0.0, () => { b.push().scale(1, 1, 1.15); ring(b, 0.165, 0.035, polish(c), 24, 7, 0.45); b.cyl(0, -0.03, 0, 0.14, 0.14, 0.01, 18, glassy(0x9fc0c4)); b.pop(); b.at(0, 0.02, -0.2, () => { b.push().rotX(-100).scale(1, 1, 1.15); b.cyl(0, -0.012, 0.17, 0.19, 0.19, 0.024, 22, polish(c)); b.pop(); }); });
    b.box(0, 1.42, -0.2, 0.46, 0.28, 0.2, polish(c), { bevel: 0.02 }); b.box(0, 1.575, -0.2, 0.5, 0.03, 0.24, polish(shade(c, 1.15))); b.rod([0, 1.28, -0.22], [0, 0.4, -0.22], 0.022, 0.022, 8, brass); b.rod([0.17, 1.3, -0.14], [0.17, 0.95, -0.12], 0.006, 0.006, 4, brass); b.ball(0.17, 0.93, -0.12, 0.02, 0.035, 0.02, polish(c), 7);
  } },
  bathtub: { variants: 2, build(b, v) {
    const c = v ? 0xb07a4c : 0xe8e0cf, s = v ? surf(0xb8704a, TEX.metal, { spec: 0.7, gloss: 0.6, metal: 0.5 }) : paint(c, 0.7, 0.8);
    b.sheet(28, 8, (u, t) => { const a = u * 6.2832, k = 0.62 + 0.38 * Math.sin(t * 1.57), hi = Math.cos(a) < 0 ? 0.14 * Math.pow(-Math.cos(a), 2) * t : 0; return [Math.sin(a) * 0.35 * k, 0.12 + 0.42 * t + hi, Math.cos(a) * 0.76 * k]; }, s, { closed: true, tone: (_u, t) => 0.8 + 0.25 * t }); b.sheet(28, 6, (u, t) => { const a = u * 6.2832, hi = Math.cos(a) < 0 ? 0.14 * Math.pow(-Math.cos(a), 2) : 0, q = t * 6.2832; return [Math.sin(a) * (0.36 + 0.03 * Math.cos(q)), 0.55 + hi + 0.025 * Math.sin(q), Math.cos(a) * (0.77 + 0.03 * Math.cos(q))]; }, s, { closed: true });
    b.lathe([[0, 0.45], [0.34, 0.45]], 26, glassy(0x9cc7c8), { sz: 2.15 }); for (let i = 0; i < 34; i++) { const a = b.rnd.next() * 6.28, r = Math.sqrt(b.rnd.next()); b.ball(Math.sin(a) * r * 0.27, 0.47, Math.cos(a) * r * 0.6 - 0.05, b.rnd.range(0.04, 0.08), 0.045, b.rnd.range(0.04, 0.08), paint(0xf8f4ea, 0.5), 8); }
    for (const x of [-0.22, 0.22]) for (const z of [-0.45, 0.45]) { b.tube([[x * 0.72, 0.2, z * 0.82], [x * 0.86, 0.1, z * 0.92], [x * 0.84, 0.02, z * 0.96]], (t) => 0.05 - 0.016 * t, 8, brass, { steps: 6 }); b.ball(x * 0.86, 0.022, z, 0.045, 0.022, 0.055, brass, 8); } b.tube([[0, 0.5, 0.8], [0, 0.82, 0.82], [0, 0.84, 0.7], [0, 0.76, 0.66]], () => 0.022, 8, brass); b.at(0.36, 0.6, 0.1, () => b.box(0, -0.08, 0, 0.035, 0.26, 0.26, surf(0xc9705a, TEX.stripes), { bevel: 0.012 }));
  } },
  desk: { variants: 4, build(b, v, d) {
    desk(b, 1.56, v); const y = 0.74; flatDecal(b, d, v % 2 ? 'map' : 'notice1', 0.02, y + 0.012, 0.0, v % 2 ? 0.5 : 0.24, v % 2 ? 0.36 : 0.3, 180); b.box(-0.55, y + 0.05, 0.02, 0.24, 0.09, 0.3, leather(0x8d3832), { bevel: 0.01 }); b.box(-0.54, y + 0.12, 0.01, 0.21, 0.05, 0.27, leather(0x4d6180), { bevel: 0.01 }); b.at(0.3, y, 0.18, () => { b.cyl(0, 0, 0, 0.035, 0.03, 0.05, 10, glassy(0x2a3340)); b.tube([[0, 0.04, 0], [0.04, 0.15, 0.01], [0.1, 0.24, 0.02]], (t) => 0.004 + 0.02 * Math.sin(t * 3.1) * (t > 0.3 ? 1 : 0.1), 6, paint(0xf2e8d2), { flat: 0.25 }); });
    b.at(0.58, y, -0.02, () => { b.lathe([[0, 0], [0.075, 0], [0.04, 0.03], [0.045, 0.1], [0.028, 0.14]], 12, brass); b.lathe([[0.03, 0.14], [0.05, 0.19], [0.026, 0.3]], 12, glassy(0xffe6b0, 0.6)); b.lathe([[0.035, 0.27], [0.11, 0.2], [0.115, 0.205], [0.04, 0.285]], 14, paint(0x3f7a5a, 0.6)); });
  } },
  filing_cabinet: { variants: 3, build(b, v) {
    const c = pickBy([0x8a5a3a, 0x6f7a62, 0x9c6b45], v), h = 1.24; b.box(0, h / 2, -0.01, 0.6, h, 0.5, polish(c)); b.box(0, h + 0.015, 0, 0.64, 0.04, 0.55, polish(shade(c, 1.15))); for (let i = 0; i < 4; i++) { const y = 0.18 + i * 0.29, o = i === 2 && v === 1 ? 0.1 : 0; b.box(0, y, 0.24 + o / 2, 0.53, 0.26, 0.03 + o, polish(shade(c, 1.1)), { bevel: 0.01 }); b.box(0, y + 0.05, 0.262 + o, 0.16, 0.06, 0.012, brass, { bevel: 0.004 }); b.box(0, y + 0.05, 0.27 + o, 0.12, 0.035, 0.006, paint(0xf0e2c0)); b.tube([[-0.06, y - 0.03, 0.255 + o], [-0.04, y - 0.055, 0.285 + o], [0.04, y - 0.055, 0.285 + o], [0.06, y - 0.03, 0.255 + o]], () => 0.009, 6, brass); if (o) for (let k = 0; k < 6; k++) b.box(b.rnd.j(0.03), y + 0.12, 0.2 + k * 0.014, 0.44, 0.07, 0.008, paint(0xe9d7ae), { bevel: 0.002 }); }
    for (let i = 0; i < 4; i++) b.box(-0.08 + b.rnd.j(0.03), h + 0.05 + i * 0.025, b.rnd.j(0.03), 0.3, 0.022, 0.38, paint(shade(0xe9d7ae, 1 - i * 0.05)), { bevel: 0.004 });
  } },
  wanted_board: { variants: 2, build(b, _v, d) {
    b.box(0, 1.45, 0, 1.5, 1.0, 0.04, surf(0xa8794e, TEX.felt)); for (const y of [0.95, 1.95]) b.box(0, y, 0.015, 1.62, 0.08, 0.07, polish(0x6f4230)); for (const s of [1, -1]) b.box(s * 0.77, 1.45, 0.015, 0.08, 1.0, 0.07, polish(0x6f4230)); (['poster0', 'poster1', 'poster2', 'poster3'] as const).forEach((k, i) => b.at(-0.52 + i * 0.35, 1.48 + (i % 2) * 0.05, 0.026 + i * 0.002, () => { picture(b, d, k, 0, 0, 0, 0.36, 0.48); b.ball(0, 0.21, 0.004, 0.014, 0.014, 0.01, paint(PAL.red, 0.5), 6); }, 0, 0, [-4, 3, -2, 5][i])); b.tube([[-0.5, 1.7, 0.04], [0, 1.62, 0.045], [0.5, 1.74, 0.04]], () => 0.004, 4, paint(PAL.red));
  } },
  cell_bunk: { variants: 2, build(b, v) {
    for (const x of [-0.31, 0.31]) for (const z of [-0.8, 0.8]) b.box(x, 0.2, z, 0.06, 0.4, 0.06, iron(0x57504a)); b.box(0, 0.38, 0, 0.7, 0.05, 1.72, iron(0x57504a)); b.box(0, 0.45, 0, 0.64, 0.12, 1.64, surf(0xb9a684, TEX.stripes, { spec: 0.03 }), { bevel: 0.045 }); b.sheet(12, 8, (u, t) => { const x = (u - 0.5) * 2; return [x * 0.36, 0.53 + 0.02 * Math.sin(t * 14 + x * 3) - 0.14 * Math.pow(Math.abs(x), 6), -0.05 + 0.84 * t]; }, surf(v ? 0x7a6a5a : 0x6f7a72, TEX.cloth), { flip: true }); b.ball(0, 0.54, -0.6, 0.23, 0.06, 0.14, cloth(0xd8caa8), 14); for (const s of [1, -1]) b.tube([[s * 0.33, 0.6, -0.86], [s * 0.2, 0.4, -0.88], [0, 0.4, -0.87]], () => 0.008, 4, iron());
  } },
  gun_rack: { variants: 2, build(b) {
    const c = 0x6f4230; b.box(0, 0.08, 0, 0.92, 0.16, 0.28, polish(c)); b.box(0, 0.85, -0.11, 0.9, 1.5, 0.04, wood(shade(c, 0.8))); for (const s of [1, -1]) b.box(s * 0.44, 0.85, -0.03, 0.05, 1.52, 0.2, polish(c)); b.box(0, 1.6, -0.04, 0.98, 0.07, 0.24, polish(shade(c, 1.15))); b.box(0, 1.16, 0.0, 0.86, 0.06, 0.1, polish(shade(c, 1.1)));
    for (let i = 0; i < 5; i++) b.at(-0.32 + i * 0.16, 0.16, 0.05, () => { b.box(0, 0.16, 0, 0.045, 0.32, 0.085, polish(0x8a5433), { tx: 0.8, tz: 0.6 }); b.box(0, 0.38, 0, 0.04, 0.16, 0.06, iron(0x6b645e)); b.rod([0, 0.44, 0], [0, 1.28, -0.02], 0.016, 0.014, 7, iron(0x57504a)); b.box(0, 0.66, 0.016, 0.038, 0.4, 0.035, polish(0x8a5433)); b.at(0, 0.32, 0.05, () => ring(b, 0.028, 0.006, brass, 9, 4), 0, 0, 90); }, 0, -5); b.box(0, 0.19, 0.12, 0.2, 0.08, 0.1, wood(0xb98a5a));
  } },
  bank_counter: { variants: 3, build(b, v) {
    counter(b, 0x6f4a34, 0x8a5f42, 0.9); // brass teller grille
    for (const s of [1, -1]) b.box(s * 0.47, 1.36, -0.05, 0.055, 0.8, 0.07, polish(0x6f4a34)); b.box(0, 1.76, -0.05, 1.0, 0.08, 0.12, polish(0x7d553c), { bevel: 0.01 }); for (let i = 0; i < 8; i++) { const x = -0.385 + i * 0.11, y0 = Math.abs(x) < 0.2 ? 1.22 : 0.95; b.rod([x, y0, -0.05], [x, 1.73, -0.05], 0.01, 0.01, 5, brass); } b.tube([[-0.21, 0.95, -0.05], [-0.21, 1.16, -0.05], [0, 1.25, -0.05], [0.21, 1.16, -0.05], [0.21, 0.95, -0.05]], () => 0.015, 6, brass); b.box(0, 1.52, -0.05, 0.88, 0.02, 0.02, brass);
    if (v === 0) for (let i = 0; i < 3; i++) chipsGold(b, -0.3 + i * 0.06, 0.955, 0.12, 3 + i); else if (v === 1) { b.box(0.28, 0.965, 0.12, 0.16, 0.02, 0.22, paint(0xefe0bc)); b.lathe([[0, 0.955], [0.05, 0.955], [0.055, 0.965], [0.03, 1.0], [0.008, 1.01], [0, 1.02]], 10, brass); }
  } },
  vault_safe: { variants: 2, build(b, v) {
    const c = v ? 0x4f5a5e : 0x3f4644, s = surf(c, TEX.metal, { spec: 0.6, gloss: 0.6, metal: 0.3 }); for (const x of [-0.34, 0.34]) for (const z of [-0.28, 0.28]) b.cyl(x, 0, z, 0.06, 0.06, 0.08, 10, iron()); b.box(0, 0.72, -0.02, 0.86, 1.28, 0.74, s, { bevel: 0.04 }); b.box(0, 0.72, 0.36, 0.72, 1.12, 0.05, surf(shade(c, 1.25), TEX.metal, { spec: 0.6, gloss: 0.6, metal: 0.3 }), { bevel: 0.025 }); b.box(0, 0.72, 0.39, 0.6, 0.98, 0.012, brass, { bevel: 0.005 }); b.box(0, 0.72, 0.394, 0.56, 0.94, 0.014, s, { bevel: 0.005 });
    b.push().move(-0.06, 0.8, 0.4).rotX(90); b.cyl(0, 0, 0, 0.05, 0.045, 0.08, 14, brass); b.at(0, 0.07, 0, () => ring(b, 0.13, 0.016, brass, 24, 7)); b.pop(); for (let i = 0; i < 4; i++) { const a = i * 0.785; b.rod([-0.06 - Math.cos(a) * 0.15, 0.8 - Math.sin(a) * 0.15, 0.47], [-0.06 + Math.cos(a) * 0.15, 0.8 + Math.sin(a) * 0.15, 0.47], 0.01, 0.01, 6, brass); } b.push().move(0.17, 1.02, 0.4).rotX(90); b.cyl(0, 0, 0, 0.055, 0.05, 0.04, 16, iron(0x9a938a)); b.pop(); for (const y of [0.38, 1.06]) b.cyl(0.37, y - 0.07, 0.38, 0.03, 0.03, 0.14, 8, brass); b.box(0, 1.39, 0, 0.92, 0.07, 0.8, s, { bevel: 0.025 });
  } },
  gold_pile: { variants: 3, build(b, v) {
    if (v !== 1) { const row = (y: number, n: number, z: number): void => { for (let i = 0; i < n; i++) b.box((i - (n - 1) / 2) * 0.17, y, z, 0.15, 0.07, 0.25, gold, { tx: 0.78, tz: 0.88, bevel: 0.01 }); }; for (const z of [-0.14, 0.14]) { row(0.035, 3, z); row(0.107, 2, z); } row(0.18, 1, 0); }
    if (v !== 0) { b.at(v === 1 ? 0 : 0.16, 0, v === 1 ? 0 : 0.2, () => { b.lathe([[0, 0], [0.17, 0.01], [0.19, 0.1], [0.14, 0.22], [0.16, 0.25], [0, 0.2]], 16, cloth(0xb99c6e)); for (let i = 0; i < 26; i++) { const a = b.rnd.next() * 6.28, r = Math.sqrt(b.rnd.next()) * 0.14; b.at(Math.sin(a) * r, 0.235 + (0.14 - r) * 0.4, Math.cos(a) * r, () => b.cyl(0, 0, 0, 0.026, 0.026, 0.008, 9, gold, 0.002), b.rnd.next() * 360, b.rnd.j(35)); } }); }
    for (let i = 0; i < 14; i++) b.at(b.rnd.j(0.28), 0, b.rnd.range(0.05, 0.3), () => b.cyl(0, 0, 0, 0.026, 0.026, 0.008, 9, gold, 0.002));
  } },
  bookshelf: { variants: 3, build(b, v, d) {
    const c = pickBy([0x7a4c34, 0x8f6040, 0x5f4030], v); b.box(0, 0.98, -0.15, 0.92, 1.9, 0.04, wood(shade(c, 0.5))); for (const s of [1, -1]) b.box(s * 0.455, 0.98, 0, 0.05, 1.92, 0.36, polish(c)); for (let i = 0; i < 5; i++) b.box(0, 0.08 + i * 0.44, 0, 0.9, 0.045, 0.34, polish(c)); b.box(0, 1.94, 0, 1.0, 0.07, 0.42, polish(shade(c, 1.15)), { bevel: 0.02 }); b.box(0, 0.04, 0.01, 0.94, 0.09, 0.37, polish(shade(c, 0.8)));
    for (let i = 0; i < 4; i++) { const y = 0.105 + i * 0.44; b.box(0, y + 0.165, -0.0, 0.84, 0.32, 0.18, paint(0x3a2a20), { bevel: 0.003 }); picture(b, d, `books${(i + v) % 3}`, 0, y + 0.17, 0.095, 0.85, 0.34); b.quad([-0.42, y + 0.32, 0.09], [0.42, y + 0.32, 0.09], [0.42, y + 0.32, -0.08], [-0.42, y + 0.32, -0.08], paint(0xe2d2ac)); }
    b.at(0.22, 1.98, 0, () => { b.lathe([[0, 0], [0.06, 0], [0.02, 0.03], [0.02, 0.06]], 10, brass); b.ball(0, 0.15, 0, 0.09, 0.09, 0.09, paint(0x6f97a0, 0.5), 14); }); b.box(-0.2, 2.02, 0, 0.24, 0.08, 0.2, leather(0x8d3832), { bevel: 0.01 });
  } },
  reception_desk: { variants: 2, build(b, v) {
    const c = v ? 0x7a4c34 : 0x8a5433; b.box(0, 0.46, 0, 1.8, 0.92, 0.5, polish(shade(c, 0.9))); b.box(0, 0.97, 0, 1.94, 0.07, 0.68, polish(shade(c, 1.15)), { bevel: 0.022 }); b.at(0, 0.48, 0.255, () => panel(b, 0, 0, 0, 1.8, 0.8, c, 4, 1)); b.at(0.905, 0.48, 0, () => panel(b, 0, 0, 0, 0.5, 0.8, c, 1, 1), 90); b.box(0, 0.05, 0, 1.88, 0.1, 0.58, polish(shade(c, 0.7)));
    b.box(-0.2, 1.02, 0.02, 0.42, 0.03, 0.3, leather(0x5a3826)); b.box(-0.3, 1.045, 0.02, 0.19, 0.025, 0.27, paint(0xf2e6cc), { bevel: 0.006 }); b.box(-0.1, 1.045, 0.02, 0.19, 0.025, 0.27, paint(0xf2e6cc), { bevel: 0.006 }); b.at(0.35, 1.005, 0.12, () => { b.cyl(0, 0, 0, 0.055, 0.055, 0.015, 14, polish(0x4a2f22)); b.lathe([[0.048, 0.015], [0.045, 0.04], [0.02, 0.06], [0, 0.062]], 14, brass); b.ball(0, 0.07, 0, 0.01, 0.012, 0.01, brass, 6); }); b.at(0.68, 1.005, -0.05, () => { b.lathe([[0, 0], [0.08, 0], [0.04, 0.03], [0.05, 0.12], [0.03, 0.16]], 12, brass); b.lathe([[0.032, 0.16], [0.06, 0.22], [0.03, 0.34]], 12, glassy(0xffe6b0, 0.6)); });
  } },
  key_rack: { variants: 1, build(b) {
    const c = 0x7a4c34; b.box(0, 1.5, 0, 0.8, 0.62, 0.035, polish(c), { bevel: 0.012 }); b.box(0, 1.84, 0.01, 0.88, 0.06, 0.09, polish(shade(c, 1.2))); for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) { const x = -0.3 + i * 0.15, y = 1.7 - r * 0.19; b.rod([x, y, 0.015], [x, y + 0.008, 0.045], 0.006, 0.006, 5, brass); if ((i * 3 + r * 5) % 4 !== 0) { b.at(x, y - 0.025, 0.035, () => ring(b, 0.017, 0.005, brass, 9, 4), 0, 90); b.box(x, y - 0.08, 0.035, 0.011, 0.075, 0.008, brass, { bevel: 0.002 }); b.box(x + 0.014, y - 0.105, 0.035, 0.022, 0.014, 0.008, brass, { bevel: 0.002 }); } b.box(x, y + 0.035, 0.02, 0.05, 0.03, 0.006, paint(0xe9d7ae), { bevel: 0.002 }); }
  } },
  rug: { variants: 5, layer: 'ground', build(b, v) {
    const c = pickBy([0x9c3a34, 0x3f5f78, 0x6f7a48, 0xb5743c, 0x7b4a5c], v), e = mix(c, 0xe9cf96, 0.75), w = 0.94, h = 0.8;
    const lay = (k: number, y: number, s: ReturnType<typeof surf>, wv = 0): void => { b.sheet(20, 16, (u, t) => { const x = (u * 2 - 1) * w * k, z = (t * 2 - 1) * h * k; return [x, y + wv * (Math.sin(x * 6 + z * 3) + 1), z]; }, s, { flip: true, uv: [w * 2 * k, h * 2 * k] }); };
    lay(1, 0.012, surf(c, TEX.felt, { spec: 0.02 }), 0.002); lay(0.92, 0.0165, surf(e, TEX.felt, { spec: 0.02 }), 0.002); lay(0.87, 0.019, surf(shade(c, 0.8), TEX.felt, { spec: 0.02 }), 0.002); lay(0.74, 0.0215, surf(c, TEX.carpet, { spec: 0.02, s: 1.6 }), 0.002);
    for (let i = 0; i < 12; i++) { for (const s of [1, -1]) b.at((-0.92 + i * 0.167) * 0.96, 0.024, s * h * 0.8, () => b.slab([[0, -0.05], [0.05, 0], [0, 0.05], [-0.05, 0]], 0.003, paint(e, 0.02), { bevel: 0.001 }), 0, 90); }
    for (let i = 0; i < 26; i++) for (const s of [1, -1]) b.rod([s * w, 0.012, -h + 0.03 + i * 0.0615], [s * (w + 0.06), 0.008, -h + 0.03 + i * 0.0615 + b.rnd.j(0.01)], 0.008, 0.005, 4, paint(e, 0.02));
  } },
  gurney: { variants: 2, build(b, v) {
    for (const x of [-0.27, 0.27]) for (const z of [-0.7, 0.7]) { b.rod([x, 0.1, z], [x, 0.5, z], 0.018, 0.018, 6, iron(0x8f8a84)); b.at(x, 0.07, z, () => wheel2(b, 0.06), 90); } b.box(0, 0.52, 0, 0.6, 0.05, 1.68, iron(0x8f8a84)); b.box(0, 0.59, 0, 0.6, 0.1, 1.66, cloth(0xf0e6d0), { bevel: 0.04 }); b.sheet(14, 8, (u, t) => { const x = (u - 0.5) * 2; return [x * 0.335, 0.655 + 0.012 * Math.sin(t * 12) - 0.2 * Math.pow(Math.abs(x), 6), -0.25 + 1.06 * t]; }, cloth(v ? 0xcfdcd6 : 0xe6d8c0), { flip: true }); b.ball(0, 0.68, -0.6, 0.22, 0.06, 0.14, cloth(0xfaf4e6), 14); if (v) b.box(0.05, 0.66, 0.35, 0.2, 0.01, 0.2, paint(0xa8322b)); for (const s of [1, -1]) b.rod([-0.28, 0.66, s * 0.84], [0.28, 0.66, s * 0.84], 0.016, 0.016, 6, iron(0x8f8a84));
  } },
  medicine_cabinet: { variants: 2, build(b, v) {
    const c = v ? 0x7f9a90 : 0xe2d5b8; b.box(0, 0.42, 0, 0.82, 0.8, 0.36, polish(c)); for (const s of [1, -1]) { b.at(s * 0.2, 0.42, 0.185, () => panel(b, 0, 0, 0, 0.38, 0.7, shade(c, 1.05), 1, 1)); b.ball(s * 0.04, 0.45, 0.21, 0.016, 0.016, 0.016, brass, 6); } b.box(0, 0.85, 0.01, 0.88, 0.05, 0.42, polish(shade(c, 1.08))); b.box(0, 1.38, -0.12, 0.8, 1.02, 0.04, wood(shade(c, 0.7))); for (const s of [1, -1]) b.box(s * 0.39, 1.38, -0.02, 0.04, 1.02, 0.24, polish(c)); for (const y of [1.18, 1.52]) b.box(0, y, -0.02, 0.76, 0.03, 0.22, polish(c)); b.box(0, 1.9, -0.01, 0.88, 0.06, 0.3, polish(shade(c, 1.08)));
    for (const y of [0.88, 1.2, 1.54]) for (let i = 0; i < 7; i++) if (b.rnd.chance(0.92)) { if (i % 3 === 1) b.at(-0.3 + i * 0.1, y, 0.0, () => { b.lathe([[0, 0], [0.038, 0], [0.04, 0.12], [0.03, 0.14]], 9, paint(0xeee4cf, 0.6)); b.lathe([[0.034, 0.14], [0.034, 0.165], [0, 0.17]], 9, polish(0x8a5433)); }); else bottle(b, -0.3 + i * 0.1, y, 0.0, b.rnd.range(0.15, 0.23), pickBy([0x4f7a8a, 0x7a4a22, 0x5f8a5a, 0xa9b8a8], i + v), 0.03); }
    b.box(0, 1.9, 0.15, 0.16, 0.05, 0.01, paint(PAL.red)); b.at(0, 2.02, 0.02, () => { b.box(0, 0, 0, 0.2, 0.2, 0.04, paint(0xf4ecd8)); b.box(0, 0, 0.022, 0.14, 0.045, 0.012, paint(PAL.red)); b.box(0, 0, 0.022, 0.045, 0.14, 0.012, paint(PAL.red)); });
  } },
  operating_table: { variants: 1, build(b) {
    b.box(0, 0.36, 0, 0.3, 0.64, 0.5, iron(0x7f8a88), { bevel: 0.03 }); b.box(0, 0.05, 0, 0.52, 0.1, 0.9, iron(0x6a7472), { bevel: 0.03 }); b.box(0, 0.7, 0.18, 0.7, 0.07, 1.36, leather(0x5a3a2c), { bevel: 0.03 }); b.at(0, 0.75, -0.66, () => b.box(0, 0, 0, 0.6, 0.07, 0.42, leather(0x5a3a2c), { bevel: 0.03 }), 0, 16); b.sheet(12, 6, (u, t) => { const x = (u - 0.5) * 2; return [x * 0.385, 0.747 - 0.2 * Math.pow(Math.abs(x), 7), 0.05 + 0.72 * t]; }, cloth(0xf2ead8), { flip: true }); for (const z of [-0.25, 0.45]) b.box(0, 0.755, z, 0.74, 0.02, 0.05, leather(0x3a2a22), { bevel: 0.006 });
    b.at(0.52, 0, -0.4, () => { b.rod([0, 0, 0], [0, 0.72, 0], 0.02, 0.02, 7, iron(0x8f9a98)); b.cyl(0, 0, 0, 0.12, 0.1, 0.03, 12, iron(0x8f9a98)); b.box(0, 0.73, 0, 0.26, 0.02, 0.34, iron(0xb5bcb8)); for (let i = 0; i < 4; i++) b.rod([-0.08 + i * 0.05, 0.75, -0.1], [-0.08 + i * 0.05, 0.75, 0.08], 0.006, 0.004, 4, iron(0xd5dad6)); });
  } },
  pew: { variants: 2, build(b, v) {
    const c = v ? 0x8f5f3c : 0x7f5234; b.box(0, 0.42, 0.03, 1.84, 0.05, 0.36, polish(c), { bevel: 0.018 }); b.at(0, 0.7, -0.17, () => b.box(0, 0, 0, 1.84, 0.5, 0.045, polish(shade(c, 1.05))), 0, -7); b.box(0, 0.97, -0.205, 1.88, 0.06, 0.09, polish(shade(c, 1.2)), { bevel: 0.02 }); b.box(0, 0.24, -0.1, 1.8, 0.3, 0.03, polish(shade(c, 0.7)));
    for (const s of [1, -1]) b.at(s * 0.93, 0, 0, () => { b.push().rotY(90); b.slab([[-0.22, 0], [0.22, 0], [0.22, 0.12], [0.24, 0.98], [0.2, 1.06], [0.1, 1.02], [0.04, 0.72], [-0.12, 0.64], [-0.22, 0.6], [-0.2, 0.4], [-0.22, 0.12]], 0.06, polish(shade(c, 0.95)), { bevel: 0.016 }); b.pop(); }); b.box(0.35, 0.46, 0.05, 0.13, 0.035, 0.17, leather(0x4a2f2a), { bevel: 0.008 });
  } },
  altar: { variants: 1, build(b) {
    b.box(0, 0.05, 0.0, 1.58, 0.1, 0.68, polish(0x6f4a34)); b.box(0, 0.5, 0, 1.4, 0.84, 0.54, polish(0x8a5c3c)); b.at(0, 0.48, 0.275, () => panel(b, 0, 0, 0, 1.38, 0.76, 0x9a6a46, 3, 1)); b.box(0, 0.94, 0, 1.56, 0.06, 0.66, polish(0xa06f48), { bevel: 0.02 });
    b.sheet(12, 10, (u, t) => { const x = (u - 0.5) * 0.62; const k = t * 1.1; return k < 0.62 ? [x, 0.978, -0.31 + k] : [x, 0.978 - (k - 0.62) - 0.05 * (1 - Math.abs(u * 2 - 1)) * (t > 0.95 ? 1 : 0), 0.335]; }, cloth(0xf6eedb), { flip: true }); b.box(0, 0.72, 0.342, 0.05, 0.22, 0.008, gold, { bevel: 0.002 }); b.box(0, 0.76, 0.342, 0.15, 0.045, 0.008, gold, { bevel: 0.002 });
    b.at(0, 0.98, -0.12, () => { b.lathe([[0, 0], [0.09, 0], [0.03, 0.05], [0.02, 0.1]], 12, gold); b.box(0, 0.34, 0, 0.045, 0.5, 0.035, gold); b.box(0, 0.42, 0, 0.27, 0.045, 0.035, gold); }); for (const s of [1, -1]) { b.at(s * 0.5, 0.97, -0.08, () => { b.lathe([[0, 0], [0.06, 0], [0.02, 0.03], [0.03, 0.12], [0.02, 0.14], [0.045, 0.16], [0, 0.16]], 10, brass); candle(b, 0, 0.16, 0, 0.14); }); } b.at(0.28, 1.0, 0.1, () => { b.box(-0.075, 0, 0, 0.15, 0.03, 0.2, paint(0xf2e6cc), { bevel: 0.006 }); b.box(0.075, 0, 0, 0.15, 0.03, 0.2, paint(0xf2e6cc), { bevel: 0.006 }); }, 8, 14);
  } },
  candelabra: { variants: 2, halo: [{ x: 0, y: 1.42, z: 0, r: 0.6, color: 0xffb755 }], build(b) {
    b.lathe([[0, 0], [0.13, 0], [0.12, 0.02], [0.04, 0.06], [0.025, 0.12], [0.02, 0.5], [0.045, 0.55], [0.02, 0.6], [0.018, 1.05], [0.04, 1.08], [0, 1.1]], 12, brass); const cup = (x: number, y: number, z: number): void => { b.at(x, y, z, () => { b.lathe([[0.008, -0.02], [0.05, 0], [0.05, 0.012], [0, 0.008]], 10, brass); candle(b, 0, 0.01, 0, 0.14); }); };
    cup(0, 1.14, 0); for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.4, x = Math.sin(a), z = Math.cos(a); b.tube([[0, 0.92, 0], [x * 0.11, 0.86, z * 0.11], [x * 0.19, 0.95, z * 0.19], [x * 0.19, 1.05, z * 0.19]], () => 0.011, 6, brass, { steps: 10 }); cup(x * 0.19, 1.07, z * 0.19); }
  } },
  organ: { variants: 1, build(b, _v, d) {
    const c = 0x6f4630; b.box(0, 0.5, -0.06, 1.62, 1.0, 0.56, polish(c), { bevel: 0.02 }); b.at(0, 0.42, 0.225, () => panel(b, 0, 0, 0, 1.5, 0.66, shade(c, 1.15), 4, 1)); b.box(0, 0.86, 0.24, 1.2, 0.06, 0.22, polish(shade(c, 1.1))); flatDecal(b, d, 'keys', -0.27, 0.893, 0.26, 0.54, 0.15); flatDecal(b, d, 'keys', 0.27, 0.893, 0.26, 0.54, 0.15); b.box(0, 1.05, 0.02, 1.7, 0.08, 0.4, polish(shade(c, 1.2))); for (const s of [1, -1]) b.box(s * 0.8, 1.55, -0.1, 0.08, 1.0, 0.3, polish(c));
    for (let i = 0; i < 15; i++) { const x = -0.67 + i * 0.0957, k = Math.abs(i - 7) / 7, h = 1.22 - 0.55 * Math.sin((1 - k) * 1.57) + 0.1; b.at(x, 1.09, 0.02 - 0.05 * k, () => { b.lathe([[0.012, 0], [0.036, 0.1], [0.036, h], [0.028, h], [0.028, h - 0.05]], 10, gold); b.box(0, 0.14, 0.035, 0.035, 0.045, 0.01, paint(0x3a2a1c), { bevel: 0.002 }); }); } b.at(0, 2.06, -0.12, () => b.slab([[-0.86, 0], [0.86, 0], [0.8, 0.12], [0.4, 0.1], [0, 0.3], [-0.4, 0.1], [-0.8, 0.12]], 0.1, polish(shade(c, 1.1))));
  } },
  confessional: { variants: 1, build(b) {
    const c = 0x6a4430; b.box(0, 1.0, -0.06, 1.62, 1.9, 0.62, polish(shade(c, 0.8))); for (const x of [-0.8, -0.27, 0.27, 0.8]) b.box(x, 1.0, 0.27, 0.1, 1.96, 0.12, polish(c)); b.box(0, 2.0, 0, 1.76, 0.1, 0.84, polish(shade(c, 1.2)), { bevel: 0.03 }); for (const x of [-0.535, 0, 0.535]) b.at(x, 2.05, 0.3, () => b.slab([[-0.24, 0], [0.24, 0], [0.2, 0.14], [0, 0.3], [-0.2, 0.14]], 0.06, polish(shade(c, 1.1)))); b.at(0, 2.4, 0.3, () => { b.box(0, 0.06, 0, 0.03, 0.2, 0.03, gold); b.box(0, 0.09, 0, 0.11, 0.03, 0.03, gold); });
    b.at(0, 0.95, 0.27, () => { panel(b, 0, 0, 0, 0.44, 1.74, shade(c, 1.15), 1, 2); for (let i = 0; i < 5; i++) { b.box(0, 0.24 + i * 0.12, 0.012, 0.32, 0.015, 0.02, polish(shade(c, 1.35))); b.box(-0.12 + i * 0.06, 0.45, 0.014, 0.012, 0.6, 0.016, polish(shade(c, 1.35))); } }); for (const s of [1, -1]) b.sheet(20, 6, (u, t) => [s * 0.535 + (u - 0.5) * 0.44, 1.86 - 1.72 * t, 0.26 + 0.025 * Math.sin(u * 26)], cloth(0x7a2a30, 0), { flip: true, tone: (u) => 0.8 + 0.25 * Math.sin(u * 26) });
  } },
  tool_rack: { variants: 3, build(b, v) {
    const c = 0x8a6243; for (let i = 0; i < 3; i++) b.box(0, 0.62 + i * 0.4, -0.06, 0.92, 0.3, 0.035, wood(c, 0.12)); for (const s of [1, -1]) b.box(s * 0.42, 0.8, -0.03, 0.07, 1.6, 0.07, wood(shade(c, 0.75)), { grain: 'y' }); b.box(0, 0.34, 0.0, 0.96, 0.05, 0.22, wood(shade(c, 1.1)));
    const h = wood(0xb07c4e, 0.05), m = iron(0x857d75); const hammer = (x: number, y: number): void => { b.rod([x, y, 0], [x, y - 0.32, 0.01], 0.014, 0.017, 6, h); b.box(x, y + 0.01, 0, 0.13, 0.06, 0.055, m); }; const saw = (x: number, y: number): void => { b.at(x, y, 0, () => { b.slab([[-0.03, 0.04], [0.32, 0.03], [0.34, -0.03], [-0.03, -0.07]], 0.008, m, { bevel: 0.002 }); b.box(-0.07, -0.02, 0, 0.1, 0.12, 0.03, h); }, 0, 0, -14); }; const shoe = (x: number, y: number): void => b.tube([[x - 0.05, y - 0.09, 0], [x - 0.065, y, 0], [x, y + 0.07, 0], [x + 0.065, y, 0], [x + 0.05, y - 0.09, 0]], () => 0.014, 6, iron(0x6a5a50), { flat: 0.6 });
    hammer(-0.3, 1.42); hammer(-0.12 + v * 0.04, 1.42); shoe(0.12, 1.44); shoe(0.3, 1.44); saw(-0.24, 0.98); shoe(0.3, 0.98); b.at(0.13, 1.0, 0.0, () => { b.rod([-0.03, 0.1, 0], [0.03, -0.18, 0.01], 0.009, 0.009, 5, m); b.rod([0.03, 0.1, 0], [-0.03, -0.18, 0.01], 0.009, 0.009, 5, m); }); b.box(-0.22, 0.42, 0.02, 0.3, 0.13, 0.16, wood(0x9c6b45)); b.at(0.22, 0.365, 0.02, () => { b.lathe([[0, 0], [0.07, 0], [0.075, 0.12], [0.06, 0.12], [0.06, 0.03], [0, 0.03]], 12, m); }); b.at(0.44, 0, 0.1, () => { b.rod([0, 0, 0], [-0.02, 1.0, -0.06], 0.017, 0.016, 6, h); b.box(-0.02, 0.97, -0.06, 0.3, 0.05, 0.035, m, { tx: 1.02 }); });
  } },
  kitchen_table: { variants: 2, build(b, v) {
    const c = v ? 0xa5794f : 0x94674a; for (const x of [-0.7, 0.7]) for (const z of [-0.3, 0.3]) b.box(x, 0.35, z, 0.09, 0.7, 0.09, wood(shade(c, 0.85)), { grain: 'y' }); for (let i = 0; i < 4; i++) b.box(0, 0.73, -0.285 + i * 0.19, 1.58, 0.06, 0.184, wood(c, 0.1)); b.box(0, 0.25, 0, 1.4, 0.04, 0.6, wood(shade(c, 0.9))); b.at(-0.3, 0.27, 0.05, () => b.lathe([[0, 0], [0.13, 0], [0.15, 0.2], [0.16, 0.2], [0.16, 0.22], [0, 0.23]], 14, iron(0x5a5450)));
    b.box(-0.35, 0.775, 0.08, 0.36, 0.03, 0.24, wood(0xc79a66)); b.ball(-0.4, 0.83, 0.08, 0.1, 0.055, 0.06, paint(0xc08a4c, 0.2), 10); b.box(-0.22, 0.798, 0.06, 0.2, 0.008, 0.035, iron(0xc5c5c0), { bevel: 0.002 }); for (const [x, z, k] of [[0.1, 0.1, 0xc8452f], [0.18, 0.02, 0xc8452f], [0.05, -0.02, 0x86a04a]] as const) b.ball(x, 0.8, z, 0.045, 0.042, 0.045, paint(k, 0.5), 9); b.at(0.5, 0.76, -0.05, () => b.lathe([[0, 0], [0.09, 0], [0.13, 0.09], [0.12, 0.09], [0.08, 0.02], [0, 0.02]], 14, paint(0xe2ccb0, 0.5))); bottle(b, 0.28, 0.76, -0.18, 0.24, 0x5f8a5a); bottle(b, 0.38, 0.76, -0.2, 0.2, 0xb8894a);
  } },
  ticket_booth: { variants: 1, build(b, _v, d) {
    const c = 0x5f7a68; b.box(0, 0.5, 0, 1.66, 1.0, 0.62, polish(shade(c, 0.9))); b.at(0, 0.5, 0.315, () => panel(b, 0, 0, 0, 1.64, 0.92, c, 4, 1)); b.box(0, 1.02, 0.04, 1.74, 0.06, 0.76, polish(0x8a5c3c), { bevel: 0.02 }); for (const x of [-0.8, -0.3, 0.3, 0.8]) b.box(x, 1.55, 0.25, 0.08, 1.02, 0.09, polish(c)); for (const x of [-0.8, 0.8]) b.box(x, 1.55, -0.26, 0.08, 1.02, 0.09, polish(c)); b.box(0, 2.1, 0, 1.8, 0.12, 0.76, polish(shade(c, 1.1)), { bevel: 0.03 });
    for (let i = 0; i < 6; i++) b.rod([-0.24 + i * 0.096, i === 0 || i === 5 ? 1.05 : 1.3, 0.25], [-0.24 + i * 0.096, 2.04, 0.25], 0.009, 0.009, 5, brass); b.box(0, 1.3, 0.25, 0.54, 0.02, 0.02, brass); for (const s of [1, -1]) b.box(s * 0.55, 1.56, 0.24, 0.42, 0.98, 0.015, surf(0xb9cfc8, TEX.flat, { spec: 1, gloss: 0.9 })); b.box(0, 2.1, 0.385, 1.2, 0.09, 0.012, paint(0x3a2a20)); for (let i = 0; i < 4; i++) b.box(0.45 + i * 0.012, 1.075 + i * 0.006, 0.2, 0.12, 0.005, 0.07, paint(0xe9c98a)); picture(b, d, 'icon6', 0, 1.86, 0.27, 0.26, 0.26);
  } },
  clock: { variants: 2, build(b, v, d) {
    const c = v ? 0x7a4c34 : 0x8f5a38; b.box(0, 0.14, 0, 0.42, 0.28, 0.32, polish(c), { bevel: 0.02 }); b.box(0, 0.85, -0.01, 0.3, 1.16, 0.24, polish(shade(c, 0.95))); b.box(0, 0.85, 0.115, 0.2, 0.96, 0.01, surf(0x2a1c14, TEX.flat, { spec: 0.9, gloss: 0.8 })); b.rod([0.02, 1.3, 0.122], [0.05, 0.75, 0.122], 0.006, 0.006, 4, brass); b.at(0.055, 0.66, 0.123, () => { b.push().rotX(90); b.cyl(0, 0, 0, 0.055, 0.055, 0.012, 14, brass); b.pop(); }); b.box(0, 1.65, 0, 0.42, 0.44, 0.32, polish(c), { bevel: 0.02 }); picture(b, d, 'clock', 0, 1.65, 0.163, 0.35, 0.35); b.at(0, 1.87, 0.02, () => b.slab([[-0.23, 0], [0.23, 0], [0.21, 0.06], [0.08, 0.1], [0, 0.2], [-0.08, 0.1], [-0.21, 0.06]], 0.26, polish(shade(c, 1.1)))); b.ball(0, 2.1, 0.02, 0.03, 0.04, 0.03, brass, 8);
  } },
  chandelier: { variants: 2, layer: 'overhead', motion: 'sway', halo: [{ x: 0, y: 2.1, z: 0, r: 1.0, color: 0xffb755 }], build(b) {
    b.rod([0, 2.6, 0], [0, 2.2, 0], 0.012, 0.012, 5, iron()); b.push().move(0, 1.98, 0).rotX(90); wheelFlat(b); b.pop(); for (let i = 0; i < 6; i++) { const a = i * 1.047; b.at(Math.sin(a) * 0.36, 2.0, Math.cos(a) * 0.36, () => { b.lathe([[0, 0], [0.035, 0.005], [0.04, 0.02], [0, 0.02]], 9, brass); candle(b, 0, 0.02, 0, 0.09); }); if (i % 2 === 0) b.rod([Math.sin(a) * 0.34, 2.0, Math.cos(a) * 0.34], [0, 2.35, 0], 0.007, 0.007, 4, iron()); }
  } },
  painting: { variants: 6, build(b, v, d) {
    const w = v % 6 === 3 || v % 6 === 5 ? 0.5 : 0.78, h = w === 0.5 ? 0.62 : 0.56, f = v % 2 ? polish(0x6f4230) : gold; b.at(0, 1.55, 0, () => { b.box(0, 0, 0, w, h, 0.02, paint(0x2a1c14)); picture(b, d, `painting${v % 6}`, 0, 0, 0.012, w - 0.08, h - 0.08); for (const s of [1, -1]) { b.box(0, (s * h) / 2, 0.012, w + 0.07, 0.065, 0.045, f, { bevel: 0.016 }); b.box((s * w) / 2, 0, 0.012, 0.065, h + 0.07, 0.045, f, { bevel: 0.016 }); } }, 0, 0, [1, -2, 0, 1.5, -1, 2][v % 6]);
  } },
  /** Variant 0 climbs from the ground floor; variant 1 is the railed stairwell upstairs. Steps run along +z -> -z. */
  stairs: { variants: 2, build(b, v) {
    const c = 0x8a5a3a, H = 2.6, L = 2.9, w = 0.9, n = 10;
    if (v === 0) { // front (low end) at +z
      for (let i = 0; i < n; i++) { const z = L / 2 - ((i + 0.5) / n) * L, y = ((i + 1) / n) * (H - 0.05); b.box(0, y, z, w, 0.05, L / n + 0.05, polish(shade(c, 1.1)), { bevel: 0.014, grain: 'x' }); b.box(0, y - H / n / 2, z + L / n / 2 - 0.01, w - 0.06, H / n, 0.03, wood(shade(c, 0.72))); }
      for (const s of [1, -1]) { b.push().move(s * (w / 2 - 0.02), 0, 0).rotY(90); b.slab([[-L / 2, 0], [-L / 2, 0.24], [L / 2, H], [L / 2, H - 0.42], [-L / 2 + 0.24, 0]], 0.05, wood(shade(c, 0.85)), { bevel: 0.012 }); b.pop(); }
      for (const s of [1, -1]) { b.push().move(s * (w / 2 - 0.05), 0, 0).rotY(90); b.slab([[-L / 2 + 0.24, 0], [L / 2 - 0.02, 0], [L / 2 - 0.02, H - 0.42]], 0.03, wood(shade(c, 0.62)), { bevel: 0.004 }); b.pop(); for (let i = 1; i < 6; i++) { const z = L / 2 - 0.24 - i * 0.44, y = (L / 2 - 0.24 - z) * ((H - 0.42) / (L - 0.24)); b.box(s * (w / 2 - 0.028), y / 2, z, 0.012, y - 0.02, 0.03, wood(shade(c, 0.4)), { bevel: 0.002 }); } } b.box(0, (H - 0.42) / 2, -L / 2 + 0.03, w - 0.1, H - 0.42, 0.03, wood(shade(c, 0.6))); for (const s of [1, -1]) { b.box(s * (w / 2 - 0.03), 0.5, L / 2 - 0.05, 0.1, 1.0, 0.1, polish(shade(c, 0.9)), { grain: 'y' }); b.ball(s * (w / 2 - 0.03), 1.05, L / 2 - 0.05, 0.06, 0.06, 0.06, polish(c), 10); b.beam([s * (w / 2 - 0.03), 0.92, L / 2 - 0.05], [s * (w / 2 - 0.03), H + 0.62, -L / 2 + 0.25], 0.06, 0.06, polish(shade(c, 1.15)), 0.018); for (let i = 1; i < n - 1; i++) { const z = L / 2 - ((i + 0.5) / n) * L, y = ((i + 1) / n) * (H - 0.05); b.rod([s * (w / 2 - 0.03), y, z], [s * (w / 2 - 0.03), y + 0.7, z], 0.016, 0.016, 6, polish(c)); } }
    } else {
      b.box(0, 0.006, 0, w - 0.06, 0.012, L - 0.08, paint(0x120c0a)); for (let i = 0; i < 6; i++) b.box(0, 0.014 - i * 0.0008, L / 2 - 2.55 + i * 0.27, w - 0.1, 0.006, 0.22 - i * 0.012, wood(shade(c, 0.95 - i * 0.15)), { bevel: 0.002 });
      const rail = (a: V3, e: V3, k: number): void => { b.beam([a[0], 0.86, a[2]], [e[0], 0.86, e[2]], 0.07, 0.06, polish(shade(c, 1.15)), 0.018); b.beam([a[0], 0.05, a[2]], [e[0], 0.05, e[2]], 0.05, 0.05, polish(c)); for (let i = 1; i < k; i++) { const t = i / k; b.rod([a[0] + (e[0] - a[0]) * t, 0.05, a[2] + (e[2] - a[2]) * t], [a[0] + (e[0] - a[0]) * t, 0.85, a[2] + (e[2] - a[2]) * t], 0.017, 0.017, 6, polish(c)); } };
      const x = w / 2 - 0.02, z0 = L / 2 - 0.03, z1 = -L / 2 + 0.05; rail([x, 0, z0], [x, 0, z1], 13); rail([-x, 0, z0], [-x, 0, z1], 13); rail([-x, 0, z0], [x, 0, z0], 4); for (const px of [x, -x]) for (const pz of [z0, z1]) { b.box(px, 0.48, pz, 0.09, 0.96, 0.09, polish(shade(c, 0.9)), { grain: 'y' }); b.ball(px, 1.0, pz, 0.055, 0.055, 0.055, polish(c), 9); }
    }
  } },
};
const h0 = 0.86;
function chipsGold(b: Builder, x: number, y: number, z: number, n: number): void { for (let i = 0; i < n; i++) b.cyl(x, y + i * 0.011, z, 0.022, 0.022, 0.0095, 10, gold, 0.002); }
function wheel2(b: Builder, r: number): void { b.push().rotX(90); b.cyl(0, -0.012, 0, r, r, 0.024, 12, iron(0x4a4440)); b.pop(); }
function wheelFlat(b: Builder): void {
  const s = wood(0x7a5540); b.push().rotX(90); b.lathe([[0.32, -0.03], [0.4, -0.03], [0.4, 0.03], [0.32, 0.03], [0.32, -0.03]], 26, s); b.lathe([[0.4, -0.035], [0.412, -0.03], [0.412, 0.03], [0.4, 0.035]], 26, iron()); b.cyl(0, -0.05, 0, 0.07, 0.07, 0.1, 10, s); b.pop();
  for (let i = 0; i < 6; i++) { const a = i * 1.047 + 0.52; b.rod([Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0], [Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0], 0.02, 0.017, 6, s); }
}
