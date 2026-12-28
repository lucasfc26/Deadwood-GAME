import { surf, type Builder } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { PAL, pickBy, shade } from '../materials/palette';
import { boulder, brass, crate, glassy, iron, lanternBody, paint, picture, ring, wheel, wood } from './kit';
import type { PropBook } from './types';

const DECK = 0.62;
/** Bogie with two spoked iron wheels per side. */
function truck(b: Builder, z: number, gauge: number, c = 0x4a4440): void {
  for (const s of [1, -1]) { for (const o of [-0.36, 0.36]) b.at(s * gauge, 0.32, z + o, () => wheel(b, 0.3, iron(0x6b6059), 8, 0.05, iron(0x9a9088)), 90); b.box(s * (gauge + 0.07), 0.34, z, 0.07, 0.13, 1.0, iron(c)); for (const o of [-0.36, 0.36]) b.box(s * (gauge + 0.09), 0.33, z + o, 0.08, 0.17, 0.17, iron(shade(c, 1.2)), { bevel: 0.02 }); }
  b.box(0, 0.42, z, gauge * 2, 0.14, 0.3, iron(c)); for (const o of [-0.36, 0.36]) b.rod([-gauge, 0.32, z + o], [gauge, 0.32, z + o], 0.035, 0.035, 8, iron());
}
function coupler(b: Builder, z: number, s: number): void { b.box(0, 0.5, z + s * 0.1, 0.1, 0.1, 0.24, iron(0x57504a)); b.box(0, 0.5, z + s * 0.22, 0.2, 0.15, 0.08, iron(0x57504a), { bevel: 0.02 }); }

export const RAIL: PropBook = {
  locomotive: { variants: 3, halo: [{ x: 0, y: 1.78, z: 2.35, r: 1.1, color: 0xffd28a }], build(b, v, d) {
    const body = pickBy([0x3c4a44, 0x39404e, 0x4c3430], v), trim = pickBy([0xa5382e, 0xa5382e, 0xc28a3a], v), g = 0.55;
    const steel = surf(body, TEX.metal, { spec: 0.6, gloss: 0.6, metal: 0.25 }), red = paint(trim, 0.4);
    b.box(0, 0.6, -0.15, 1.14, 0.12, 4.7, red, { bevel: 0.03 }); b.box(0, 0.66, 0.3, 1.5, 0.05, 3.2, wood(0x6d4a36));
    // boiler with brass bands
    b.push().move(0, 1.32, -0.6).rotX(90);
    b.lathe([[0, 0], [0.52, 0], [0.52, 2.35], [0.56, 2.36], [0.56, 2.8], [0.5, 2.86], [0.44, 2.88], [0, 2.9]], 28, steel);
    for (const y of [0.35, 0.95, 1.55, 2.12]) b.at(0, y, 0, () => b.lathe([[0.52, -0.03], [0.535, -0.025], [0.535, 0.025], [0.52, 0.03]], 28, brass));
    b.at(0, 2.89, 0, () => { b.lathe([[0.38, 0], [0.38, 0.03], [0, 0.05]], 24, iron(0x5a524c)); for (let i = 0; i < 12; i++) b.ball(Math.sin(i * 0.5236) * 0.46, 0.0, Math.cos(i * 0.5236) * 0.46, 0.022, 0.02, 0.022, brass, 6); });
    b.pop();
    // diamond stack, domes, bell, headlamp
    b.at(0, 1.78, 1.85, () => b.lathe([[0.17, 0], [0.15, 0.1], [0.14, 0.5], [0.2, 0.56], [0.37, 0.82], [0.375, 0.88], [0.24, 1.1], [0.21, 1.12], [0.17, 1.06], [0, 0.95]], 20, surf(shade(body, 0.8), TEX.metal, { spec: 0.5, gloss: 0.5 })));
    b.at(0, 2.6, 1.85, () => b.lathe([[0.375, 0], [0.39, 0.03], [0.375, 0.06]], 20, brass));
    b.at(0, 1.78, 0.95, () => { b.lathe([[0.25, 0], [0.24, 0.1], [0.2, 0.14], [0.2, 0.36], [0.23, 0.38], [0.23, 0.42], [0.13, 0.52], [0, 0.55]], 18, red); b.at(0, 0.38, 0, () => ring(b, 0.225, 0.016, brass, 20, 6)); });
    b.at(0, 1.78, 0.0, () => b.lathe([[0.27, 0], [0.26, 0.1], [0.21, 0.13], [0.21, 0.34], [0.17, 0.44], [0, 0.48]], 18, brass));
    b.at(0, 1.84, 0.48, () => { for (const s of [1, -1]) b.beam([s * 0.17, 0, 0], [s * 0.17, 0.34, 0], 0.03, 0.03, iron()); b.rod([-0.17, 0.34, 0], [0.17, 0.34, 0], 0.016, 0.016, 6, iron()); b.lathe([[0.12, 0.08], [0.115, 0.1], [0.085, 0.2], [0.06, 0.29], [0, 0.31]], 14, brass); });
    b.at(0, 1.92, 2.08, () => { b.box(0, 0, 0, 0.34, 0.36, 0.3, red, { bevel: 0.03 }); b.box(0, 0.22, 0, 0.4, 0.05, 0.36, brass); b.push().move(0, 0, 0.15).rotX(90); b.lathe([[0.15, 0], [0.16, 0.03], [0.13, 0.04]], 18, brass); b.lathe([[0.135, 0.02], [0.07, 0.035], [0, 0.04]], 18, glassy(0xffe2a0, 0.75)); b.pop(); });
    picture(b, d, 'loco', 0, 1.32, 2.355, 0.36, 0.36);
    // cab
    const cz = -1.35;
    for (const s of [1, -1]) { b.box(s * 0.72, 1.12, cz, 0.06, 0.94, 1.36, paint(body, 0.4)); for (const z of [-0.64, 0, 0.64]) b.box(s * 0.72, 1.84, cz + z, 0.075, 0.56, 0.1, red, { grain: 'y' }); b.box(s * 0.72, 2.1, cz, 0.075, 0.1, 1.38, red); b.box(s * 0.755, 1.12, cz, 0.012, 0.6, 1.1, paint(shade(body, 1.25), 0.4)); b.at(s * 0.765, 1.12, cz, () => picture(b, d, 'loco', 0, 0, 0, 0.42, 0.42), s * 90); for (const y of [1.45, 0.8]) b.box(s * 0.76, y, cz, 0.01, 0.025, 1.12, brass); b.box(s * 0.73, 1.6, cz, 0.09, 0.05, 1.4, brass); }
    b.box(0, 1.35, cz + 0.68, 1.44, 1.4, 0.06, paint(body, 0.4)); for (const s of [1, -1]) b.box(s * 0.48, 1.86, cz + 0.72, 0.3, 0.32, 0.02, glassy(0x6f8f92), { bevel: 0.005 });
    b.box(0, 0.7, cz, 1.44, 0.1, 1.4, wood(0x5f4030)); b.box(0, 1.2, cz + 0.35, 0.7, 0.9, 0.5, iron(0x37302b)); b.at(0, 1.2, cz + 0.09, () => b.cyl(0, -0.12, 0, 0.16, 0.16, 0.1, 14, surf(0xff8a3a, TEX.flat, { glow: 0.7 })), 0, 90);
    b.sheet(14, 1, (u, t) => { const a = (u - 0.5) * 1.5; return [Math.sin(a) * 1.22, 1.42 + Math.cos(a) * 0.86, cz - 0.86 + 1.76 * t]; }, surf(shade(trim, 0.9), TEX.metal, { spec: 0.35, gloss: 0.45 }), { flip: true, uv: [2, 2] }); b.sheet(14, 1, (u, t) => { const a = (u - 0.5) * 1.5; return [Math.sin(a) * 1.22, 1.38 + Math.cos(a) * 0.86, cz - 0.86 + 1.76 * t]; }, wood(0x4a3020)); for (const s of [1, -1]) b.box(s * 0.83, 2.03, cz + 0.02, 0.04, 0.06, 1.77, brass); for (const z of [cz - 0.86, cz + 0.9]) b.sheet(14, 1, (u, t) => { const a = (u - 0.5) * 1.5; return [Math.sin(a) * 1.22, 1.375 + t * 0.055 + Math.cos(a) * 0.86, z]; }, brass);
    // tender: coal bunker on the same frame
    for (const s of [1, -1]) { b.box(s * 0.7, 0.98, -2.42, 0.07, 0.66, 0.72, paint(body, 0.4)); b.box(s * 0.7, 1.32, -2.42, 0.1, 0.05, 0.76, brass); } b.box(0, 0.98, -2.78, 1.44, 0.66, 0.07, paint(body, 0.4)); b.box(0, 1.32, -2.78, 1.48, 0.05, 0.1, brass); b.box(0, 1.0, -2.42, 1.32, 0.42, 0.7, paint(0x1d1917)); for (let i = 0; i < 34; i++) boulder(b, b.rnd.j(0.55), 1.22 + b.rnd.next() * 0.16, -2.42 + b.rnd.j(0.27), 0.1, 0.08, 0.1, 0x3a3532, b.rnd, 8);
    // running gear
    for (const s of [1, -1]) { for (const [z, r] of [[-1.75, 0.46], [-0.72, 0.46], [0.3, 0.46]] as const) b.at(s * g, r + 0.02, z, () => wheel(b, r, paint(trim, 0.4), 12, 0.06, iron(0xa39a90)), 90); for (const z of [1.25, 1.95]) b.at(s * g, 0.29, z, () => wheel(b, 0.27, paint(trim, 0.4), 8, 0.05, iron(0xa39a90)), 90); b.at(s * g, 0.29, -2.45, () => wheel(b, 0.27, paint(trim, 0.4), 8, 0.05, iron(0xa39a90)), 90);
      b.beam([s * (g + 0.1), 0.4, -1.75], [s * (g + 0.1), 0.4, 0.3], 0.04, 0.085, iron(0xb5aca0)); b.beam([s * (g + 0.14), 0.42, 0.25], [s * (g + 0.14), 0.62, 1.45], 0.035, 0.07, iron(0xb5aca0)); b.at(s * (g + 0.12), 0.64, 1.62, () => { b.cyl(0, -0.26, 0, 0.17, 0.17, 0.52, 14, steel); for (const y of [-0.26, 0.2]) b.cyl(0, y, 0, 0.185, 0.185, 0.06, 14, brass); }, 0, 90); b.rod([s * 0.55, 1.42, -0.55], [s * 0.6, 1.42, 2.1], 0.02, 0.02, 6, brass); }
    // cowcatcher
    for (let i = -5; i <= 5; i++) { const x = i * 0.12; b.beam([x * 0.9, 0.56, 2.22], [x * 1.2, 0.08, 2.86 - Math.abs(i) * 0.075], 0.045, 0.045, red, 0.01); } b.beam([-0.72, 0.1, 2.42], [0, 0.1, 2.88], 0.06, 0.07, red); b.beam([0.72, 0.1, 2.42], [0, 0.1, 2.88], 0.06, 0.07, red); b.box(0, 0.6, 2.2, 1.3, 0.15, 0.12, red, { bevel: 0.03 });
    coupler(b, -2.8, -1);
  } },
  train_car: { variants: 4, build(b, v, d) {
    const c = pickBy([0x8d3f34, 0x4f6a58, 0xa8763f, 0x5a5f78], v), trim = 0xe0c07a, freight = v === 2, L = 4.5;
    truck(b, -1.45, 0.55); truck(b, 1.45, 0.55); b.box(0, DECK, 0, 1.5, 0.12, L, wood(0x5a4030)); for (const s of [1, -1]) { b.box(s * 0.74, DECK - 0.02, 0, 0.05, 0.16, L, iron(0x4a4440)); coupler(b, (s * L) / 2, s); }
    if (freight) {
      const W = wood(c, 0.13);
      for (const s of [1, -1]) { for (let i = 0; i < 19; i++) b.box(s * 0.74, 1.5, -2.1 + i * 0.2333, 0.05, 1.62, 0.225, W, { grain: 'y' }); for (const z of [-2.18, -0.6, 0.6, 2.18]) b.box(s * 0.77, 1.5, z, 0.06, 1.66, 0.09, wood(shade(c, 0.65))); for (const y of [0.74, 2.28]) b.box(s * 0.77, y, 0, 0.06, 0.1, 4.4, wood(shade(c, 0.65))); b.beam([s * 0.78, 0.78, -2.12], [s * 0.78, 2.24, -0.66], 0.04, 0.09, wood(shade(c, 0.7))); b.beam([s * 0.78, 0.78, 2.12], [s * 0.78, 2.24, 0.66], 0.04, 0.09, wood(shade(c, 0.7)));
        b.box(s * 0.8, 1.48, 0, 0.05, 1.5, 1.1, wood(shade(c, 1.12), 0.05), { grain: 'y' }); b.box(s * 0.83, 1.48, 0.42, 0.03, 0.3, 0.05, iron()); b.box(s * 0.82, 2.3, 0.3, 0.04, 0.05, 2.0, iron()); b.at(s * 0.808, 1.75, 1.42, () => picture(b, d, 'loco', 0, 0, 0, 0.36, 0.36), s * 90); }
      for (const s of [1, -1]) for (let i = 0; i < 6; i++) b.box(-0.62 + i * 0.248, 1.5, s * 2.2, 0.24, 1.62, 0.05, W, { grain: 'y' });
    } else {
      const p = paint(c, 0.35, 0.5), t = paint(trim, 0.4);
      for (const s of [1, -1]) {
        b.box(s * 0.71, 1.12, 0, 0.06, 0.9, 3.7, p); b.box(s * 0.71, 2.12, 0, 0.06, 0.3, 3.7, p); b.box(s * 0.74, 0.78, 0, 0.05, 0.07, 3.74, t); b.box(s * 0.74, 1.56, 0, 0.07, 0.07, 3.74, t); b.box(s * 0.74, 2.02, 0, 0.05, 0.05, 3.74, t);
        for (let i = 0; i <= 6; i++) b.box(s * 0.72, 1.78, -1.83 + i * 0.61, 0.075, 0.42, 0.12, p, { grain: 'y' });
        for (let i = 0; i < 6; i++) { const z = -1.525 + i * 0.61; b.box(s * 0.7, 1.79, z, 0.02, 0.4, 0.48, glassy(0xe8c47a, 0.12), { bevel: 0.003 }); b.box(s * 0.695, 1.93, z, 0.03, 0.13, 0.47, paint(0x8d3832)); b.box(s * 0.745, 1.17, z, 0.02, 0.5, 0.46, paint(shade(c, 1.16), 0.35), { bevel: 0.006 }); }
        b.at(s * 0.742, 2.15, 0, () => picture(b, d, 'express', 0, 0, 0, 2.6, 0.2), s * 90);
      }
      for (const s of [1, -1]) { b.box(0, 1.5, s * 1.84, 1.42, 1.66, 0.06, p); b.box(0, 1.36, s * 1.885, 0.56, 1.36, 0.04, wood(0x7a4f36)); b.box(0, 1.72, s * 1.91, 0.36, 0.42, 0.015, glassy(0xe8c47a, 0.12)); b.ball(0.2, 1.3, s * 1.92, 0.022, 0.022, 0.022, brass, 6); for (const x of [0.7, -0.7, 0.28, -0.28]) b.rod([x, DECK, s * 2.2], [x, 1.24, s * 2.2], 0.02, 0.02, 6, brass); for (const k of [1, -1]) b.rod([k * 0.28, 1.24, s * 2.2], [k * 0.7, 1.24, s * 2.2], 0.022, 0.022, 6, brass); for (let i = 0; i < 2; i++) for (const k of [1, -1]) b.box(k * 0.8, 0.22 + i * 0.2, s * 2.06, 0.22, 0.04, 0.3, iron()); }
    }
    const rf = surf(freight ? 0x6d5a4c : shade(c, 0.62), TEX.metal, { spec: 0.25, gloss: 0.35 }), ov = freight ? 2.28 : 2.34;
    const arch = (u: number, k = 1): [number, number] => { const a = (u - 0.5) * 2; return [a * 0.86 * k, 2.28 + 0.3 * Math.sqrt(Math.max(0, 1 - a * a * 0.92)) * k]; };
    b.sheet(18, 8, (u, t) => { const [x, y] = arch(u), z = (t * 2 - 1); return [x, y - 0.06 * Math.pow(Math.abs(z), 8), z * ov]; }, rf, { flip: true, uv: [2, 4.6] }); b.sheet(18, 1, (u, t) => { const [x, y] = arch(u, 0.985); return [x, y - 0.05, (t * 2 - 1) * (ov - 0.02)]; }, wood(0x4a3020)); for (const s of [1, -1]) { b.box(s * 0.85, 2.36, 0, 0.05, 0.08, ov * 2, freight ? wood(shade(c, 0.6)) : paint(trim, 0.4)); b.at(0, 0, s * ov, () => b.sheet(18, 1, (u, t) => { const [x, y] = arch(u); return [x, y - 0.05 - t * 0.09 * (freight ? 1 : 1), 0]; }, freight ? wood(shade(c, 0.6)) : paint(trim, 0.4))); }
    if (freight) { b.box(0, 2.63, 0, 0.34, 0.03, 4.4, wood(0x9a7a5c)); }
    else { b.box(0, 2.64, 0, 0.62, 0.22, 3.3, paint(c, 0.35)); for (const s of [1, -1]) for (let i = 0; i < 7; i++) b.box(s * 0.315, 2.65, -1.32 + i * 0.44, 0.012, 0.11, 0.3, glassy(0xe8c47a, 0.15), { bevel: 0.002 }); b.box(0, 2.77, 0, 0.78, 0.05, 3.5, rf); b.cyl(0.28, 2.5, 1.0, 0.055, 0.055, 0.4, 10, iron()); b.at(0.28, 2.9, 1.0, () => b.lathe([[0.1, 0], [0.02, 0.09], [0, 0.09]], 10, iron())); }
  } },
  rail_buffer: { variants: 1, build(b) {
    const c = wood(0x7a5540), red = paint(PAL.red);
    for (const s of [1, -1]) { b.box(s * 0.5, 0.45, 0, 0.18, 0.9, 0.2, c, { grain: 'y', bevel: 0.025 }); b.beam([s * 0.5, 0.75, -0.05], [s * 0.5, 0.05, -0.62], 0.13, 0.13, c, 0.02); b.push().move(s * 0.42, 0.62, 0.2).rotX(90); b.cyl(0, 0, 0, 0.07, 0.07, 0.12, 10, iron()); b.cyl(0, 0.12, 0, 0.15, 0.16, 0.05, 14, iron(0x6b6059)); b.pop(); }
    b.box(0, 0.62, 0.12, 1.5, 0.28, 0.16, red, { bevel: 0.03 }); for (let i = 0; i < 4; i++) b.at(-0.55 + i * 0.37, 0.62, 0.203, () => b.box(0, 0, 0, 0.14, 0.3, 0.01, paint(0xefe2c4)), 0, 0, 24); b.box(0, 0.9, 0.1, 1.5, 0.07, 0.24, wood(0x6d4a36)); b.at(0, 0.94, 0.1, () => lanternBody(b, 0.95)); void crate;
  } },
};
