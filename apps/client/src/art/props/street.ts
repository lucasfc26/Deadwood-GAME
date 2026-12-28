import { surf, type Builder, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { PAL, mix, pickBy, shade } from '../materials/palette';
import {
  barrel, bottle, boulder, brass, cloth, crate, decal, flower, glassy, gold, iron, lanternBody, leather, paint, picture, post, ring, rope, sackBody, staves, stone, tuft, wheel, wood, BOTTLES,
} from './kit';
import type { PropBook } from './types';

const WOODS = [PAL.wood, 0x9c6b45, 0x7d5238, 0xa87a50] as const;
const straw = surf(PAL.straw, TEX.hay, { spec: 0.05, jit: 0.08 });

function benchBody(b: Builder, w: number, c: number, arms = true): void {
  for (let i = 0; i < 3; i++) b.box(0, 0.4, 0.12 - i * 0.125, w, 0.045, 0.112, wood(c), { bevel: 0.012 });
  for (let i = 0; i < 2; i++) b.at(0, 0.6 + i * 0.16, -0.2 - i * 0.028, () => b.box(0, 0, 0, w, 0.125, 0.035, wood(shade(c, 1.05)), { bevel: 0.012 }), 0, -10);
  for (const s of [1, -1]) {
    const x = s * (w / 2 - 0.09);
    b.beam([x, 0, 0.15], [x, 0.4, 0.13], 0.06, 0.07, wood(shade(c, 0.8))); b.beam([x, 0, -0.17], [x, 0.86, -0.25], 0.06, 0.07, wood(shade(c, 0.8)));
    if (arms) { b.beam([x, 0.4, 0.14], [x, 0.6, 0.14], 0.045, 0.045, wood(shade(c, 0.8))); b.box(x, 0.61, -0.03, 0.08, 0.04, 0.4, wood(c)); }
    b.box(x, 0.15, -0.01, 0.045, 0.05, 0.3, wood(shade(c, 0.75)));
  }
}

function horse(b: Builder, v: number): void {
  const coat = pickBy([0x8b5a37, 0x5a4034, 0xc79a66, 0xd9cbb4, 0x3f342f], v), mane = pickBy([0x2f221b, 0x221a17, 0x5e402a, 0x8f8272, 0x1d1815], v), sock = pickBy([0xe8dcc6, coat, 0xe8dcc6, 0xb9a88e, 0xe8dcc6], v);
  const s = surf(coat, TEX.skin, { spec: 0.3, gloss: 0.42 }), dark = surf(mane, TEX.hair, { spec: 0.25, gloss: 0.4 }), hoof = paint(0x3a2e27, 0.3);
  // barrel and rump
  b.sheet(18, 14, (u, t) => {
    const a = u * 6.2832, z = -0.62 + 1.12 * t, e = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t * 2 - 1), 3.2)));
    const w = 0.235 * e * (1 + 0.1 * Math.cos((t - 0.12) * 7)), h = 0.255 * e * (1 + 0.08 * Math.cos((t - 0.1) * 7));
    return [Math.sin(a) * w, 0.86 + 0.035 * Math.cos(t * 6.28) + Math.cos(a) * h * (Math.cos(a) < 0 ? 1.06 : 0.92), z];
  }, s, { closed: true, uv: [1, 1], tone: (u) => 0.82 + 0.2 * (0.5 + 0.5 * Math.cos(u * 6.2832)) });
  // neck and head, looking slightly to one side
  const nk: V3[] = [[0, 0.92, 0.3], [0, 1.12, 0.5], [0.02, 1.36, 0.66], [0.03, 1.45, 0.7]];
  b.tube(nk, (t) => 0.215 - 0.1 * t, 14, s, { steps: 10, flat: 0.72 });
  b.at(0.03, 1.47, 0.7, () => {
    b.sheet(14, 12, (u, t) => {
      const a = u * 6.2832, r = (0.125 - 0.055 * Math.sin(Math.min(1, t * 1.35) * 1.57) + (t > 0.75 ? 0.018 : 0)) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.86) / 0.14), 2))) * Math.min(1, 0.35 + t * 5);
      return [Math.sin(a) * r * 0.82, Math.cos(a) * r * 1.12, -0.09 + 0.46 * t];
    }, s, { closed: true });
    if (v % 2 === 0) b.box(0, 0.085, 0.13, 0.035, 0.02, 0.24, paint(0xefe4d0), { bevel: 0.008 });
    for (const k of [1, -1]) {
      b.ball(k * 0.082, 0.045, 0.06, 0.018, 0.022, 0.024, paint(0x1c1512, 0.8, 0.9), 8); b.ball(k * 0.034, -0.005, 0.352, 0.011, 0.014, 0.012, paint(0x2d211b), 6);
      b.at(k * 0.055, 0.1, -0.04, () => b.cyl(0, 0, 0, 0.034, 0.006, 0.12, 8, s), 0, -10, -k * 12);
      b.rod([k * 0.094, 0.05, -0.02], [k * 0.07, -0.03, 0.28], 0.009, 0.009, 5, leather(0x4a2f22));
    }
    b.push().move(0, 0, 0.24).rotX(90); b.lathe([[0.083, -0.012], [0.09, -0.012], [0.09, 0.012], [0.083, 0.012]], 14, leather(0x4a2f22), { sx: 0.82, sz: 1.1 }); b.pop();
  }, 14, 38);
  // mane, forelock, tail
  for (let i = 0; i < 9; i++) { const t = i / 8, y = 1.05 + 0.5 * t, z = 0.32 + 0.31 * t; b.tube([[0, y + 0.05, z], [0.07, y + 0.05, z - 0.03], [0.13, y - 0.08, z - 0.02], [0.13, y - 0.19, z]], (q) => 0.046 * (1 - q * 0.8), 7, dark, { steps: 7 }); }
  b.tube([[0.02, 1.62, 0.66], [0.05, 1.62, 0.76], [0.05, 1.54, 0.85]], (q) => 0.034 * (1 - q * 0.85), 7, dark, { steps: 6 });
  b.tube([[0, 1.02, -0.6], [0.02, 1.0, -0.72], [0.06, 0.7, -0.77], [0.04, 0.38, -0.72]], (q) => 0.028 + 0.055 * Math.sin(Math.min(1, q * 1.15) * 3), 10, dark, { steps: 12 });
  // legs with a resting hind hoof
  for (const [x, z, f, r] of [[0.13, 0.36, 0.02, 0], [-0.13, 0.33, -0.03, 0], [0.14, -0.45, 0.02, 0], [-0.14, -0.4, 0.07, 1]] as const) {
    const hind = z < 0;
    b.tube([[x * 0.9, 0.85, z], [x, 0.62, z + (hind ? 0.03 : 0)], [x, 0.36, z - (hind ? 0.05 : -0.01) + f * 0.5], [x, 0.12 + r * 0.03, z + f]], (t) => (hind ? 0.125 : 0.105) * (1 - t) + 0.044 * t + 0.012 * Math.sin(t * 9.4), 10, s, { steps: 12 });
    b.rod([x, 0.2, z + f * 0.8], [x, 0.09, z + f], 0.053, 0.062, 10, surf(sock, TEX.skin, { spec: 0.2 }));
    b.cyl(x, 0, z + f + 0.01, 0.078, 0.06, 0.1, 10, hoof);
  }
  // saddle, blanket and bedroll
  const bl = pickBy([0x8d3832, 0x54705f, 0x4d6180, 0xb5643a, 0xc2a05c], v);
  b.sheet(16, 4, (u, t) => { const a = (u - 0.5) * 3.5; return [Math.sin(a) * 0.262, 0.875 + Math.cos(a) * 0.262, -0.25 + 0.42 * t]; }, surf(bl, TEX.stripes, { spec: 0.04 }), { flip: true, uv: [1, 1] });
  b.sheet(14, 8, (u, t) => { const a = (u - 0.5) * 2.3, q = t * 2 - 1; return [Math.sin(a) * 0.285, 0.872 + Math.cos(a) * 0.285 + 0.075 * q * q * Math.exp(-a * a * 2.5), -0.2 + 0.33 * t]; }, leather(0x7a4a2c), { flip: true, uv: [1, 0.5] });
  b.cyl(0, 1.17, 0.12, 0.028, 0.02, 0.07, 8, leather(0x4a2f22)); b.ball(0, 1.25, 0.12, 0.034, 0.02, 0.034, leather(0x4a2f22), 8);
  for (const k of [1, -1]) { b.beam([k * 0.272, 0.92, -0.02], [k * 0.29, 0.62, 0], 0.05, 0.016, leather(0x5a3826)); b.at(k * 0.295, 0.55, 0, () => ring(b, 0.055, 0.012, iron(0x6d6660), 12, 5), 90, 90); }
  b.push().move(0, 1.16, -0.33).rotZ(90); b.cyl(0, -0.25, 0, 0.085, 0.085, 0.5, 12, surf(mix(bl, PAL.paper, 0.55), TEX.stripes)); for (const y of [-0.14, 0.14]) b.at(0, y, 0, () => b.lathe([[0.086, -0.015], [0.093, 0], [0.086, 0.015]], 12, leather(0x4a2f22))); b.pop();
}

export const STREET: PropBook = {
  barrel: { variants: 5, build(b, v) { barrel(b, 0.29, 0.72, pickBy([0x9a6a42, 0x86593a, 0xa97b4e, 0x74503a, 0x8f6a4a], v), { open: v === 3 ? PAL.water : undefined, band: v === 2 ? 0x8c5a38 : 0x5a4a40 }); } },
  crate: { variants: 5, build(b, v, d) {
    const h = v % 2 ? 0.6 : 0.68, c = pickBy([0xb07c4e, 0x9c6b45, 0xbf8f5e, 0x8f6644, 0xa9804f], v);
    b.push().rotY(b.rnd.j(5)); crate(b, 0.7, h, 0.7, c); picture(b, d, `stencil${v}`, 0, h * 0.52, 0.375, 0.42, 0.24);
    b.at(0.375, h * 0.52, 0, () => picture(b, d, `stencil${v}`, 0, 0, 0, 0.42, 0.24), 90); b.pop();
  } },
  crate_stack: { variants: 4, build(b, v, d) {
    const c = pickBy([0xa9784c, 0x94673f, 0xb98a5a, 0x8b6446], v);
    crate(b, 0.78, 0.64, 0.78, c); picture(b, d, `stencil${(v + 1) % 6}`, 0, 0.33, 0.415, 0.46, 0.26); b.at(0.415, 0.33, 0, () => picture(b, d, `stencil${(v + 1) % 6}`, 0, 0, 0, 0.46, 0.26), 90);
    b.at(-0.04, 0.66, 0.01, () => { crate(b, 0.62, 0.52, 0.62, shade(c, 1.1)); picture(b, d, `stencil${(v + 3) % 6}`, 0, 0.27, 0.335, 0.4, 0.22); }, v % 2 ? 9 : -8);
    if (v % 2) b.at(0.05, 1.2, 0.03, () => crate(b, 0.36, 0.3, 0.36, shade(c, 0.95)), 24); else b.at(0, 1.21, 0, () => sackBody(b, 0, 0, 0, 0.22, 0.34, 0xd2b487, 6));
  } },
  hay: { variants: 3, build(b, v) {
    const bale = (x: number, y: number, z: number, w: number, h: number, d: number, ry: number): void => { b.at(x, y, z, () => {
      b.box(0, h / 2, 0, w, h, d, straw, { bevel: 0.05 });
      for (const k of [-1, 1]) { b.box(k * w * 0.24, h / 2, 0, 0.022, h + 0.012, d + 0.012, surf(0x9b7440, TEX.hair), { bevel: 0.006 }); }
      for (let i = 0; i < 26; i++) { const f = b.rnd.int(0, 2), a = b.rnd.j(w * 0.48), q = b.rnd.j(0.45); const p: V3 = f === 0 ? [a, h, q * d] : f === 1 ? [a, h * (0.5 + q), d / 2] : [w / 2, h * (0.5 + q), a * (d / w)]; b.rod(p, [p[0] + b.rnd.j(0.07) + (f === 2 ? 0.04 : 0), p[1] + b.rnd.range(-0.02, 0.05), p[2] + b.rnd.j(0.07) + (f === 1 ? 0.04 : 0)], 0.006, 0.003, 3, paint(0xe6c56e, 0.05)); }
    }, ry); };
    bale(0, 0, 0, 0.84, 0.44, 0.66, b.rnd.j(4)); if (v !== 1) bale(0.02, 0.44, -0.02, 0.76, 0.4, 0.58, v ? 12 : -8);
    if (v === 1) { b.rod([0.1, 0.4, 0.1], [0.34, 1.25, -0.2], 0.018, 0.016, 6, wood(0xa87a50)); for (const k of [-1, 0, 1]) b.rod([0.1 + k * 0.05, 0.46, 0.1], [0.06 + k * 0.06, 0.28, 0.16], 0.008, 0.005, 5, iron(0x7a756f)); }
    for (let i = 0; i < 14; i++) { const a = i * 0.45, r = b.rnd.range(0.4, 0.5); b.rod([Math.sin(a) * r, 0.01, Math.cos(a) * r * 0.85], [Math.sin(a + 0.3) * (r + 0.05), 0.015, Math.cos(a + 0.3) * r * 0.9], 0.007, 0.004, 3, paint(0xe0bd66, 0.05)); }
  } },
  sack: { variants: 4, build(b, v) {
    const c = pickBy([0xcfb083, 0xbd9a6c, 0xd8c09a, 0xb39671], v);
    sackBody(b, -0.08, 0, -0.04, 0.2, 0.5, c, 4); sackBody(b, 0.15, 0, 0.1, 0.165, 0.38, shade(c, 1.06), -9);
    if (v % 2) b.at(0.02, 0.09, 0.2, () => sackBody(b, 0, 0, 0, 0.14, 0.34, shade(c, 0.93)), 20, 70);
  } },
  trough: { variants: 2, build(b, v) {
    const c = pickBy([0x8a6243, 0x7a5a48], v);
    b.box(0, 0.12, 0, 1.4, 0.05, 0.4, wood(shade(c, 0.7)));
    for (const s of [1, -1]) { b.at(0, 0.3, s * 0.215, () => b.box(0, 0, 0, 1.52, 0.36, 0.055, wood(c), { bevel: 0.015 }), 0, s * 9); b.at(s * 0.73, 0.28, 0, () => b.box(0, 0, 0, 0.055, 0.36, 0.42, wood(shade(c, 0.9)), { tz: 1.16 })); b.box(s * 0.58, 0.08, 0, 0.09, 0.16, 0.5, wood(shade(c, 0.72))); }
    b.box(0, 0.4, 0, 1.4, 0.012, 0.42, glassy(0x5f97a0), { bevel: 0.004 });
    for (const x of [-0.45, 0.3]) b.at(x, 0.409, 0.02, () => ring(b, 0.07, 0.006, paint(0xbfdcd8, 0.6), 14, 4, 0.4));
    for (const s of [-0.6, 0.6]) b.box(s, 0.3, 0, 0.035, 0.38, 0.52, iron(0x5a4a40), { bevel: 0.008 });
  } },
  hitching_post: { variants: 2, build(b, v) {
    const c = pickBy([0x8a6243, 0x9a7350], v);
    for (const s of [-1, 1]) { post(b, s * 0.68, 0, 0.86, 0.12, c); b.box(s * 0.68, 0.89, 0, 0.15, 0.05, 0.15, wood(shade(c, 1.1)), { bevel: 0.015 }); }
    b.beam([-0.86, 0.68, 0], [0.86, 0.7, 0], 0.085, 0.085, wood(shade(c, 1.08)), 0.02);
    rope(b, [[0.2, 0.75, 0.05], [0.22, 0.6, 0.07], [0.3, 0.42, 0.06], [0.36, 0.6, 0.06], [0.33, 0.75, 0.05]]); b.at(0.2, 0.69, 0, () => ring(b, 0.055, 0.014, surf(0xc7a673, TEX.hair), 12, 5), 0, 0, 90);
    b.at(-0.35, 0.6, 0.05, () => ring(b, 0.045, 0.009, iron(), 12, 5), 0, 90);
  } },
  fence: { variants: 4, build(b, v) {
    const c = pickBy([0x9c7a58, 0x8b6a4c, 0xa88765, 0x937252], v);
    post(b, -0.36, 0, 0.78, 0.095, shade(c, 0.88)); if (v !== 2) post(b, 0.36, 0, 0.74, 0.09, shade(c, 0.9));
    const y = [0.25 + b.rnd.j(0.03), 0.56 + b.rnd.j(0.03)];
    b.beam([-0.52, y[0]! + b.rnd.j(0.03), 0.055], [0.52, y[0]! + b.rnd.j(0.03), 0.055], 0.04, 0.105, wood(c), 0.012);
    if (v === 3) { b.beam([-0.52, y[1]!, 0.055], [0.1, y[1]! - 0.02, 0.055], 0.04, 0.1, wood(shade(c, 1.05)), 0.012); b.beam([0.5, y[1]!, 0.055], [0.18, y[1]! - 0.22, 0.09], 0.04, 0.09, wood(c), 0.012); }
    else b.beam([-0.52, y[1]! + b.rnd.j(0.02), 0.055], [0.52, y[1]! + b.rnd.j(0.02), 0.055], 0.04, 0.105, wood(shade(c, 1.05)), 0.012);
    if (v === 1) tuft(b, 0.1, 0, 0.1, 0.2, 0x9a9452, 6); if (v === 2) { post(b, 0.36, 0, 0.7, 0.085, c); boulder(b, -0.2, 0.02, 0.12, 0.09, 0.07, 0.08, 0xa98262, b.rnd, 10); }
  } },
  /** Variant 4 is a mailbox: residences hang their post on it. */
  fence_post: { variants: 5, build(b, v, d) {
    const c = pickBy([0x8b6a4c, 0x7d6048, 0x97775a, 0x8b6a4c, 0x7d5238], v);
    if (v !== 4) { post(b, 0, 0, 0.92, 0.13, c); b.at(0, 0.92, 0, () => b.box(0, 0.03, 0, 0.17, 0.07, 0.17, wood(shade(c, 1.1)), { tx: 0.4, tz: 0.4, bevel: 0.012 })); return; }
    post(b, 0, 0, 0.72, 0.09, c); b.beam([0, 0.52, 0], [0, 0.7, 0.13], 0.05, 0.05, wood(c));
    b.at(0, 0.74, 0.02, () => {
      const m = surf(0x5d7184, TEX.metal, { spec: 0.4, gloss: 0.5 });
      b.box(0, 0.01, 0, 0.2, 0.03, 0.36, wood(shade(c, 1.1)));
      b.sheet(14, 1, (u, t) => { const a = (u - 0.5) * Math.PI; return [Math.sin(a) * 0.09, 0.1 + Math.max(0, Math.cos(a)) * 0.09, -0.16 + 0.32 * t]; }, m, { flip: true });
      for (const s of [1, -1]) { b.quad([s * 0.09, 0.02, -s * -0.16], [s * 0.09, 0.02, -s * 0.16], [s * 0.09, 0.1, -s * 0.16], [s * 0.09, 0.1, s * 0.16], m); }
      b.slab([[-0.09, 0.02], [0.09, 0.02], [0.09, 0.1], [0.064, 0.164], [0, 0.19], [-0.064, 0.164], [-0.09, 0.1]], 0.02, surf(0x4d5f70, TEX.metal, { spec: 0.4 })); b.at(0, 0, 0.16, () => b.slab([[-0.092, 0.02], [0.092, 0.02], [0.092, 0.1], [0.066, 0.166], [0, 0.193], [-0.066, 0.166], [-0.092, 0.1]], 0.025, surf(0x6c8296, TEX.metal, { spec: 0.4 })));
      b.ball(0, 0.13, 0.18, 0.013, 0.013, 0.013, brass, 6); b.box(0.105, 0.16, 0.04, 0.012, 0.13, 0.03, paint(PAL.red)); b.box(0.105, 0.21, 0.08, 0.012, 0.055, 0.1, paint(PAL.red));
    });
    void d;
  } },
  lamp_post: { variants: 2, halo: [{ x: 0.0, y: 2.3, z: 0.3, r: 0.95, color: 0xffb755 }], build(b, v) {
    const c = v ? 0x7d5a42 : 0x6e4c38;
    b.box(0, 0.08, 0, 0.26, 0.16, 0.26, stone(0x9c8c7a), { bevel: 0.03 }); post(b, 0, -0.03, 2.62, 0.115, c, 0.1);
    b.beam([0, 2.6, -0.1], [0, 2.6, 0.42], 0.06, 0.07, wood(shade(c, 1.1)), 0.014); b.beam([0, 2.28, 0], [0, 2.56, 0.26], 0.045, 0.045, wood(c), 0.01); b.box(0, 2.74, -0.03, 0.16, 0.05, 0.16, wood(shade(c, 1.15)), { tx: 0.5, tz: 0.5 });
    b.at(0, 2.5, 0.3, () => ring(b, 0.03, 0.007, iron(), 10, 5), 0, 0, 90); b.at(0, 2.14, 0.3, () => { lanternBody(b, 1.12); });
    if (v) b.at(0, 1.5, 0.075, () => { b.box(0, 0, 0, 0.3, 0.36, 0.012, paint(0xe6cd98), { bevel: 0.003 }); b.box(0, 0.06, 0.008, 0.2, 0.12, 0.006, paint(0x7a5b40)); }, 0, 0, 3);
  } },
  lantern: { variants: 1, halo: [{ x: 0, y: 1.8, z: 0.2, r: 0.8, color: 0xffb755 }], build(b, v) {
    if (v === 1) { b.box(0, 0.03, -0.06, 0.3, 0.06, 0.3, wood(0x5f4030), { bevel: 0.015 }); b.box(0, 1.06, -0.06, 0.075, 2.12, 0.075, wood(0x7a5238), { grain: 'y', bevel: 0.014 }); } // on its own post, where the wall behind is cut low
    b.box(0, 2.02, -0.06, 0.13, 0.22, 0.035, iron(0x3b332e), { bevel: 0.01 }); b.beam([0, 2.09, -0.06], [0, 2.11, 0.14], 0.022, 0.028, iron(0x3b332e)); b.beam([0, 1.97, -0.05], [0, 2.09, 0.08], 0.016, 0.018, iron(0x3b332e));
    b.at(0, 1.7, 0.12, () => lanternBody(b, 1.15));
  } },
  bench: { variants: 3, build(b, v) { benchBody(b, 1.4, pickBy([0x9a6a42, 0x6f7f78, 0x8d5a3c], v)); } },
  well: { variants: 2, build(b, v) {
    const c = v ? 0xb39c82 : 0xa58f78;
    for (let r = 0; r < 4; r++) for (let i = 0; i < 11; i++) { const a = ((i + (r % 2) * 0.5) / 11) * 6.2832, R = 0.56; b.at(Math.sin(a) * R, 0.09 + r * 0.155, Math.cos(a) * R, () => b.box(0, 0, 0, 0.32 + b.rnd.j(0.015), 0.145, 0.2 + b.rnd.j(0.03), stone(shade(c, b.rnd.range(0.86, 1.08))), { bevel: 0.035 }), (a * 180) / Math.PI); }
    b.cyl(0, 0.05, 0, 0.5, 0.5, 0.42, 20, surf(0x2f4a50, TEX.flat, { spec: 0.9, gloss: 0.9 }));
    b.lathe([[0.47, 0.44], [0.47, 0.64], [0.47, 0.44]], 20, stone(shade(c, 0.5)));
    for (const s of [1, -1]) { post(b, s * 0.6, 0, 1.6, 0.11, 0x8a6243, 0.1); b.beam([s * 0.6, 1.3, 0], [s * 0.42, 1.62, 0], 0.05, 0.05, wood(0x7a563a)); }
    b.rod([-0.72, 1.12, 0], [0.74, 1.12, 0], 0.035, 0.035, 8, wood(0x9c7350)); b.rod([-0.17, 1.12, 0], [0.17, 1.12, 0], 0.062, 0.062, 10, surf(0xc7a673, TEX.hair, { s: 2 })); b.rod([0.74, 1.12, 0], [0.74, 0.94, 0], 0.016, 0.016, 6, iron()); b.rod([0.74, 0.94, 0], [0.86, 0.94, 0], 0.02, 0.02, 6, wood(0x9c7350));
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) b.at(0, 1.92 - i * 0.115, s * (0.09 + i * 0.155), () => b.box(0, 0, 0, 1.56 + b.rnd.j(0.05), 0.04, 0.2, wood(v ? 0x71836b : 0xa5553c, 0.14), { bevel: 0.01 }), 0, s * 36);
    b.box(0, 2.0, 0, 1.6, 0.06, 0.13, wood(0x7a563a));
    rope(b, [[0.04, 1.07, 0.06], [0.05, 0.98, 0.09], [0.05, 0.9, 0.1]]); b.at(0.05, 0.64, 0.1, () => { staves(b, (t) => 0.1 + 0.03 * t, 0.19, 10, wood(0x9a6a42)); b.at(0, 0.19, 0, () => b.tube([[-0.125, 0, 0], [-0.09, 0.09, 0], [0.09, 0.09, 0], [0.125, 0, 0]], () => 0.008, 5, iron())); });
    b.at(0.78, 0, 0.55, () => { staves(b, (t) => 0.12 + 0.035 * t, 0.22, 10, wood(0x8a5c3c)); b.cyl(0, 0.17, 0, 0.13, 0.13, 0.01, 12, glassy(0x5f97a0)); });
  } },
  water_tower: { variants: 2, build(b, v) {
    const c = v ? 0x9b6a48 : 0x8a6550;
    for (const sx of [1, -1]) for (const sz of [1, -1]) { b.beam([sx * 0.74, 0, sz * 0.74], [sx * 0.55, 2.25, sz * 0.55], 0.14, 0.14, wood(0x7a5a42), 0.025); b.box(sx * 0.74, 0.05, sz * 0.74, 0.26, 0.1, 0.26, stone()); }
    for (const [y0, y1] of [[0.25, 1.15], [1.15, 2.05]] as const) for (const s of [1, -1]) { const k0 = 0.74 - y0 * 0.085, k1 = 0.74 - y1 * 0.085; b.beam([-k0, y0, s * k0], [k1, y1, s * k1], 0.045, 0.075, wood(0x8d6b50)); b.beam([s * k0, y0, k0], [s * k1, y1, -k1], 0.045, 0.075, wood(0x8d6b50)); b.beam([-k1, y1, s * k1], [k1, y1, s * k1], 0.06, 0.08, wood(0x7a5a42)); b.beam([s * k1, y1, -k1], [s * k1, y1, k1], 0.06, 0.08, wood(0x7a5a42)); }
    for (let i = 0; i < 9; i++) b.box(-0.8 + i * 0.2, 2.3, 0, 0.185, 0.07, 1.75, wood(0x9a7350), { grain: 'z' });
    b.at(0, 2.34, 0, () => { staves(b, (t) => 0.8 - 0.05 * t, 1.25, 22, wood(c, 0.12)); for (const y of [0.12, 0.48, 0.84, 1.14]) b.at(0, y, 0, () => b.lathe([[0.8 - y * 0.04, -0.03], [0.82 - y * 0.04, -0.025], [0.82 - y * 0.04, 0.025], [0.8 - y * 0.04, 0.03]], 22, iron(0x5a4a40)));
      b.lathe([[0.9, 1.22], [0.92, 1.26], [0.5, 1.56], [0.07, 1.82], [0, 1.84]], 11, surf(v ? 0x7d4a38 : 0x6d5a50, TEX.shingle, { spec: 0.1, s: 1.2 })); b.ball(0, 1.86, 0, 0.06, 0.09, 0.06, iron(), 8); });
    b.tube([[0.0, 2.5, 0.8], [0, 2.5, 1.06], [0, 2.22, 1.15], [0, 1.85, 1.16]], () => 0.07, 10, iron(0x6a625c), { steps: 14 }); rope(b, [[0.05, 2.75, 0.84], [0.06, 2.6, 1.05], [0.05, 1.75, 1.1]], 0.01);
    for (let i = 0; i < 9; i++) b.box(0.88 - i * 0.02, 0.25 + i * 0.25, 0.3, 0.04, 0.035, 0.28, wood(0xa07a56)); for (const z of [0.17, 0.43]) b.beam([0.93, 0, z], [0.74, 2.35, z], 0.035, 0.045, wood(0x8d6b50));
  } },
  windmill: { variants: 2, cycle: { frames: 6, fps: 9 }, build(b, v, _d, frame) {
    const c = v ? 0x9a7d62 : 0x8a6a50, H = 3.5;
    for (const sx of [1, -1]) for (const sz of [1, -1]) b.beam([sx * 0.62, 0, sz * 0.62], [sx * 0.13, H, sz * 0.13], 0.1, 0.1, wood(c), 0.02);
    const k = (y: number): number => 0.62 - (y / H) * 0.49;
    for (let i = 0; i < 4; i++) { const y0 = 0.2 + i * 0.8, y1 = y0 + 0.8, a = k(y0), q = k(y1); for (const s of [1, -1]) { b.beam([-a, y0, s * a], [q, y1, s * q], 0.03, 0.055, wood(shade(c, 1.12))); b.beam([a, y0, s * a], [-q, y1, s * q], 0.03, 0.055, wood(shade(c, 1.05))); b.beam([s * a, y0, a], [s * q, y1, -q], 0.03, 0.055, wood(shade(c, 1.12))); b.beam([-q, y1, s * q], [q, y1, s * q], 0.05, 0.06, wood(c)); b.beam([s * q, y1, -q], [s * q, y1, q], 0.05, 0.06, wood(c)); } }
    b.box(0, H + 0.02, 0, 0.5, 0.06, 0.5, wood(shade(c, 1.1))); b.box(0, H + 0.16, -0.05, 0.2, 0.2, 0.42, iron(0x6a625c), { bevel: 0.03 });
    b.rod([0, H + 0.18, -0.2], [0, H + 0.2, -0.75], 0.022, 0.018, 6, iron()); b.at(0, H + 0.22, -0.95, () => b.slab([[-0.3, -0.14], [0.14, -0.05], [0.14, 0.07], [-0.3, 0.24], [-0.22, 0.05]], 0.02, paint(v ? 0x54705f : 0xa5453a), { bevel: 0.005 }), 90);
    b.at(0, H + 0.18, 0.28, () => { // 12 blades: 6 frames cover the 30 degree symmetry
      b.push().rotZ(-(frame / 6) * 30);
      b.push().rotX(90); b.cyl(0, -0.06, 0, 0.09, 0.07, 0.14, 12, iron(0x8c5a38)); b.at(0, 0, 0, () => ring(b, 0.42, 0.012, iron(), 28, 5)); b.at(0, 0, 0, () => ring(b, 0.76, 0.012, iron(), 32, 5)); b.pop();
      for (let i = 0; i < 12; i++) b.at(0, 0, 0, () => b.at(0, 0.56, 0, () => b.box(0, 0, 0, 0.19, 0.52, 0.018, wood(i % 3 === 0 ? 0xb5503f : 0xe2d2b2, 0.05), { tx: 1.4, bevel: 0.005 }), 24), 0, 0, i * 30);
      b.pop();
    });
    b.rod([0, 0, 0], [0, H, 0], 0.02, 0.02, 6, iron()); b.cyl(0, 0, 0, 0.16, 0.13, 0.35, 12, iron(0x6a625c)); b.box(0.42, 0.14, 0.82, 0.62, 0.28, 0.4, wood(0x8a6243)); b.box(0.42, 0.27, 0.82, 0.54, 0.012, 0.32, glassy(0x5f97a0)); b.rod([0.1, 0.3, 0.05], [0.3, 0.34, 0.7], 0.025, 0.025, 8, iron(0x6a625c));
  } },
  signpost: { variants: 4, build(b, v) {
    post(b, 0, 0, 1.75, 0.1, 0x7d5a42); boulder(b, 0.1, 0.02, 0.08, 0.1, 0.08, 0.09, 0xa98262, b.rnd, 10); boulder(b, -0.11, 0.01, 0.05, 0.09, 0.07, 0.08, 0x9c7759, b.rnd, 10);
    const arrow = (y: number, a: number, s: number, c: number): void => { b.at(0, y, 0, () => b.at(0.12 * s, 0, 0.065, () => { b.slab([[-0.4 * s, -0.09], [0.32 * s, -0.09], [0.46 * s, 0], [0.32 * s, 0.09], [-0.4 * s, 0.09], [-0.34 * s, 0]], 0.035, wood(c, 0.05), { bevel: 0.01 }); for (let i = 0; i < 2; i++) b.box(-0.02 * s, 0.026 - i * 0.05, 0.02, 0.4 - i * 0.12, 0.022, 0.006, paint(0x3a2417), { bevel: 0.002 }); }), a, 0, b.rnd.j(4)); };
    arrow(1.52, 12 + v * 20, 1, 0xc9a06a); arrow(1.27, 52 - v * 12, -1, 0xb98a58); if (v % 2) arrow(1.03, 75, 1, 0xa87a50);
    if (v === 2) b.at(0, 1.8, 0, () => b.ball(0, 0, 0, 0.07, 0.05, 0.07, paint(0x2b2730), 8));
  } },
  notice_board: { variants: 2, build(b, v, d) {
    const c = v ? 0x8a6243 : 0x7d5238;
    for (const s of [1, -1]) post(b, s * 0.68, 0, 1.75, 0.11, shade(c, 0.85));
    for (let i = 0; i < 5; i++) b.box(0, 0.62 + i * 0.19, 0.01, 1.34, 0.18, 0.04, wood(shade(c, 1.15), 0.12), { bevel: 0.008 });
    for (const y of [0.5, 1.5]) b.box(0, y, 0.03, 1.46, 0.07, 0.08, wood(shade(c, 0.9)));
    for (const s of [1, -1]) b.at(0, 1.83, s * 0.13, () => b.box(0, 0, 0, 1.72, 0.045, 0.34, wood(0xa5553c, 0.1), { bevel: 0.01 }), 0, s * 30);
    b.box(0, 1.91, 0, 1.74, 0.05, 0.09, wood(shade(c, 0.8)));
    const L: [string, number, number, number, number, number][] = [['poster0', -0.44, 1.05, 0.33, 0.44, -4], ['notice1', -0.06, 1.16, 0.27, 0.34, 3], ['poster1', 0.3, 1.02, 0.31, 0.42, -2], ['notice2', 0.55, 1.22, 0.18, 0.23, 6], ['notice0', -0.07, 0.78, 0.2, 0.25, -6], ['notice3', 0.57, 0.83, 0.19, 0.24, 3]];
    L.forEach(([k, x, y, w, h, r], i) => b.at(x, y, 0.036 + i * 0.002, () => { picture(b, d, k, 0, 0, 0, w, h); b.ball(0, h * 0.45, 0.004, 0.012, 0.012, 0.01, iron(), 6); }, 0, 0, r));
  } },
  gallows: { variants: 1, build(b) {
    const c = 0x8a6650, H = 0.72;
    for (const sx of [1, -1]) for (const sz of [1, -1]) b.box(sx * 1.05, H / 2, sz * 0.66, 0.14, H, 0.14, wood(shade(c, 0.75)), { grain: 'y' });
    for (const s of [1, -1]) { b.beam([-1.05, 0.08, s * 0.68], [1.05, H - 0.1, s * 0.68], 0.05, 0.09, wood(shade(c, 0.85))); b.box(0, H - 0.06, s * 0.72, 2.4, 0.11, 0.08, wood(shade(c, 0.85))); b.box(s * 1.16, H - 0.06, 0, 0.08, 0.11, 1.5, wood(shade(c, 0.85))); }
    for (let i = 0; i < 11; i++) { const x = -1.1 + i * 0.22; if (i === 4 || i === 5) { b.box(x, H + 0.02, -0.55, 0.205, 0.055, 0.4, wood(c), { grain: 'z' }); b.box(x, H + 0.02, 0.6, 0.205, 0.055, 0.3, wood(c), { grain: 'z' }); } else b.box(x, H + 0.02, 0, 0.205, 0.055, 1.5, wood(c, 0.12), { grain: 'z' }); }
    b.box(-0.11, H + 0.028, 0.05, 0.42, 0.05, 0.76, wood(0x6d4a36), { grain: 'z' }); for (const s of [-1, 1]) b.box(-0.11 + s * 0.12, H + 0.06, -0.28, 0.05, 0.02, 0.16, iron());
    b.beam([-0.95, H, -0.35], [-0.95, H + 1.95, -0.35], 0.16, 0.16, wood(shade(c, 0.92)), 0.025); b.beam([-1.12, H + 1.9, -0.35], [0.28, H + 1.94, 0.0], 0.13, 0.15, wood(c), 0.025); b.beam([-0.95, H + 1.35, -0.35], [-0.42, H + 1.86, -0.18], 0.09, 0.09, wood(shade(c, 0.85)));
    rope(b, [[-0.11, H + 1.92, -0.09], [-0.11, H + 1.6, -0.06], [-0.11, H + 1.32, -0.05]], 0.017); for (let i = 0; i < 5; i++) b.at(-0.11, H + 1.3 - i * 0.032, -0.05, () => ring(b, 0.022, 0.014, surf(0xc7a673, TEX.hair), 9, 5));
    b.at(-0.11, H + 1.02, -0.05, () => ring(b, 0.095, 0.016, surf(0xc7a673, TEX.hair), 18, 6, 1), 35, 90);
    for (let i = 0; i < 4; i++) { b.box(0.86, 0.09 + i * 0.18, 1.02 - i * 0.1, 0.62, 0.05, 0.2, wood(shade(c, 1.08))); } for (const s of [0.55, 1.17]) b.beam([s, 0, 1.12], [s, 0.72, 0.72], 0.05, 0.12, wood(shade(c, 0.8)));
    b.beam([0.2, H + 0.25, 0.7], [0.2, H + 0.78, 0.7], 0.06, 0.06, wood(c)); b.beam([0.16, H + 0.72, 0.7], [-1.15, H + 0.74, 0.7], 0.05, 0.06, wood(shade(c, 1.1))); b.beam([-1.1, H, 0.7], [-1.1, H + 0.78, 0.7], 0.06, 0.06, wood(c));
  } },
  fountain: { variants: 2, cycle: { frames: 4, fps: 7 }, build(b, v, _d, frame) {
    const c = v ? 0xb7a48c : 0xa99684;
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832; b.at(Math.sin(a) * 1.18, 0, Math.cos(a) * 1.18, () => { b.box(0, 0.17, 0, 0.48, 0.34, 0.24, stone(shade(c, b.rnd.range(0.9, 1.05))), { bevel: 0.03 }); b.box(0, 0.38, 0, 0.5, 0.1, 0.34, stone(shade(c, 1.1)), { bevel: 0.03 }); }, (a * 180) / Math.PI); }
    const wat = surf(0x5f9aa4, TEX.flat, { spec: 1, gloss: 0.9 });
    b.sheet(40, 10, (u, t) => { const a = u * 6.2832, r = 1.08 * t; return [Math.sin(a) * r, 0.3 + 0.012 * Math.sin(r * 26 - (frame / 4) * 6.2832) * (0.4 + t) + 0.006 * Math.sin(a * 5 + frame), Math.cos(a) * r]; }, wat, { closed: true, tone: (u, t) => 0.9 + 0.22 * Math.sin(t * 28 - (frame / 4) * 6.2832) * 0.5 + 0.05 * Math.sin(u * 40) });
    b.lathe([[0.36, 0.1], [0.34, 0.4], [0.2, 0.5], [0.15, 0.86], [0.22, 0.95], [0.5, 1.06], [0.56, 1.14], [0.55, 1.18], [0.48, 1.15], [0, 1.1]], 20, stone(shade(c, 1.04)));
    b.lathe([[0, 1.13], [0.49, 1.135]], 20, wat); b.lathe([[0.09, 1.12], [0.07, 1.34], [0.11, 1.42], [0.2, 1.49], [0.2, 1.53], [0, 1.51]], 14, stone(shade(c, 1.08))); b.ball(0, 1.58, 0, 0.07, 0.09, 0.07, stone(shade(c, 1.12)), 10);
    const drop = surf(0xd9eef0, TEX.flat, { spec: 1, gloss: 0.9, glow: 0.25 });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832; for (let k = 0; k < 7; k++) { const t = (k + frame / 4) / 7, r = 0.54 + 0.2 * t, y = 1.12 - 0.84 * t * t; b.ball(Math.sin(a) * r, y, Math.cos(a) * r, 0.02 + 0.012 * t, 0.045, 0.02 + 0.012 * t, drop, 6); }
      for (let k = 0; k < 4; k++) { const t = (k + frame / 4) / 4, r = 0.03 + 0.3 * t, y = 1.62 + 0.4 * t - 0.86 * t * t; b.ball(Math.sin(a + 0.4) * r, y, Math.cos(a + 0.4) * r, 0.018, 0.026, 0.018, drop, 6); }
      b.at(Math.sin(a) * 0.76, 0.312, Math.cos(a) * 0.76, () => ring(b, 0.05 + 0.05 * (frame / 4), 0.007, paint(0xe6f4f2, 0.5), 12, 4, 0.5)); }
  } },
  statue: { variants: 2, build(b, v) {
    const c = stone(0xa99684), m = surf(v ? 0x8f7f5c : 0x6f8f80, TEX.flat, { spec: 0.6, gloss: 0.5, metal: 0.25 });
    b.box(0, 0.1, 0, 1.36, 0.2, 1.36, c, { bevel: 0.04 }); b.box(0, 0.3, 0, 1.12, 0.22, 1.12, stone(0xb3a08c), { bevel: 0.04 }); b.box(0, 0.75, 0, 0.8, 0.74, 0.8, stone(0xad9a86), { bevel: 0.03, tx: 0.92, tz: 0.92 }); b.box(0, 1.16, 0, 0.94, 0.12, 0.94, stone(0xb8a590), { bevel: 0.035 });
    b.box(0, 0.76, 0.392, 0.5, 0.3, 0.03, brass, { bevel: 0.01 }); b.box(0, 0.79, 0.41, 0.34, 0.03, 0.01, paint(0x4a3520)); b.box(0, 0.72, 0.41, 0.26, 0.03, 0.01, paint(0x4a3520));
    // the founder: hat raised towards the horizon
    b.at(0, 1.22, 0, () => {
      for (const s of [1, -1]) { b.rod([s * 0.1, 0.08, s * 0.04], [s * 0.1, 0.56, 0], 0.08, 0.115, 10, m); b.box(s * 0.105, 0.05, s * 0.04 + 0.05, 0.14, 0.1, 0.27, m, { bevel: 0.04 }); }
      b.sheet(18, 12, (u, t) => { const a = u * 6.2832, r = 0.2 + 0.05 * Math.sin(t * 2.7) - (t > 0.86 ? (t - 0.86) * 1.0 : 0) + (t < 0.12 ? 0.03 : 0), open = Math.max(0, 1 - Math.abs(Math.sin(a) * 3)) * (Math.cos(a) > 0 ? 0.03 : 0); return [Math.sin(a) * (r * 1.16), 0.5 + 0.56 * t, Math.cos(a) * (r * 0.8 - open)]; }, m, { closed: true }); b.box(0, 0.58, 0, 0.46, 0.06, 0.34, m, { bevel: 0.02 }); b.box(0.2, 0.46, 0.03, 0.08, 0.2, 0.14, m, { bevel: 0.03 });
      b.ball(0, 1.2, 0.01, 0.15, 0.17, 0.16, m, 14); b.ball(0, 1.12, 0.12, 0.11, 0.13, 0.07, m, 10); b.box(0, 1.19, 0.17, 0.05, 0.07, 0.06, m); b.box(0, 1.15, 0.165, 0.17, 0.035, 0.04, m);
      b.tube([[-0.23, 0.96, 0], [-0.36, 0.76, 0.06], [-0.22, 0.6, 0.2]], (t) => 0.08 - 0.02 * t, 9, m); b.tube([[0.23, 0.96, 0], [0.42, 1.12, 0.12], [0.5, 1.42, 0.2]], (t) => 0.08 - 0.02 * t, 9, m);
      b.at(0.53, 1.5, 0.22, () => { b.lathe([[0, 0.02], [0.24, 0.0], [0.25, 0.018], [0.13, 0.03], [0.115, 0.14], [0.05, 0.16], [0, 0.15]], 16, m); }, 0, -20, -28);
    });
  } },
  tombstone: { variants: 5, build(b, v, d) {
    const c = pickBy([0xa79d90, 0x989088, 0xb3a796, 0x8f8a80, 0xa99a86], v), lean = [2, -6, 4, -3, 7][v] ?? 0;
    b.at(0, 0, 0.05, () => { b.ball(0, -0.03, 0.42, 0.29, 0.13, 0.42, surf(0x94683f, TEX.dirt, { spec: 0.03 }), 14); });
    b.box(0, 0.05, -0.08, 0.58, 0.12, 0.26, stone(shade(c, 0.85)), { bevel: 0.03 });
    b.at(0, 0.09, -0.08, () => {
      const w = 0.23, h = 0.62, o: [number, number][] = [[-w, 0], [w, 0]];
      if (v % 3 === 0) for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; o.push([Math.cos(a) * w, h - w + Math.sin(a) * w * 1.15]); }
      else if (v % 3 === 1) o.push([w, h * 0.72], [w * 0.72, h * 0.8], [w * 0.6, h * 0.97], [0, h * 1.08], [-w * 0.6, h * 0.97], [-w * 0.72, h * 0.8], [-w, h * 0.72]);
      else o.push([w * 0.94, h * 0.9], [w * 0.3, h * 1.02], [-w * 0.94, h * 0.93]);
      b.slab(o, 0.13, stone(c), { bevel: 0.025 }); picture(b, d, `tomb${v % 4}`, 0, h * 0.52, 0.071, 0.34, 0.34);
      if (v === 4) b.beam([0.05, h * 0.95, 0.066], [0.14, h * 0.6, 0.066], 0.012, 0.012, stone(0x6a625c), 0.001);
    }, 0, -2, lean);
    tuft(b, 0.27, 0, 0.05, 0.16, 0x8d8f4c, 6); if (v % 2) tuft(b, -0.27, 0, 0.0, 0.14, 0x8d8f4c, 5); if (v === 2) for (let i = 0; i < 3; i++) flower(b, -0.1 + i * 0.09, 0.03, 0.2, 0.15, 0xe2dcc8);
  } },
  tombstone_cross: { variants: 4, build(b, v) {
    const c = pickBy([0x9a7f66, 0x86705c, 0xa8998a, 0x8b6a4c], v), st = v === 2;
    const s = st ? stone(c) : wood(c, 0.06);
    b.ball(0, -0.03, 0.42, 0.27, 0.12, 0.42, surf(0x94683f, TEX.dirt, { spec: 0.03 }), 14);
    b.at(0, 0, -0.06, () => { b.box(0, 0.38, 0, 0.11, 0.8, 0.09, s, { bevel: 0.018, grain: 'y' }); b.box(0, 0.54, st ? 0 : 0.03, 0.46, 0.11, 0.08, s, { bevel: 0.018 }); if (!st) { for (const [q, w] of [[45, 0.17], [-45, 0.17]] as const) b.at(0, 0.54, 0.05, () => b.box(0, 0, 0, w, 0.022, 0.06, surf(0xc7a673, TEX.hair)), 0, 0, q); } }, 0, v === 1 ? -7 : 0, [3, -8, 1, 6][v] ?? 0);
    for (let i = 0; i < 6; i++) boulder(b, Math.sin(i * 1.05) * 0.26, 0.01, 0.4 + Math.cos(i * 1.05) * 0.38, 0.06, 0.05, 0.06, 0xa98b70, b.rnd, 8);
    if (v === 3) b.at(0, 0.8, -0.06, () => { b.lathe([[0, 0.02], [0.16, 0], [0.17, 0.014], [0.09, 0.03], [0.08, 0.11], [0.03, 0.13], [0, 0.12]], 14, leather(0x6b4a34)); }, 0, 6, 9);
    tuft(b, 0.22, 0, 0, 0.15, 0x8d8f4c, 6);
  } },
  open_grave: { variants: 1, build(b) {
    const dirt = surf(0x8a5f3c, TEX.dirt, { spec: 0.03, jit: 0.06 }), dark = surf(0x2a1a12, TEX.dirt, { spec: 0.02 });
    b.box(0, 0.012, 0, 0.66, 0.02, 1.5, dark, { bevel: 0.004 }); b.box(0.02, 0.026, 0.03, 0.52, 0.01, 1.32, surf(0x140c09, TEX.flat), { bevel: 0.003 });
    for (const s of [1, -1]) { for (let i = 0; i < 6; i++) b.ball(s * 0.39, 0.0, -0.7 + i * 0.28, 0.11, 0.075 + b.rnd.j(0.02), 0.18, dirt, 10); b.ball(0, 0, s * 0.82, 0.38, 0.07, 0.1, dirt, 10); }
    b.ball(-0.42, 0.02, -0.25, 0.2, 0.3, 0.5, dirt, 16, (p) => { const k = 1 + 0.08 * Math.sin(p[0] * 9 + p[2] * 7); p[0] *= k; p[1] *= k; p[2] *= k; });
    for (let i = 0; i < 9; i++) boulder(b, -0.45 + b.rnd.j(0.16), 0.08 + b.rnd.next() * 0.16, -0.25 + b.rnd.j(0.45), 0.045, 0.04, 0.045, 0x9c7759, b.rnd, 8);
    b.rod([-0.36, 0.12, 0.05], [-0.18, 1.02, 0.2], 0.019, 0.017, 7, wood(0xa87a50)); b.box(-0.17, 1.04, 0.2, 0.14, 0.03, 0.03, wood(0xa87a50)); b.at(-0.37, 0.1, 0.04, () => b.box(0, 0, 0, 0.17, 0.24, 0.02, iron(0x7a756f), { tx: 1.1, bevel: 0.006 }), 0, 10, -10);
  } },
  coffin: { variants: 3, build(b, v) {
    const c = pickBy([0x7a4f36, 0x8d6446, 0x5f4030], v);
    const o = (k: number, y0: number, y1: number, s: number): void => { b.push().move(0, (y0 + y1) / 2, 0).rotX(-90); b.slab([[-0.17 * k, -0.78 * k], [0.17 * k, -0.78 * k], [0.29 * k, 0.4 * k], [0.18 * k, 0.78 * k], [-0.18 * k, 0.78 * k], [-0.29 * k, 0.4 * k]], y1 - y0, wood(shade(c, s), 0.02), { bevel: 0.018 }); b.pop(); };
    for (const z of [-0.45, 0.45]) b.box(0, 0.05, z, 0.62, 0.1, 0.1, wood(0x8a6b50));
    o(1, 0.1, 0.36, 1); o(1.05, 0.36, 0.41, 1.15); o(0.86, 0.41, 0.44, 1.25);
    b.box(0, 0.45, 0.02, 0.06, 0.015, 0.7, brass); b.box(0, 0.45, -0.17, 0.26, 0.015, 0.06, brass); for (const s of [1, -1]) for (const z of [-0.4, 0.25]) b.at(s * 0.27, 0.24, z, () => b.tube([[0, 0, -0.08], [s * 0.05, -0.02, -0.06], [s * 0.05, -0.02, 0.06], [0, 0, 0.08]], () => 0.011, 5, brass));
  } },
  luggage: { variants: 4, build(b, v) {
    const c = pickBy([0x7a4a2c, 0x54705f, 0x8d3832, 0x5b4a6a], v);
    b.box(0, 0.19, 0, 0.62, 0.36, 0.42, leather(c), { bevel: 0.04 }); for (const x of [-0.18, 0.18]) b.box(x, 0.19, 0, 0.05, 0.375, 0.435, leather(shade(c, 0.6)), { bevel: 0.012 });
    b.box(0, 0.26, 0.215, 0.08, 0.07, 0.02, brass); for (const x of [-0.3, 0.3]) for (const y of [0.03, 0.35]) b.box(x, y, 0.2, 0.06, 0.06, 0.05, brass, { bevel: 0.01 });
    b.at(0.02, 0.38, 0, () => { b.box(0, 0.11, 0, 0.42, 0.22, 0.26, surf(pickBy([0xb5643a, 0xc2a05c, 0x4d6180, 0x9a6a42], v), v % 2 ? TEX.plaid : TEX.carpet, { spec: 0.08, s: 2 }), { bevel: 0.05 }); b.tube([[-0.09, 0.21, 0], [-0.07, 0.3, 0], [0.07, 0.3, 0], [0.09, 0.21, 0]], () => 0.015, 7, leather(0x4a2f22)); for (const x of [-0.13, 0.13]) b.box(x, 0.12, 0, 0.03, 0.235, 0.275, leather(0x4a2f22), { bevel: 0.008 }); }, 14);
    if (v % 2) b.at(-0.2, 0.0, 0.3, () => b.lathe([[0, 0], [0.13, 0], [0.135, 0.02], [0.135, 0.15], [0.14, 0.15], [0.14, 0.18], [0, 0.19]], 16, paint(0xd9c39a)));
  } },
  horse: { variants: 5, build(b, v) { horse(b, v); } },
  cart: { variants: 3, build(b, v) {
    const c = pickBy([0x9a6a42, 0x7f6a55, 0x8d5a3c], v);
    for (const s of [1, -1]) b.at(s * 0.42, 0.36, 0.05, () => wheel(b, 0.36, wood(shade(c, 0.85)), 8, 0.04), 90); b.rod([-0.42, 0.36, 0.05], [0.42, 0.36, 0.05], 0.03, 0.03, 8, iron());
    for (let i = 0; i < 4; i++) b.box(-0.255 + i * 0.17, 0.47, -0.02, 0.16, 0.045, 1.12, wood(c, 0.12), { grain: 'z' });
    for (const s of [1, -1]) { for (let k = 0; k < 2; k++) b.at(s * (0.35 + k * 0.022), 0.56 + k * 0.13, -0.02, () => b.box(0, 0, 0, 0.032, 0.12, 1.12, wood(c, 0.12))); for (const z of [-0.5, 0, 0.46]) b.beam([s * 0.35, 0.45, z], [s * 0.41, 0.8, z], 0.045, 0.045, wood(shade(c, 0.75))); b.beam([s * 0.27, 0.45, 0.5], [s * 0.22, 0.3, 0.86], 0.05, 0.055, wood(shade(c, 0.8))); }
    b.box(0, 0.6, -0.57, 0.68, 0.25, 0.035, wood(c)); b.box(0, 0.6, 0.53, 0.68, 0.25, 0.035, wood(shade(c, 1.05))); b.beam([0, 0.45, 0.4], [0, 0.02, 0.5], 0.05, 0.05, wood(shade(c, 0.7)));
    if (v === 0) { for (const [x, z, a] of [[-0.16, -0.28, 0], [0.15, -0.2, 1], [0, 0.18, 2]] as const) sackBody(b, x, 0.48, z, 0.19, 0.4, a % 2 ? 0xbd9a6c : 0xcfb083, 5 - a * 5); }
    else if (v === 1) { b.sheet(20, 8, (u, t) => { const a = u * 6.2832; return [Math.sin(a) * 0.32 * (1 - t * t * 0.9), 0.62 + 0.34 * Math.sin(t * 1.57), -0.02 + Math.cos(a) * 0.5 * (1 - t * t * 0.9)]; }, straw, { closed: true, uv: [2, 0.6] }); for (let i = 0; i < 26; i++) { const a = b.rnd.next() * 6.28, r = b.rnd.next() * 0.8; const p: V3 = [Math.sin(a) * 0.32 * r, 0.66 + 0.28 * (1 - r * r), Math.cos(a) * 0.5 * r]; b.rod(p, [p[0] + b.rnd.j(0.1), p[1] + 0.05, p[2] + b.rnd.j(0.1)], 0.007, 0.003, 3, paint(0xe6c56e, 0.05)); } }
    else { b.at(-0.14, 0.49, -0.25, () => barrel(b, 0.17, 0.42, 0x8f6a4a)); b.at(0.15, 0.49, -0.1, () => crate(b, 0.32, 0.3, 0.36, 0xb98a5a), 8); b.at(-0.05, 0.49, 0.26, () => crate(b, 0.4, 0.24, 0.3, 0x9c6b45), -6); }
  } },
  wagon: { variants: 3, build(b, v) {
    const c = pickBy([0x8a5a3a, 0x5f7a78, 0x7a4a3a], v), wh = wood(pickBy([0xb5643a, 0xc28a4a, 0xa5453a], v));
    for (const s of [1, -1]) { b.at(s * 0.71, 0.5, -0.72, () => wheel(b, 0.5, wh, 12, 0.05), 90); b.at(s * 0.71, 0.4, 0.74, () => wheel(b, 0.4, wh, 10, 0.05), 90); }
    for (const [z, y] of [[-0.72, 0.5], [0.74, 0.4]] as const) { b.rod([-0.74, y, z], [0.74, y, z], 0.04, 0.04, 8, iron()); b.box(0, 0.58, z, 0.86, 0.12, 0.14, wood(shade(c, 0.6))); }
    for (let i = 0; i < 6; i++) b.box(-0.45 + i * 0.18, 0.66, 0, 0.17, 0.05, 2.3, wood(shade(c, 0.8)), { grain: 'z' });
    for (const s of [1, -1]) { for (let k = 0; k < 3; k++) b.box(s * (0.55 + k * 0.02), 0.76 + k * 0.145, 0, 0.045, 0.135, 2.34, wood(c, 0.1)); for (const z of [-1.05, -0.35, 0.35, 1.05]) b.beam([s * 0.58, 0.62, z], [s * 0.63, 1.16, z], 0.05, 0.05, wood(shade(c, 0.7))); }
    for (const z of [-1.17, 1.17]) for (let k = 0; k < 3; k++) b.box(0, 0.76 + k * 0.145, z, 1.14, 0.135, 0.045, wood(c, 0.1));
    // canvas over hoops, sagging between them
    const cv = cloth(v === 2 ? 0xd8c7a2 : 0xe9dcc0);
    b.sheet(22, 30, (u, t) => { const a = (u - 0.5) * 3.35, z = -1.24 + 2.48 * t, sag = 0.045 * Math.pow(Math.sin(t * Math.PI * 4), 2), flare = 1 + 0.05 * Math.pow(Math.abs(t * 2 - 1), 5); return [Math.sin(a) * (0.66 - sag) * flare, 1.15 + Math.cos(a) * (0.84 - sag) * flare, z]; }, cv, { flip: true, uv: [2.4, 2.4], tone: (u, t) => (0.9 + 0.12 * Math.pow(Math.cos(t * Math.PI * 4), 2)) * (0.86 + 0.16 * Math.sin(u * 3.14)) });
    for (const z of [-1.24, 1.24]) b.sheet(22, 1, (u, t) => { const a = (u - 0.5) * 3.35, k = 1 - t * 0.12; return [Math.sin(a) * 0.695 * k, 1.15 + Math.cos(a) * 0.885 * k, z - Math.sign(z) * t * 0.05]; }, cloth(0xcdb994)); // hem
    for (const z of [-1.18, 1.18]) b.sheet(20, 4, (u, t) => { const a = (u - 0.5) * 3.35, k = 0.84 - 0.46 * t; return [Math.sin(a) * 0.68 * k * 1.1, 1.17 + Math.cos(a) * 0.84 * k, z - Math.sign(z) * 0.1 * t]; }, cloth(0xb9a57f), { tone: () => 0.8 });
    b.ball(0, 1.12, 1.02, 0.42, 0.52, 0.1, surf(0x2f2019, TEX.flat), 12);
    b.box(0, 1.2, 1.32, 1.1, 0.05, 0.28, wood(shade(c, 1.1))); b.box(0, 1.0, 1.36, 0.06, 0.4, 0.05, wood(c)); b.beam([0, 0.64, 0.6], [0, 0.16, 1.66], 0.08, 0.08, wood(shade(c, 0.8)));
    b.at(0.72, 0.86, -0.02, () => { b.push().scale(1, 1, 1); barrel(b, 0.15, 0.36, 0x9a6a42); b.pop(); }); b.at(-0.71, 0.92, 0.1, () => { b.push().rotZ(90); b.cyl(0, -0.05, 0, 0.13, 0.11, 0.1, 12, iron(0x5a5048)); b.pop(); });
  } },
  market_stall: { variants: 3, build(b, v) {
    const c = 0x9a6a42, st = pickBy([[0xa5453a, 0xf0e2c0], [0x54705f, 0xf0e2c0], [0xc28a3a, 0xf0e2c0]] as const, v);
    for (const sx of [1, -1]) { post(b, sx * 0.88, 0.38, 1.78, 0.075, 0x7d5a42); post(b, sx * 0.88, -0.38, 2.05, 0.075, 0x7d5a42); }
    b.box(0, 0.62, 0.05, 1.82, 0.06, 0.78, wood(c)); for (let i = 0; i < 9; i++) b.box(-0.8 + i * 0.2, 0.32, 0.4, 0.19, 0.58, 0.04, wood(shade(c, 0.95), 0.12), { grain: 'y' });
    b.box(0, 0.32, -0.02, 1.7, 0.54, 0.6, wood(0x3f2a1e, 0));
    for (let i = 0; i < 10; i++) { const x = -1.0 + i * 0.2; const s = cloth(st[i % 2] as number); b.sheet(3, 8, (u, t) => { const z = -0.5 + 1.12 * t, y = 2.13 - 0.42 * t - 0.05 * Math.sin(t * 3.14); return [x + u * 0.2, y, z]; }, s, { flip: true, uv: [0.2, 1.1] }); b.sheet(6, 3, (u, t) => [x + u * 0.2, 1.71 - 0.17 * t * Math.sqrt(Math.max(0, 1 - Math.pow(u * 2 - 1, 2) * 0.85)) - 0.02, 0.62 + 0.01 * t], s, { flip: true, tone: () => 0.9 }); }
    const fr = [[0xc8452f, 0xe0a23a, 0x86a04a], [0xe08a3a, 0x8d3f5a, 0xd9c04a], [0xc8452f, 0xb5803a, 0x6f8f45]][v] as number[];
    for (let k = 0; k < 3; k++) b.at(-0.58 + k * 0.58, 0.68, 0.18, () => { b.at(0, 0, 0, () => { b.box(0, 0.05, 0, 0.5, 0.12, 0.42, wood(0xb98a5a)); b.box(0, 0.1, 0, 0.44, 0.05, 0.36, wood(0x4a3020, 0)); for (let i = 0; i < 20; i++) b.ball(b.rnd.j(0.18), 0.14 + b.rnd.next() * 0.05, b.rnd.j(0.14), 0.048, 0.046, 0.048, paint(shade(fr[k] as number, b.rnd.range(0.85, 1.12)), 0.45), 8); }, 0, 12); });
    for (let i = 0; i < 6; i++) bottle(b, -0.75 + i * 0.11, 0.65, -0.2, 0.2 + (i % 3) * 0.03, pickBy(BOTTLES, i)); b.at(0.55, 0.65, -0.2, () => sackBody(b, 0, 0, 0, 0.12, 0.2, 0xcfb083)); b.at(0.95, 1.5, 0.42, () => lanternBody(b, 0.7));
  } },
};
void gold; void decal;
