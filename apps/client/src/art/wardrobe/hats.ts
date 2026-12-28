import type { CosmeticDef } from '@deadwood/game-data';
import { surf, type Builder, type Surf, type V3 } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { hexToNum, mix, shade } from '../materials/palette';
import { B, type Rest } from '../rig/skeleton';
import { smooth } from './body';

const felt = (c: number): Surf => surf(c, TEX.felt, { spec: 0.12, gloss: 0.3 });

/** Whether the hat covers the crown of the head, which flattens the hair underneath. */
export const hatCovers = (shape: string): boolean => shape !== 'none';

export function buildHat(b: Builder, def: CosmeticDef | undefined, rest: Rest): void {
  if (!def || def.shape === 'none') return;
  const c0 = hexToNum(def.colors[0] ?? '#7a4a2b'), c1 = hexToNum(def.colors[1] ?? def.colors[0] ?? '#3a241a');
  const bd = rest.build, R = bd.head, rx = R * bd.headW * 0.9, rz = R * 0.93;
  const o = rest.joint.hat;
  b.boneId = B.hat;
  const gold = def.id === 'hat_golden';
  const main: Surf = gold ? surf(c0, TEX.metal, { metal: 0.65, gloss: 0.7, spec: 0.9 }) : def.id === 'hat_straw' ? surf(c0, TEX.hay, { spec: 0.1, s: 1.6 }) : felt(c0);
  const under: Surf = { ...main, c: shade(c0, 0.62) };
  const band: Surf = surf(c1, TEX.leather, { spec: 0.35, gloss: 0.5 });
  b.push().move(o.x, o.y, o.z).rotX(-7);

  /** Closed brim with real thickness. `lift(a, r)` shapes the curl; r is 0 at the crown and 1 at the edge. */
  const brim = (w: number, lift: (a: number, r: number) => number, thick = 0.011, wx = 1, wz = 1): void => {
    const at = (u: number, r: number, dy: number): [number, number, number] => {
      const a = u * 6.2832;
      return [Math.sin(a) * (rx + w * r * wx), lift(a, r) + dy, Math.cos(a) * (rz + w * r * wz)];
    };
    b.sheet(40, 8, (u, v) => at(u, v, thick * (1 - v * 0.5)), main, { closed: true, uv: [2, 0.3], flip: true });
    b.sheet(40, 8, (u, v) => at(u, v, -thick * (1 - v * 0.5)), under, { closed: true, uv: [2, 0.3] });
    const edge: V3[] = [];
    for (let i = 0; i <= 28; i++) edge.push(at(i / 28, 1, 0));
    b.tube(edge, () => thick * 0.78, 6, { ...main, c: shade(c0, 1.12) }, { steps: 44 });
  };
  /** Crown from a height profile: `r(v)` relative radius, plus a dent function in local space. */
  const crown = (h: number, r: (v: number) => number, dent: (x: number, z: number, top: number) => number, s: Surf = main): void => {
    b.sheet(36, 16, (u, v) => {
      const a = u * 6.2832;
      // v up to .7 climbs the wall; the rest closes the top
      const wall = Math.min(1, v / 0.68), top = Math.max(0, (v - 0.68) / 0.32);
      const q = r(wall) * Math.cos(top * 1.5708), x = Math.sin(a) * rx * q, z = Math.cos(a) * rz * q;
      const y = h * (wall * 0.86 + Math.sin(top * 1.5708) * 0.14);
      return [x, y - 0.012 + dent(x / rx, z / rz, smooth(0.45, 1, wall)), z];
    }, s, { closed: true, uv: [1.6, 0.6] });
  };
  const ring = (y: number, h: number, k: number, s: Surf, k2 = k): void => {
    b.sheet(36, 4, (u, v) => { const a = u * 6.2832, q = (k + (k2 - k) * v) + 0.03 * Math.sin(v * 3.1416); return [Math.sin(a) * rx * q, y + h * v, Math.cos(a) * rz * q]; }, s, { closed: true, uv: [1.6, 0.05] });
  };
  const cowboyLift = (side: number, dip: number) => (a: number, r: number): number => Math.pow(Math.abs(Math.sin(a)), 2.4) * side * r * r - Math.pow(Math.abs(Math.cos(a)), 3) * dip * r * r + 0.012 * r;

  switch (def.shape) {
    case 'cattleman': {
      const wide = def.id === 'hat_straw' ? 0.2 : 0.18;
      brim(wide, cowboyLift(0.105, 0.012), 0.012, 0.92, 1.02);
      // Centre crease and two front pinches.
      crown(0.21, (v) => 1.0 - 0.13 * v - 0.05 * v * v, (x, z, t) => t * (-0.062 * Math.exp(-(x * x) / 0.05) * (1 - 0.25 * z) - 0.03 * Math.exp(-(Math.pow(Math.abs(x) - 0.62, 2) + Math.pow(z - 0.55, 2)) / 0.05) + 0.018 * z * -0.4));
      ring(0.004, 0.036, 1.015, band, 0.995);
      b.box(rx * 0.985, 0.024, 0.02, 0.018, 0.03, 0.034, surf(gold ? 0xfff0b0 : 0xd4ad71, TEX.metal, { metal: 0.8, gloss: 0.8, spec: 0.9 }));
      break;
    }
    case 'flat':
      brim(0.165, (a, r) => 0.01 * r + 0.012 * Math.pow(Math.abs(Math.sin(a)), 2) * r, 0.01);
      crown(0.15, (v) => 1.0 - 0.06 * v, (x, z, t) => t * (x * x + z * z < 0.62 ? -0.026 : 0) * smooth(0.95, 0.5, x * x + z * z));
      ring(0.002, 0.046, 1.012, surf(c1, TEX.cloth, { spec: 0.35, gloss: 0.5 }));
      b.ball(-rx * 0.98, 0.04, 0.06, 0.014, 0.028, 0.034, surf(shade(c1, 1.2), TEX.cloth), 8);
      break;
    case 'bowler':
      brim(0.085, (a, r) => 0.05 * r * r * (0.45 + 0.55 * Math.pow(Math.abs(Math.sin(a)), 2)), 0.011);
      b.sheet(32, 12, (u, v) => { const a = u * 6.2832, t = v * 1.5708, q = Math.pow(Math.max(0, Math.cos(t)), 0.72); return [Math.sin(a) * rx * 1.01 * q, Math.sin(t) * 0.185 - 0.008, Math.cos(a) * rz * 1.01 * q]; }, main, { closed: true, uv: [1.6, 0.4] });
      ring(0.004, 0.036, 1.025, surf(c1, TEX.cloth, { spec: 0.3 }), 1.01);
      break;
    case 'sombrero': {
      brim(0.33, (_a, r) => -0.03 * Math.sin(r * 3.1) + 0.12 * Math.pow(r, 5), 0.014);
      crown(0.27, (v) => 1.0 - 0.34 * v - 0.12 * v * v, (_x, z, t) => -0.02 * t * z);
      ring(0.004, 0.05, 1.02, surf(c1, TEX.carpet, { s: 3 }), 0.965);
      const trim = surf(mix(c1, 0xe8d8b8, 0.75), TEX.cloth);
      for (let i = 0; i < 24; i++) { const a = (i / 24) * 6.2832; b.ball(Math.sin(a) * (rx + 0.335), 0.09, Math.cos(a) * (rz + 0.335), 0.016, 0.016, 0.016, i % 2 ? trim : surf(c1, TEX.cloth), 6); }
      for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832; b.ball(Math.sin(a) * (rx + 0.2), 0.012, Math.cos(a) * (rz + 0.2), 0.02, 0.006, 0.02, trim, 6); }
      break;
    }
    case 'top':
      brim(0.095, (a, r) => 0.04 * r * r * Math.pow(Math.abs(Math.sin(a)), 1.6), 0.01);
      b.lathe([[rx, 0], [rx * 0.95, 0.12], [rx * 1.05, 0.265], [rx * 1.03, 0.275], [0, 0.272]], 32, surf(c0, TEX.felt, { spec: 0.55, gloss: 0.6 }), { sz: rz / rx });
      ring(0.003, 0.055, 1.012, surf(c1, TEX.cloth, { spec: 0.45, gloss: 0.6 }), 0.99);
      break;
    case 'bonnet': {
      // Fabric hood that frames the face, gathered at the back.
      const cl = surf(c0, TEX.cloth, { spec: 0.08 }), tr = surf(c1, TEX.cloth, { spec: 0.2 });
      b.move(0, -R * 0.55, 0.0);
      b.sheet(30, 12, (u, v) => {
        const a = (u - 0.5) * 4.5, t = v * 1.6;
        const k = 1.1 + 0.05 * Math.sin(v * 3.14), gather = 1 + 0.02 * Math.sin(a * 16) * smooth(0.45, 1, v);
        return [Math.sin(a) * R * bd.headW * k * Math.cos(Math.max(0, t - 0.45)) * gather, Math.cos(a) * R * 1.12 * k * Math.cos(Math.max(0, t - 0.45)) * gather, R * (0.4 - v * 1.45)];
      }, cl, { uv: [2, 0.6] });
      const fr = (r0: number, r1: number, z0: number, z1: number, s: Surf): void => b.sheet(48, 4, (u, v) => {
        const a = (u - 0.5) * 4.5, w = 1 + 0.035 * Math.sin(a * 13) * v, r = (r0 + (r1 - r0) * v) * w;
        return [Math.sin(a) * R * bd.headW * r, Math.cos(a) * R * 1.12 * r, R * (z0 + (z1 - z0) * v)];
      }, s, { uv: [2, 0.2] });
      fr(1.1, 1.42, 0.38, 0.72, cl);
      fr(1.13, 1.2, 0.34, 0.42, tr);
      for (const s of [1, -1]) b.tube([[s * R * 0.85, -R * 0.55, R * 0.42], [s * R * 0.6, -R * 0.95, R * 0.55], [s * 0.014, -R * 1.16, R * 0.62]], () => 0.013, 7, tr, { flat: 0.5 });
      for (const s of [1, -1]) b.ball(s * 0.04, -R * 1.17, R * 0.66, 0.036, 0.022, 0.014, tr, 8);
      break;
    }
    case 'coonskin': {
      const fur = surf(c0, TEX.hair, { s: 1.6 }), dark = surf(c1, TEX.hair, { s: 1.6 });
      b.move(0, -0.03, 0);
      b.sheet(34, 12, (u, v) => { const a = u * 6.2832, t = Math.pow(v, 1.2) * 1.5708, q = Math.pow(Math.max(0, Math.cos(t)), 0.42) * (1.1 + 0.035 * Math.sin(a * 13 + v * 9)); return [Math.sin(a) * rx * q, Math.sin(t) * 0.16 - 0.02, Math.cos(a) * rz * q]; }, fur, { closed: true, uv: [1.5, 0.4] });
      for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.2832; b.ball(Math.sin(a) * rx * 1.12, 0.0 + b.rnd.j(0.01), Math.cos(a) * rz * 1.12, 0.03, 0.036, 0.03, i % 3 ? fur : dark, 6); }
      b.boneId = B.hair;
      const tail: V3[] = [[0.08, 0.0, -rz * 1.05], [0.12, -0.08, -rz * 1.4], [0.13, -0.22, -rz * 1.42], [0.1, -0.36, -rz * 1.25]];
      b.tube(tail, (t) => 0.05 * Math.pow(Math.sin(0.25 + t * 2.75), 0.6), 10, fur, { steps: 18 });
      for (const t of [0.35, 0.6, 0.85]) { const i = t * 3, k = Math.floor(i), f = i - k, p = tail[k]!, q = tail[Math.min(3, k + 1)]!; b.ball(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, 0.053, 0.02, 0.053, dark, 8); }
      break;
    }
    case 'cap': {
      b.lathe([[rx * 1.02, -0.01], [rx * 1.05, 0.045], [rx * 1.16, 0.105], [rx * 1.12, 0.122], [0, 0.13]], 30, felt(c0), { sz: rz / rx });
      ring(-0.006, 0.05, 1.045, surf(shade(c0, 0.6), TEX.cloth), 1.06);
      ring(0.012, 0.012, 1.065, surf(c1, TEX.metal, { metal: 0.7, gloss: 0.7, spec: 0.8 }), 1.07);
      // visor
      b.sheet(18, 5, (u, v) => { const a = (u - 0.5) * 2.1, r = 1.02 + v * 0.42 * Math.cos(a * 0.72); return [Math.sin(a) * rx * (1.02 + v * 0.1), 0.0 - v * 0.03 + 0.012 * Math.cos(a), Math.cos(a) * rz * r]; }, surf(0x1c1a1a, TEX.leather, { spec: 0.8, gloss: 0.8 }), { flip: true });
      b.ball(0, 0.066, rz * 1.12, 0.026, 0.026, 0.012, surf(c1, TEX.metal, { metal: 0.8, gloss: 0.8, spec: 0.9 }), 10);
      break;
    }
    case 'feathered': {
      brim(0.21, (a, r) => (Math.sin(a) > 0 ? 0.17 * Math.pow(Math.sin(a), 2) : 0.02 * Math.pow(Math.sin(a), 2)) * r * r - 0.012 * r, 0.011);
      crown(0.17, (v) => 1.0 - 0.1 * v, (x, z, t) => t * -0.04 * Math.exp(-(x * x) / 0.06) * (1 - 0.3 * z));
      ring(0.004, 0.04, 1.015, surf(shade(c0, 0.55), TEX.cloth, { spec: 0.3 }));
      for (const [col, len, sw] of [[c1, 0.34, 0], [mix(c1, 0xf3ead8, 0.6), 0.27, 0.05]] as const) {
        const spine = (t: number): V3 => [rx * 0.9 + 0.02 + Math.sin(t * 1.5) * (0.13 + sw), 0.03 + len * Math.sin(t * 1.35) * 0.8, 0.06 - sw - t * len * 0.75];
        b.sheet(8, 18, (u, v) => { const p = spine(v), w = 0.046 * Math.pow(Math.sin(0.12 + v * 2.9), 0.55) * (1 + 0.14 * Math.sin(v * 46)), q = u * 2 - 1; return [p[0] + q * w * 0.75, p[1] + q * w * 0.55 + 0.01 * (1 - q * q), p[2] + q * w * 0.45 + 0.012 * (1 - q * q)]; }, surf(col, TEX.hair, { spec: 0.15 }));
        b.tube([spine(0), spine(0.35), spine(0.7), spine(0.98)], (t) => 0.006 * (1 - t * 0.7), 5, surf(0xe8d8b8), { steps: 8 });
      }
      b.ball(rx, 0.03, 0.05, 0.022, 0.022, 0.022, surf(0xd4ad71, TEX.metal, { metal: 0.8, gloss: 0.8, spec: 0.9 }), 8);
      break;
    }
  }
  b.pop();
}
