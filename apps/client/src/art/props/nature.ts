import { surf, type Builder, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { PAL, mix, pickBy, shade } from '../materials/palette';
import { blade, boulder, clump, flower, paint, tuft } from './kit';
import type { PropBook } from './types';

/** Ribbed succulent limb: follows an arc from horizontal to vertical, then goes straight up into a dome. */
function limb(b: Builder, base: V3, dir: number, reach: number, rise: number, r: number, c: number): void {
  const ca = Math.sin(dir), sa = Math.cos(dir), e = Math.min(reach, rise * 0.6);
  const arc = reach === 0 ? 0 : 0.34;
  b.sheet(30, 18, (u, v) => {
    const a = u * Math.PI * 2;
    let o = 0, y = 0, tx = 0, ty = 1;
    if (v < arc) {
      const t = v / arc, q = (t * Math.PI) / 2;
      o = (reach - e) * Math.min(1, t * 2) + e * Math.sin(q); y = e * (1 - Math.cos(q)); tx = Math.cos(q); ty = Math.sin(q);
    } else { o = reach; y = (reach === 0 ? 0 : e) + (rise - (reach === 0 ? 0 : e)) * ((v - arc) / (1 - arc)); }
    const top = Math.max(0, (v - 0.82) / 0.18);
    const R = r * Math.sqrt(Math.max(0, 1 - top * top)) * (1 + 0.1 * Math.cos(a * 10)) * (reach === 0 ? 0.86 + 0.16 * Math.sin(Math.min(1, v * 1.5) * 2.2) : 1);
    if (top > 0) y -= rise * 0.18 * 0.0;
    const k = Math.sin(a) * R, l = Math.cos(a) * R; // k along the bend normal, l sideways
    return [base[0] + ca * (o - k * ty) + sa * l, base[1] + y + k * tx, base[2] + sa * (o - k * ty) - ca * l];
  }, surf(c, TEX.flat, { spec: 0.16, gloss: 0.3 }), { closed: true, uv: [1, 1], tone: (u, v) => (0.80 + 0.26 * (0.5 + 0.5 * Math.cos(u * Math.PI * 20))) * (0.78 + 0.28 * v) });
  // Spines catch the light on the ridges.
  for (let i = 0; i < 26; i++) {
    const v = b.rnd.range(0.1, 0.95), a = (Math.floor(b.rnd.next() * 10) / 10) * Math.PI * 2;
    if (reach > 0 && v < 0.4) continue;
    const y = base[1] + rise * v, x = base[0] + ca * reach + Math.sin(a) * r * 1.02, z = base[2] + sa * reach + Math.cos(a) * r * 1.02;
    b.rod([x, y, z], [x + Math.sin(a) * 0.035, y + 0.014, z + Math.cos(a) * 0.035], 0.0045, 0.002, 3, paint(0xf0e2b8));
  }
}

function bark(b: Builder, pts: readonly V3[], r0: number, r1: number, c: number): void {
  b.tube(pts, (t) => r0 + (r1 - r0) * Math.pow(t, 0.7), 9, surf(c, TEX.bark, { spec: 0.05, s: 1.4 }), { steps: pts.length * 4, uvLen: 1.5 });
}

export const NATURE: PropBook = {
  cactus: { variants: 4, build(b, v) {
    const c = pickBy([PAL.cactus, 0x6f8f4a, 0x86984c, 0x64864e], v), h = pickBy([1.75, 1.45, 2.05, 1.6], v);
    boulder(b, 0.16, 0.02, 0.15, 0.11, 0.09, 0.1, 0xa98262, b.rnd, 12); boulder(b, -0.2, 0.01, 0.1, 0.08, 0.06, 0.09, 0x9c7759, b.rnd, 10);
    limb(b, [0, -0.02, 0], 0, 0, h, 0.17, c);
    limb(b, [0, h * 0.36, 0], 1.45 + v * 0.35, 0.36, h * 0.42, 0.105, c);
    if (v % 4 !== 1) limb(b, [0, h * 0.5, 0], -1.75 + v * 0.3, 0.34, h * 0.32, 0.098, c);
    if (v % 4 === 2) limb(b, [0, h * 0.3, 0], 0.1, 0.3, h * 0.26, 0.08, c);
    if (v % 2 === 0) for (let i = 0; i < 4; i++) { const a = i * 1.6; b.ball(Math.sin(a) * 0.07, h - 0.02, Math.cos(a) * 0.07, 0.045, 0.04, 0.045, paint(0xc9503f, 0.15), 7); }
  } },
  cactus_small: { variants: 3, build(b, v) {
    const c = pickBy([0x7f9a48, 0x6f8c52, 0x8d9c4e], v);
    if (v % 3 === 1) { // prickly pear
      const pad = (x: number, y: number, z: number, r: number, ry: number, rz: number): void => { b.at(x, y, z, () => { b.ball(0, r * 0.95, 0, r * 0.8, r, r * 0.24, surf(c, TEX.flat, { spec: 0.15, jit: 0.07 }), 14, undefined, (t) => 0.75 + 0.35 * t); b.ball(r * 0.3, r * 1.88, 0, 0.026, 0.035, 0.026, paint(0xb8413c), 6); b.ball(-r * 0.25, r * 1.92, 0, 0.026, 0.035, 0.026, paint(0xc95a46), 6); }, ry, 0, rz); };
      pad(0, -0.02, 0, 0.19, 35, 0); pad(0.07, 0.27, 0.0, 0.14, 50, -26); pad(-0.09, 0.24, 0.03, 0.15, 20, 30); pad(0.16, 0.03, 0.09, 0.12, 80, -18);
    } else {
      for (const [x, z, r] of [[0, 0, 0.17], [0.19, 0.08, 0.11], [-0.13, 0.14, 0.09]] as const) {
        b.ball(x, r * 0.8, z, r, r * 0.95, r, surf(c, TEX.flat, { spec: 0.15 }), 28, (p) => { const a = Math.atan2(p[0], p[2]); const k = 1 + 0.09 * Math.cos(a * 9); p[0] *= k; p[2] *= k; }, (t) => 0.72 + 0.4 * t);
        for (let i = 0; i < 5; i++) { const a = i * 1.257; b.ball(x + Math.sin(a) * r * 0.24, r * 1.74, z + Math.cos(a) * r * 0.24, 0.03, 0.02, 0.03, paint(v % 2 ? 0xe7a93f : 0xd8658a, 0.1), 6); }
      }
    }
  } },
  bush: { variants: 4, build(b, v) {
    const c = pickBy([PAL.sage, 0x7d8a4f, 0x8a8f5c, 0x667a4c], v);
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + v; const r = b.rnd.range(0.15, 0.2); clump(b, Math.sin(a) * 0.2, r * 0.8, Math.cos(a) * 0.2, r, shade(c, b.rnd.range(0.88, 1.04)), 0.9, 14); }
    clump(b, 0.02, 0.3, 0, 0.23, shade(c, 1.1), 0.9, 16);
    for (let i = 0; i < 9; i++) { const a = b.rnd.next() * 6.28; tuft(b, Math.sin(a) * 0.24, 0.16 + b.rnd.next() * 0.2, Math.cos(a) * 0.24, 0.14, shade(c, 1.12), 4); }
    if (v % 2) for (let i = 0; i < 9; i++) { const a = b.rnd.next() * 6.28, r = b.rnd.range(0.1, 0.32); b.ball(Math.sin(a) * r, 0.5 - r * 0.55, Math.cos(a) * r, 0.028, 0.026, 0.028, paint(v % 4 === 1 ? 0xe9b949 : 0xcf5a4a, 0.2), 6); }
  } },
  dead_tree: { variants: 3, build(b, v) {
    const c = pickBy([0x8c7560, 0x7b6350, 0x97836c], v), s = v % 2 ? -1 : 1;
    bark(b, [[0, -0.05, 0], [0.03 * s, 0.4, 0.02], [-0.05 * s, 0.85, 0], [0.06 * s, 1.35, -0.04]], 0.16, 0.075, c);
    for (let i = 0; i < 5; i++) { const a = i * 1.3 + v; bark(b, [[Math.sin(a) * 0.05, 0.12, Math.cos(a) * 0.05], [Math.sin(a) * 0.17, 0.03, Math.cos(a) * 0.17], [Math.sin(a) * 0.27, -0.03, Math.cos(a) * 0.27]], 0.055, 0.015, c); }
    const arm = (y: number, a: number, l: number, up: number, r: number, kids: number): void => {
      const sx = Math.sin(a), cz = Math.cos(a), e: V3 = [sx * l, y + up, cz * l], m: V3 = [sx * l * 0.55, y + up * 0.3, cz * l * 0.55];
      bark(b, [[0, y, 0], m, e], r, r * 0.22, c);
      for (let k = 0; k < kids; k++) { const q = a + (k % 2 ? 0.8 : -0.8), p = k ? m : ([sx * l * 0.75, y + up * 0.6, cz * l * 0.75] as V3); bark(b, [p, [p[0] + Math.sin(q) * l * 0.24, p[1] + up * 0.22, p[2] + Math.cos(q) * l * 0.24], [p[0] + Math.sin(q) * l * 0.4, p[1] + up * 0.55, p[2] + Math.cos(q) * l * 0.4]], r * 0.42, 0.008, c); }
    };
    arm(0.8, 1.2 * s, 0.6, 0.6, 0.065, 2); arm(0.95, -1.7 * s, 0.55, 0.65, 0.06, 2); arm(1.3, 0.2, 0.32, 0.62, 0.06, 2); arm(1.25, 2.9, 0.4, 0.45, 0.05, 1);
    if (v === 0) { // a crow keeps watch
      b.at(sx0(1.2 * s) * 0.6, 1.47, Math.cos(1.2 * s) * 0.6, () => { b.ball(0, 0, 0, 0.055, 0.06, 0.1, paint(0x2b2730, 0.4), 10); b.ball(0, 0.07, 0.07, 0.042, 0.042, 0.045, paint(0x2b2730, 0.4), 8); b.rod([0, 0.065, 0.1], [0, 0.055, 0.15], 0.013, 0.002, 5, paint(0x5a5048)); }, 40);
    }
  } },
  tree: { variants: 4, build(b, v) {
    const c = pickBy([0x74814a, 0x8a8a4c, 0x647a4a, 0xa98a48], v), h = 1.05 + (v % 3) * 0.1;
    bark(b, [[0, -0.05, 0], [0.04, 0.35, 0.02], [-0.03, 0.8, -0.02], [0.02, h + 0.2, 0]], 0.15, 0.09, 0x7a5a42);
    for (const a of [0.8, 3.0, 5.0]) bark(b, [[0, h * 0.62, 0], [Math.sin(a) * 0.22, h * 0.85, Math.cos(a) * 0.22], [Math.sin(a) * 0.38, h + 0.12, Math.cos(a) * 0.38]], 0.06, 0.03, 0x7a5a42);
    for (let i = 0; i < 6; i++) { const a = i * 1.047 + v * 0.5; clump(b, Math.sin(a) * 0.42, h + 0.2 + (i % 2) * 0.1, Math.cos(a) * 0.42, b.rnd.range(0.29, 0.36), shade(c, b.rnd.range(0.84, 0.98)), 0.85); }
    clump(b, 0.02, h + 0.55, -0.02, 0.44, c, 0.85, 22); clump(b, -0.14, h + 0.82, 0.06, 0.29, shade(c, 1.1), 0.85); clump(b, 0.2, h + 0.7, 0.12, 0.26, shade(c, 1.06), 0.85);
    if (v % 2 === 0) for (let i = 0; i < 12; i++) { const a = b.rnd.next() * 6.28, y = b.rnd.range(0.05, 0.75), r = 0.72 - y * 0.42; b.ball(Math.sin(a) * r, h + y, Math.cos(a) * r, 0.042, 0.042, 0.042, paint(v === 0 ? 0xc8452f : 0xe0a23a, 0.4), 7); }
  } },
  rock: { variants: 5, build(b, v) {
    const c = pickBy([0xb08a6b, 0xa77a5b, 0x9f8872, 0xba8f69, 0xa0705a], v);
    boulder(b, 0.02, 0.16, -0.02, 0.34, 0.33 + (v % 3) * 0.06, 0.31, c, b.rnd); boulder(b, 0.24, 0.07, 0.2, 0.17, 0.16, 0.15, shade(c, 1.05), b.rnd, 14); boulder(b, -0.27, 0.05, 0.17, 0.14, 0.13, 0.14, shade(c, 0.94), b.rnd, 12);
    if (v % 2) tuft(b, -0.1, 0, 0.34, 0.2, 0xa39a58);
  } },
  rock_big: { variants: 6, build(b, v) {
    const c = pickBy([0xb5805a, 0xa87353, 0xbd8d64, 0x9f6c50, 0xb27a57, 0xc09270], v), h = pickBy([1.25, 1.7, 1.0, 1.45, 1.9, 1.15], v);
    boulder(b, 0.02, h * 0.36, -0.12, 0.78, h * 0.66, 0.7, c, b.rnd, 28); boulder(b, 0.46, h * 0.2, 0.42, 0.44, h * 0.38, 0.42, shade(c, 1.05), b.rnd, 20); boulder(b, -0.48, h * 0.18, 0.4, 0.42, h * 0.33, 0.4, shade(c, 0.95), b.rnd, 20);
    if (v % 2) boulder(b, -0.18, h * 0.84, -0.2, 0.45, h * 0.32, 0.42, mix(c, 0xd29c70, 0.35), b.rnd, 20);
    boulder(b, 0.05, 0.05, 0.8, 0.13, 0.12, 0.12, c, b.rnd, 10); tuft(b, 0.78, 0, 0.1, 0.26, 0x9a9452); tuft(b, -0.12, 0, 0.86, 0.22, 0x8d8a4c);
  } },
  skull: { variants: 2, build(b, v) {
    const s = surf(PAL.bone, TEX.plaster, { spec: 0.2, gloss: 0.4 }), d = paint(0x4b3a2e, 0.05);
    b.at(0, 0.09, 0, () => {
      b.ball(0, 0.03, -0.05, 0.1, 0.085, 0.1, s, 14); b.ball(0, 0.0, 0.1, 0.062, 0.058, 0.13, s, 12, (p) => { p[0] *= 1 - 0.28 * p[2]; });
      for (const k of [1, -1]) { b.tube([[k * 0.08, 0.06, -0.06], [k * 0.22, 0.08, -0.07], [k * 0.31, 0.15, -0.02], [k * 0.33, 0.27, 0.0]], (t) => 0.03 * (1 - t * 0.92), 8, s, { steps: 10 }); b.ball(k * 0.062, 0.045, 0.028, 0.026, 0.024, 0.026, d, 8); b.ball(k * 0.02, 0.01, 0.222, 0.012, 0.013, 0.012, d, 6); }
    }, 0, v ? 24 : 12, v ? 14 : -4);
    if (v) for (let i = 0; i < 4; i++) b.at(-0.3 + i * 0.05, 0.0, -0.2, () => b.tube([[0, -0.03, 0], [0.03, 0.12, 0.02], [0.13, 0.17, 0.05]], (t) => 0.015 * (1 - t * 0.5), 6, s, { steps: 7 }));
  } },
  tumbleweed: { variants: 2, motion: 'sway', build(b, v) {
    const c = surf(v ? 0xa8854f : 0xb8935a, TEX.flat, { jit: 0.2, spec: 0.03 });
    for (let i = 0; i < 26; i++) {
      const tilt = b.rnd.range(-85, 85), yaw = b.rnd.range(0, 360), r = b.rnd.range(0.14, 0.235), n = 11, w = b.rnd.range(0.008, 0.013), f = b.rnd.range(0, 6);
      b.at(0, 0.23, 0, () => { b.sheet(4, n, (u, t) => { const a = t * 5.2, q = u * 6.283, k = r * (1 + 0.13 * Math.sin(a * 4 + f)) + Math.cos(q) * w; return [Math.sin(a) * k, Math.sin(q) * w + 0.03 * Math.sin(a * 3 + f), Math.cos(a) * k]; }, c, { closed: true }); }, yaw, tilt);
    }
  } },
  flowers: { variants: 5, build(b, v) {
    const c = pickBy([0xd8674a, 0xe9b949, 0xb58ac0, 0xf0e4c4, 0xd98096], v);
    for (let i = 0; i < 3; i++) { const a = i * 2.1; tuft(b, Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12, 0.17, 0x7d9048, 7); }
    for (let i = 0; i < 8; i++) { const a = i * 0.9, r = b.rnd.range(0.03, 0.24); flower(b, Math.sin(a) * r, 0, Math.cos(a) * r, b.rnd.range(0.13, 0.25), i % 3 === 0 ? mix(c, 0xffffff, 0.35) : c); }
  } },
  plant_pot: { variants: 4, build(b, v) {
    const p = pickBy([0xb0623f, 0x4f7a78, 0xc08c4e, 0x8d3832], v);
    b.lathe([[0, 0], [0.12, 0], [0.135, 0.02], [0.185, 0.26], [0.205, 0.27], [0.21, 0.32], [0.18, 0.33], [0.165, 0.29], [0, 0.285]], 16, surf(p, TEX.plaster, { spec: 0.35, gloss: 0.5 }));
    b.lathe([[0.1535, 0.1], [0.165, 0.11], [0.172, 0.15], [0.17, 0.16]], 16, paint(mix(p, 0xf0dcae, 0.6)));
    const g = surf(pickBy([0x6f8f45, 0x5f8450, 0x86994a, 0x58804a], v), TEX.flat, { jit: 0.12, spec: 0.25, gloss: 0.4 });
    if (v % 4 === 1) { for (const [x, z, h] of [[0, 0, 0.5], [0.08, 0.05, 0.3], [-0.08, 0.03, 0.36]] as const) limb(b, [x, 0.28, z], 0, 0, h, 0.062, 0x7f9a48); }
    else for (let i = 0; i < 15; i++) blade(b, b.rnd.j(0.03), 0.28, b.rnd.j(0.03), i * 2.4, b.rnd.range(0.32, 0.56), 0.1, b.rnd.range(0.3, 0.72), g);
    if (v % 4 === 2) for (let i = 0; i < 6; i++) { const a = i * 1.05; flower(b, Math.sin(a) * 0.08, 0.3, Math.cos(a) * 0.08, 0.26, 0xd8674a); }
  } },
};
const sx0 = Math.sin;
