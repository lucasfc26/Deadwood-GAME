import { STOREY } from '@deadwood/shared';
import { surf, type Builder, type Surf, type V2 } from '../geometry/builder';
import type { Decals } from '../materials/decals';
import { TEX } from '../materials/layers';
import { PAL, mix, shade } from '../materials/palette';
import { brass, cloth, coat, decal, flower, glassy, iron, paint, picture, stone, wood } from '../props/kit';
import { DOOR_H, DOOR_W, WIN_W, WIN_Y0, WIN_Y1, type Opening } from './plan';

export type WallKind = 'clap' | 'board' | 'stone' | 'brick' | 'log' | 'plaster';
interface Hole { u0: number; u1: number; y0: number; y1: number }

export function holesOf(list: readonly Opening[]): Hole[] {
  return list.map((o) => {
    const y = o.level * STOREY, c = o.u + 0.5;
    return o.type === 'door' ? { u0: c - DOOR_W / 2 - 0.02, u1: c + DOOR_W / 2 + 0.02, y0: y, y1: y + DOOR_H + 0.02 } : { u0: c - WIN_W / 2, u1: c + WIN_W / 2, y0: y + WIN_Y0, y1: y + WIN_Y1 };
  });
}
/** Uncovered spans of [a, b] along a row between y0 and y1. */
function spans(holes: readonly Hole[], a: number, b: number, y0: number, y1: number): V2[] {
  const cut = holes.filter((h) => h.y0 < y1 - 0.02 && h.y1 > y0 + 0.02).sort((p, q) => p.u0 - q.u0);
  const out: V2[] = [];
  let u = a;
  for (const h of cut) { if (h.u0 > u + 0.01) out.push([u, Math.min(b, h.u0)]); u = Math.max(u, h.u1); }
  if (b > u + 0.01) out.push([u, b]);
  return out;
}

/** Cladding of a rectangular wall [0,w] x [y0,y1] in face space, real boards and blocks rather than a texture. */
export function cladding(b: Builder, kind: WallKind, c: number, w: number, y0: number, y1: number, holes: readonly Hole[], wear = 0.12): void {
  const H = y1 - y0;
  if (kind === 'board') {
    // vertical planks with battens
    const n = Math.max(2, Math.round(w / 0.27)), pw = w / n;
    for (let i = 0; i < n; i++) {
      const a = i * pw, bare = b.rnd.chance(wear), s = bare ? wood(mix(c, 0xb9a48a, 0.4), wear) : coat(c, 0.06);
      const cuts = holes.filter((h) => h.u0 < a + pw * 0.6 && h.u1 > a + pw * 0.4).sort((p, q) => p.y0 - q.y0);
      let y = y0;
      for (const h of [...cuts, { u0: 0, u1: 0, y0: y1, y1: y1 }]) { if (h.y0 > y + 0.03) b.box(a + pw / 2, (y + h.y0) / 2, -0.03 + b.rnd.next() * 0.012, pw - 0.012, h.y0 - y, 0.06, s, { grain: 'y', bevel: 0.012 }); y = Math.max(y, h.y1); }
    }
  } else if (kind === 'clap') {
    const n = Math.round(H / 0.215), ph = H / n;
    for (let r = 0; r < n; r++) {
      const y = y0 + r * ph;
      for (const [a, e] of spans(holes, 0, w, y, y + ph)) {
        // long rows are made of a couple of boards
        const parts = e - a > 3.4 ? 2 : 1;
        for (let k = 0; k < parts; k++) {
          const p0 = a + ((e - a) * k) / parts, p1 = a + ((e - a) * (k + 1)) / parts;
          const bare = b.rnd.chance(wear * 0.5);
          b.box((p0 + p1) / 2, y + ph / 2, -0.025, p1 - p0 - 0.006, ph * 1.02, 0.05, bare ? wood(mix(c, 0xa58c70, 0.5), 0.1) : coat(c, 0.045), { bevel: 0.01, tz: 0.35, skewZ: -0.012 });
          // shade under the lip of the board above
          if (r < n - 1) b.quad([p0, y + ph - 0.03, 0.004], [p1, y + ph - 0.03, 0.004], [p1, y + ph + 0.004, 0.006], [p0, y + ph + 0.004, 0.006], paint(shade(c, 0.5)));
        }
      }
    }
  } else if (kind === 'stone' || kind === 'brick') {
    const ch = kind === 'stone' ? 0.33 : 0.65, n = Math.round(H / ch), ph = H / n;
    for (let r = 0; r < n; r++) {
      const y = y0 + r * ph;
      for (const [a, e] of spans(holes, 0, w, y, y + ph)) {
        if (kind === 'brick') { b.box((a + e) / 2, y + ph / 2, -0.04, e - a, ph + 0.002, 0.08, surf(c, TEX.brick, { spec: 0.08, jit: 0.02 }), { bevel: 0.002 }); continue; }
        const m = Math.max(1, Math.round((e - a) / 0.62)), off = r % 2 ? 0.5 : 0;
        for (let i = -1; i <= m; i++) {
          const p0 = Math.max(a, a + ((i + off) * (e - a)) / m), p1 = Math.min(e, a + ((i + 1 + off) * (e - a)) / m);
          if (p1 - p0 < 0.04) continue;
          b.box((p0 + p1) / 2, y + ph / 2, -0.04 + b.rnd.next() * 0.02, p1 - p0 - 0.012, ph - 0.012, 0.09, stone(shade(c, b.rnd.range(0.9, 1.08))), { bevel: 0.022 });
        }
      }
    }
  } else if (kind === 'log') {
    const n = Math.round(H / 0.26), ph = H / n;
    for (let r = 0; r < n; r++) {
      const y = y0 + (r + 0.5) * ph;
      for (const [a, e] of spans(holes, -0.1, w + 0.1, y - ph / 2, y + ph / 2)) {
        b.push().move((a + e) / 2, y, -0.05).rotZ(90);
        b.cyl(0, -(e - a) / 2, 0, ph * 0.54, ph * 0.52, e - a, 10, surf(shade(c, b.rnd.range(0.88, 1.08)), TEX.bark, { spec: 0.06, jit: 0.05 }), 0.02);
        b.pop();
      }
    }
  } else {
    const n = 6, ph = H / n;
    for (let r = 0; r < n; r++) for (const [a, e] of spans(holes, 0, w, y0 + r * ph, y0 + (r + 1) * ph)) b.box((a + e) / 2, y0 + (r + 0.5) * ph, -0.03, e - a, ph + 0.002, 0.07, surf(c, TEX.plaster, { spec: 0.05 }), { bevel: 0.001 });
    for (let i = 0; i < Math.round(w * 0.5); i++) { // fallen plaster shows the bricks
      const u = b.rnd.range(0.3, w - 0.3), y = y0 + b.rnd.next() * b.rnd.next() * H * 0.8, r = b.rnd.range(0.1, 0.24);
      if (holes.some((h) => u > h.u0 - 0.35 && u < h.u1 + 0.35 && y > h.y0 - 0.35 && y < h.y1 + 0.35)) continue;
      const o: V2[] = []; for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283, q = r * b.rnd.range(0.7, 1.15); o.push([Math.cos(a) * q * 1.3, Math.sin(a) * q]); }
      b.at(u, y, 0.006, () => b.slab(o, 0.01, surf(0xa8604a, TEX.brick, { spec: 0.05 }), { bevel: 0.004, back: false }));
    }
  }
}

export interface WindowStyle { frame: number; shutters?: number; bars?: boolean; hood?: 'flat' | 'peak' | 'arch'; box?: boolean; curtain?: number; glass?: string }
/** Window centred at u + 0.5 of a face; its panes sit slightly inside the wall. */
export function windowUnit(b: Builder, d: Decals, u: number, y: number, s: WindowStyle, pane: Builder = b): void {
  const c = u + 0.5, w = WIN_W, y0 = y + WIN_Y0, y1 = y + WIN_Y1, h = y1 - y0, m = (y0 + y1) / 2, f = coat(s.frame, 0.04, { spec: 0.2 });
  pane.box(c, m, -0.1, w, h, 0.02, paint(0x2c2420), { bevel: 0.001 });
  if (s.glass) picture(pane, d, s.glass, c, m, -0.075, w - 0.04, h - 0.04);
  else {
    pane.box(c, m, -0.075, w - 0.04, h - 0.04, 0.012, glassy(0x5d7478), { bevel: 0.001 });
    // warm depth behind the glass and curtains
    pane.quad([c - w / 2, y0, -0.066], [c + w / 2, y0, -0.066], [c + w / 2, y0 + h * 0.45, -0.066], [c - w / 2, y0 + h * 0.45, -0.066], glassy(0x46443f));
    const cu = cloth(s.curtain ?? 0xe6d6b4);
    for (const k of [1, -1]) pane.sheet(8, 6, (p, t) => { const tie = 0.3 + 0.7 * Math.pow(Math.abs(t - 0.42) * 1.72, 0.8); return [c + k * (w / 2 - 0.02 - p * 0.24 * Math.min(1, tie)), y0 + 0.03 + (h - 0.06) * t, -0.058 + 0.012 * Math.sin(p * 17)]; }, cu, { tone: (p) => 0.82 + 0.2 * Math.sin(p * 17) });
  }
  b.box(c, m, -0.045, 0.035, h, 0.035, f, { grain: 'y', bevel: 0.006 }); b.box(c, y0 + h * 0.56, -0.045, w, 0.04, 0.035, f, { bevel: 0.006 });
  for (const k of [1, -1]) b.box(c + k * (w / 2 + 0.035), m, 0.012, 0.1, h + 0.08, 0.07, f, { grain: 'y', bevel: 0.014 });
  // Whole rows of boards and blocks are cut around the hole: these panels close what is left above and below the frame.
  for (const yy of [y0 - 0.17, y1 + 0.15]) b.box(c, yy, -0.03, w + 0.04, 0.34, 0.05, f, { bevel: 0.006 });
  b.box(c, y0 - 0.05, 0.045, w + 0.26, 0.075, 0.16, f, { bevel: 0.016 });
  b.box(c, y1 + 0.05, 0.02, w + 0.2, 0.11, 0.085, f, { bevel: 0.014 });
  if (s.hood === 'flat' || !s.hood) b.box(c, y1 + 0.125, 0.05, w + 0.32, 0.045, 0.16, f, { bevel: 0.012 });
  else if (s.hood === 'peak') b.at(c, y1 + 0.1, 0.03, () => b.slab([[-w / 2 - 0.16, 0], [w / 2 + 0.16, 0], [0, 0.24]], 0.12, f, { bevel: 0.016 }));
  else b.at(c, y1 + 0.02, 0.02, () => { const o: V2[] = [[-w / 2 - 0.1, 0], [w / 2 + 0.1, 0]]; for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI; o.push([Math.cos(a) * (w / 2 + 0.1), 0.1 + Math.sin(a) * 0.2]); } b.slab(o, 0.09, f, { bevel: 0.016 }); });
  if (s.shutters !== undefined) for (const k of [1, -1]) b.at(c + k * (w / 2 + 0.23), m, 0.03, () => {
    const q = coat(s.shutters as number, 0.05); b.box(0, 0, 0, 0.27, h, 0.03, wood(shade(s.shutters as number, 0.72)), { bevel: 0.006 });
    for (const x of [-0.115, 0.115]) b.box(x, 0, 0.012, 0.045, h, 0.04, q, { grain: 'y', bevel: 0.008 }); for (const yy of [-h / 2 + 0.03, 0, h / 2 - 0.03]) b.box(0, yy, 0.012, 0.27, 0.055, 0.04, q, { bevel: 0.008 });
    for (let i = 0; i < 9; i++) { const yy = -h / 2 + 0.1 + (i / 9) * (h - 0.12); if (Math.abs(yy) > 0.04) b.at(0, yy, 0.012, () => b.box(0, 0, 0, 0.19, 0.055, 0.012, q, { bevel: 0.003 }), 0, -28); }
  }, 0, 0, b.rnd.chance(0.16) ? b.rnd.j(5) : 0);
  if (s.bars) { for (let i = 0; i < 5; i++) b.rod([c - w / 2 + 0.07 + (i * (w - 0.14)) / 4, y0 - 0.02, 0.05], [c - w / 2 + 0.07 + (i * (w - 0.14)) / 4, y1 + 0.02, 0.05], 0.017, 0.017, 6, iron(0x3f3a36)); for (const q of [0.25, 0.75]) b.box(c, y0 + h * q, 0.05, w + 0.04, 0.035, 0.022, iron(0x3f3a36), { bevel: 0.005 }); }
  if (s.box) { b.box(c, y0 - 0.12, 0.13, w + 0.12, 0.13, 0.17, wood(shade(s.frame, 0.8))); for (let i = 0; i < 7; i++) { const x = c - w / 2 + 0.04 + i * 0.105; b.ball(x, y0 - 0.03, 0.14, 0.065, 0.05, 0.06, surf(PAL.leaf, TEX.grass, { jit: 0.1 }), 8); flower(b, x, y0 - 0.02, 0.15 + b.rnd.j(0.03), b.rnd.range(0.05, 0.11), b.rnd.pick([0xd8674a, 0xe9b949, 0xf0e4c4, 0xd98096])); } }
}

/** Casing and dark reveal of a doorway. */
export function doorFrame(b: Builder, u: number, y: number, c: number, o: { depth?: number; hood?: boolean; reveal?: boolean; thick?: number } = {}): void {
  const m = u + 0.5, f = coat(c, 0.05, { spec: 0.2 }), t = o.thick ?? 0.11;
  for (const k of [1, -1]) b.box(m + k * (DOOR_W / 2 + t / 2 - 0.02), y + DOOR_H / 2, 0.0, t, DOOR_H + 0.04, 0.2, f, { grain: 'y', bevel: 0.016 });
  b.box(m, y + DOOR_H + 0.06, 0.0, DOOR_W + t * 2 + 0.02, 0.14, 0.21, f, { bevel: 0.016 });
  if (o.hood) b.box(m, y + DOOR_H + 0.155, 0.05, DOOR_W + 0.4, 0.05, 0.28, f, { bevel: 0.014 });
  if (o.reveal) {
    const dark = paint(0x1e1511), z = -0.95;
    b.quad([m - 0.44, y + 0.02, z], [m + 0.44, y + 0.02, z], [m + 0.44, y + DOOR_H, z], [m - 0.44, y + DOOR_H, z], dark);
    b.quad([m - 0.44, y + 0.012, 0], [m + 0.44, y + 0.012, 0], [m + 0.44, y + 0.012, z], [m - 0.44, y + 0.012, z], wood(0x5f4433));
    for (const k of [1, -1]) b.quad([m + k * 0.44, y, 0], [m + k * 0.44, y, z], [m + k * 0.44, y + DOOR_H, z], [m + k * 0.44, y + DOOR_H, 0], paint(0x33251d));
    b.quad([m - 0.44, y + DOOR_H, 0], [m + 0.44, y + DOOR_H, 0], [m + 0.44, y + DOOR_H, z], [m - 0.44, y + DOOR_H, z], dark);
  }
}
export type DoorStyle = 'wood' | 'batwing' | 'bars' | 'metal' | 'double';
/** One leaf hinged at the origin, extending along +x, front towards +z. */
function leaf(b: Builder, w: number, h: number, style: DoorStyle, c: number, flip: boolean): void {
  if (style === 'bars') {
    const s = iron(0x4c4641); for (const x of [0.025, w - 0.025]) b.box(x, h / 2, 0, 0.05, h, 0.04, s, { grain: 'y' }); for (const y of [0.04, h * 0.42, h - 0.04]) b.box(w / 2, y, 0, w, 0.06, 0.035, s); const n = Math.round(w / 0.12); for (let i = 1; i < n; i++) b.rod([(i / n) * w, 0.03, 0], [(i / n) * w, h - 0.03, 0], 0.014, 0.014, 6, s); b.box(w - 0.1, h * 0.46, 0.02, 0.14, 0.2, 0.05, iron(0x6b625a)); b.ball(w - 0.1, h * 0.46, 0.05, 0.02, 0.02, 0.02, brass, 7);
    return;
  }
  if (style === 'metal') {
    const s = surf(0x5a6468, TEX.metal, { spec: 0.6, gloss: 0.6, metal: 0.3 }); b.box(w / 2, h / 2, 0, w, h, 0.14, s, { bevel: 0.03 }); b.box(w / 2, h / 2, 0.075, w - 0.16, h - 0.16, 0.02, surf(0x6f7a7e, TEX.metal, { spec: 0.6, gloss: 0.6, metal: 0.3 })); for (let i = 0; i < 7; i++) for (const x of [0.05, w - 0.05]) b.ball(x, 0.12 + (i / 6) * (h - 0.24), 0.075, 0.018, 0.018, 0.012, brass, 6);
    b.push().move(w * 0.52, h * 0.52, 0.09).rotX(90); b.cyl(0, 0, 0, 0.07, 0.06, 0.07, 14, brass); b.pop(); for (let i = 0; i < 3; i++) { const a = i * 1.047; b.rod([w * 0.52 - Math.cos(a) * 0.19, h * 0.52 - Math.sin(a) * 0.19, 0.14], [w * 0.52 + Math.cos(a) * 0.19, h * 0.52 + Math.sin(a) * 0.19, 0.14], 0.013, 0.013, 6, brass); }
    b.push().move(w * 0.52, h * 0.52, 0.14).rotX(90); b.lathe([[0.16, -0.012], [0.185, 0], [0.16, 0.012]], 22, brass); b.pop(); return;
  }
  if (style === 'batwing') {
    const y0 = 0.52, H = 0.98, q = wood(c, 0.05, { spec: 0.25 });
    for (const x of [0.025, w - 0.03]) b.box(x, y0 + H / 2 + (x > w / 2 ? 0.03 : -0.02), 0, 0.05, H - (x > w / 2 ? 0 : 0.08), 0.04, q, { grain: 'y' }); b.box(w / 2, y0 + 0.05, 0, w, 0.07, 0.04, q); b.box(w / 2, y0 + H * 0.5, 0, w, 0.05, 0.04, q);
    b.at(w / 2, y0 + H - 0.05, 0, () => b.slab([[-w / 2, -0.03], [w / 2, -0.03], [w / 2, 0.13], [w * 0.2, 0.09], [-w * 0.1, 0.01], [-w / 2, 0.03]], 0.04, q, { bevel: 0.01 }));
    for (let i = 0; i < 9; i++) if (i !== 4) b.at(w / 2, y0 + 0.12 + i * 0.095, 0, () => b.box(0, 0, 0, w - 0.08, 0.075, 0.012, q, { bevel: 0.003 }), 0, -30);
    return;
  }
  const s = coat(c, 0.06, { spec: 0.22 }), dk = wood(shade(c, 0.74), 0.04); b.box(w / 2, h / 2, -0.008, w, h, 0.04, dk);
  const fw = 0.1; for (const x of [fw / 2, w - fw / 2]) b.box(x, h / 2, 0.008, fw, h, 0.05, s, { grain: 'y', bevel: 0.01 }); for (const y of [0.09, h * 0.44, h - 0.06]) b.box(w / 2, y, 0.008, w, y < 0.2 ? 0.18 : 0.12, 0.052, s, { bevel: 0.01 });
  if (w > 0.6) { b.box(w / 2, h * 0.22 + 0.04, 0.012, 0.09, h * 0.32, 0.04, s, { grain: 'y', bevel: 0.01 }); b.box(w / 2, h * 0.71, 0.0, w - fw * 2 - 0.02, h * 0.36, 0.02, glassy(0x5d7478), { bevel: 0.002 }); b.box(w / 2, h * 0.71, 0.014, 0.03, h * 0.38, 0.03, s, { grain: 'y', bevel: 0.006 }); b.box(w / 2, h * 0.71, 0.014, w - 0.2, 0.03, 0.03, s, { bevel: 0.006 }); }
  else b.box(w / 2, h * 0.7, 0.002, w - fw * 2 + 0.01, h * 0.4, 0.03, wood(shade(c, 0.88), 0.04), { grain: 'y' });
  const kx = w - 0.065; void flip; b.ball(kx, h * 0.46, 0.06, 0.028, 0.028, 0.028, brass, 8); b.box(kx, h * 0.46, 0.036, 0.05, 0.12, 0.01, brass, { bevel: 0.003 });
}
/** Leaves of a door in face space. Hinged on the right as seen from outside; `open` swings them inside (-z). */
export function doorLeaves(b: Builder, u: number, y: number, style: DoorStyle, c: number, open: boolean, angle = 86): void {
  const two = style === 'double' || style === 'batwing', w = two ? DOOR_W / 2 - 0.008 : DOOR_W - 0.02, h = DOOR_H - 0.03, m = u + 0.5;
  const a = open ? angle : 0;
  // right leaf: local +x runs towards the left jamb
  b.at(m + DOOR_W / 2 - 0.01, y + 0.02, -0.02, () => { b.push().scale(-1, 1, 1); leaf(b, w, h, style, c, true); b.pop(); }, -a);
  if (two) b.at(m - DOOR_W / 2 + 0.01, y + 0.02, -0.02, () => leaf(b, w, h, style, c, false), a);
}

/**
 * Shingled plane between an eave line and a ridge line, laid in overlapping courses with a thick lower lip.
 * Points in builder space; `e0->e1` is the eave, `r0->r1` the ridge.
 */
export function shingles(b: Builder, e0: readonly [number, number, number], e1: readonly [number, number, number], r1: readonly [number, number, number], r0: readonly [number, number, number], c: number, o: { tin?: boolean; course?: number } = {}): void {
  const L = Math.hypot((r0[0] + r1[0] - e0[0] - e1[0]) / 2, (r0[1] + r1[1] - e0[1] - e1[1]) / 2, (r0[2] + r1[2] - e0[2] - e1[2]) / 2);
  const n = o.tin ? 2 : Math.max(2, Math.round(L / (o.course ?? 0.36))), rv = 1 / (8 * 0.42);
  const P = (t: number, u: number): [number, number, number] => {
    const q = (i: 0 | 1 | 2): number => { const a = e0[i] + (e1[i] - e0[i]) * u, r = r0[i] + (r1[i] - r0[i]) * u; return a + (r - a) * t; };
    return [q(0), q(1), q(2)];
  };
  const ux = e1[0] - e0[0], uy = e1[1] - e0[1], uz = e1[2] - e0[2], vx = r0[0] - e0[0], vy = r0[1] - e0[1], vz = r0[2] - e0[2];
  let N: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const l = Math.hypot(...N) || 1; N = [N[0] / l, N[1] / l, N[2] / l]; if (N[1] < 0) N = [-N[0], -N[1], -N[2]];
  const off = (p: [number, number, number], k: number): [number, number, number] => [p[0] + N[0] * k, p[1] + N[1] * k, p[2] + N[2] * k];
  const W = Math.hypot(ux, uy, uz), seg = Math.max(1, Math.round(W / 1.1));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = Math.min(1, (i + 1.12) / n), lip = o.tin ? 0.03 : 0.055;
    for (let k = 0; k < seg; k++) {
      const u0 = k / seg, u1 = (k + 1) / seg, j0 = o.tin ? 0 : b.rnd.j(0.006);
      const s = o.tin ? surf(c, TEX.metal, { spec: 0.3, gloss: 0.4, jit: 0.05 }) : surf(b.rnd.chance(0.09) ? mix(c, 0xc09a70, 0.3) : c, TEX.shingle, { spec: 0.06, jit: 0.045 });
      const a = off(P(t0, u0), lip + j0), e = off(P(t0, u1), lip + j0), f = off(P(t1, u1), 0.012), g = off(P(t1, u0), 0.012);
      const w0 = u0 * W, w1 = u1 * W;
      b.quad(a, e, f, g, s, o.tin ? [w0, t0 * L, w1, t1 * L] : [w0, i * rv, w1, (i + (t1 - t0) * n) * rv]);
      const a2 = off(P(t0, u0), -0.01), e2 = off(P(t0, u1), -0.01);
      b.quad(a2, e2, e, a, surf(shade(c, 0.62), TEX.wood), [w0, 0, w1, 0.06]);
      if (o.tin) for (let q = 0; q < 3; q++) { const m = u0 + ((q + 0.5) / 3) * (u1 - u0); b.beam(off(P(t0, m), 0.035), off(P(t1, m), 0.035), 0.035, 0.03, surf(shade(c, 1.12), TEX.metal, { spec: 0.35 }), 0.006); }
    }
  }
}

export interface GableOptions { over?: number; end?: number; wall?: { kind: WallKind; c: number }; trim: number; tin?: boolean; vent?: boolean; front?: boolean; back?: boolean }
/** Gable roof over [0,w] x [-d,0] in face space, ridge along z (perpendicular to the face), eaves at height y. */
export function gableAcross(b: Builder, w: number, d: number, y: number, rise: number, roof: number, o: GableOptions): void {
  const ov = o.over ?? 0.3, en = o.end ?? 0.3, k = rise / (w / 2), z0 = en, z1 = -d - en, m = w / 2, ey = y - ov * k;
  shingles(b, [w + ov, ey, z0], [w + ov, ey, z1], [m, y + rise, z1], [m, y + rise, z0], roof, { tin: o.tin });
  shingles(b, [-ov, ey, z1], [-ov, ey, z0], [m, y + rise, z0], [m, y + rise, z1], roof, { tin: o.tin });
  b.beam([m, y + rise + 0.05, z0 + 0.02], [m, y + rise + 0.05, z1 - 0.02], 0.2, 0.07, wood(shade(roof, 0.8)), 0.02);
  const t = coat(o.trim, 0.05);
  for (const z of [z0 - 0.02, z1 + 0.02]) { b.beam([w + ov + 0.02, ey - 0.01, z], [m, y + rise, z], 0.07, 0.22, t, 0.018); b.beam([-ov - 0.02, ey - 0.01, z], [m, y + rise, z], 0.07, 0.22, t, 0.018); }
  for (const x of [w + ov, -ov]) b.beam([x, ey - 0.05, z0], [x, ey - 0.05, z1], 0.05, 0.12, t, 0.012);
  // rafter tails and the shaded soffit
  for (const s of [1, -1]) { const x0 = s > 0 ? w : 0; b.quad([x0, y - 0.02, z0], [x0 + s * ov, ey - 0.06, z0], [x0 + s * ov, ey - 0.06, z1], [x0, y - 0.02, z1], wood(shade(o.trim, 0.55))); }
  if (o.front !== false) gableEnd(b, w, y, rise, o);
  if (o.back) b.at(0, 0, -d, () => b.quad([w, y, 0], [0, y, 0], [m, y + rise, 0], [m, y + rise, 0], wood(shade(o.trim, 0.6))));
}
/** Triangular end wall in the plane z = 0. */
export function gableEnd(b: Builder, w: number, y: number, rise: number, o: GableOptions): void {
  const c = o.wall?.c ?? o.trim, vertical = o.wall?.kind === 'board', m = w / 2;
  // boards stop short of the slope, or their corners would stick out of the roof; this closes the gaps they leave
  b.quad([0, y, -0.012], [w, y, -0.012], [m, y + rise, -0.012], [m, y + rise, -0.012], coat(shade(c, 0.94), 0.05));
  if (vertical) { const n = Math.round(w / 0.27), pw = w / n; for (let i = 0; i < n; i++) { const x = (i + 0.5) * pw, h = rise * (1 - (Math.abs(x - m) + pw / 2) / m); if (h > 0.05) b.box(x, y + h / 2, -0.03, pw - 0.012, h, 0.06, coat(c, 0.06), { grain: 'y', bevel: 0.01 }); } }
  else { const n = Math.max(2, Math.round(rise / 0.2)); for (let i = 0; i < n; i++) { const hw = m * (1 - (i + 1) / n); if (hw < 0.03) continue; const s = o.wall?.kind === 'plaster' ? surf(c, TEX.plaster) : o.wall?.kind === 'brick' ? surf(c, TEX.brick) : o.wall?.kind === 'stone' ? stone(c) : coat(c, 0.05); b.box(m, y + ((i + 0.5) / n) * rise, -0.03, hw * 2, rise / n + 0.004, 0.055, s, { bevel: 0.008, tz: 0.5 }); } }
  if (o.vent) b.at(m, y + rise * 0.42, 0.02, () => { b.push().rotX(90); b.lathe([[0.2, -0.03], [0.27, -0.03], [0.27, 0.05], [0.2, 0.05]], 20, wood(o.trim)); b.cyl(0, -0.01, 0, 0.2, 0.2, 0.02, 20, paint(0x2f2520)); b.pop(); for (let i = 0; i < 4; i++) b.box(0, -0.12 + i * 0.08, 0.03, 0.34 - Math.abs(i - 1.5) * 0.06, 0.035, 0.02, wood(shade(o.trim, 0.9))); });
}
/** Hipped roof over [0,w] x [-d,0]. */
export function hip(b: Builder, w: number, d: number, y: number, rise: number, roof: number, trim: number, ov = 0.35, tin = false): void {
  const r = Math.min(w, d) / 2, k = rise / r, ey = y - ov * k, x0 = -ov, x1 = w + ov, z0 = ov, z1 = -d - ov;
  const a: [number, number, number] = w >= d ? [r, y + rise, -d / 2] : [w / 2, y + rise, -r], c: [number, number, number] = w >= d ? [w - r, y + rise, -d / 2] : [w / 2, y + rise, -d + r];
  if (w >= d) { shingles(b, [x0, ey, z0], [x1, ey, z0], c, a, roof, { tin }); shingles(b, [x1, ey, z0], [x1, ey, z1], c, c, roof, { tin }); shingles(b, [x1, ey, z1], [x0, ey, z1], a, c, roof, { tin }); shingles(b, [x0, ey, z1], [x0, ey, z0], a, a, roof, { tin }); }
  else { shingles(b, [x0, ey, z0], [x1, ey, z0], a, a, roof, { tin }); shingles(b, [x1, ey, z0], [x1, ey, z1], c, a, roof, { tin }); shingles(b, [x1, ey, z1], [x0, ey, z1], c, c, roof, { tin }); shingles(b, [x0, ey, z1], [x0, ey, z0], a, c, roof, { tin }); }
  const rs = wood(shade(roof, 0.8)), up = (p: readonly [number, number, number]): [number, number, number] => [p[0], p[1] + 0.05, p[2]];
  b.beam(up(a), up(c), 0.18, 0.07, rs, 0.02); for (const [e, p] of [[[x0, ey, z0], a], [[x1, ey, z0], w >= d ? c : a], [[x1, ey, z1], c], [[x0, ey, z1], w >= d ? a : c]] as const) b.beam(up(e), up(p), 0.14, 0.06, rs, 0.018);
  const t = coat(trim, 0.05); b.beam([x0, ey - 0.06, z0], [x1, ey - 0.06, z0], 0.05, 0.14, t); b.beam([x1, ey - 0.06, z0], [x1, ey - 0.06, z1], 0.05, 0.14, t);
  b.box(w / 2, y - 0.06, -d / 2, w + ov * 1.6, 0.03, d + ov * 1.6, wood(shade(trim, 0.5)));
}
export function chimney(b: Builder, x: number, y0: number, z: number, h: number, c: number, w = 0.55): void {
  b.box(x, y0 + h / 2, z, w, h, w, surf(c, TEX.brick, { spec: 0.06 }), { bevel: 0.012 }); b.box(x, y0 + h - 0.12, z, w + 0.12, 0.12, w + 0.12, surf(shade(c, 0.92), TEX.brick), { bevel: 0.015 }); b.box(x, y0 + h + 0.03, z, w + 0.18, 0.09, w + 0.18, stone(0x9c8c7a), { bevel: 0.02 }); b.cyl(x, y0 + h + 0.05, z, 0.12, 0.1, 0.24, 10, surf(0xa8604a, TEX.plaster)); b.cyl(x, y0 + h + 0.27, z, 0.075, 0.075, 0.03, 10, paint(0x1d1613));
}
/** Name board with a moulded frame, lettering painted over the planks. */
export function signBoard(b: Builder, d: Decals, key: string, x: number, y: number, z: number, w: number, c: number, frame: number, h = w * 0.25): void {
  b.at(x, y, z, () => {
    const n = 3; for (let i = 0; i < n; i++) b.box(0, -h / 2 + ((i + 0.5) / n) * h, 0, w, h / n - 0.006, 0.06, wood(c, 0.08), { bevel: 0.01 });
    const f = wood(frame, 0.04, { spec: 0.3 }); for (const s of [1, -1]) { b.box(0, (s * h) / 2, 0.02, w + 0.14, 0.085, 0.1, f, { bevel: 0.02 }); b.box((s * w) / 2, 0, 0.02, 0.085, h + 0.12, 0.1, f, { bevel: 0.02 }); }
    b.quad([-w / 2 + 0.06, -h / 2 + 0.05, 0.034], [w / 2 - 0.06, -h / 2 + 0.05, 0.034], [w / 2 - 0.06, h / 2 - 0.05, 0.034], [-w / 2 + 0.06, h / 2 - 0.05, 0.034], decal(0xffffff, 0.2), d.uv(key));
  });
}
/** Icon board on an iron bracket, perpendicular to the wall. */
export function hangingSign(b: Builder, d: Decals, icon: number, u: number, y: number, c: number, shape: 'round' | 'shield' = 'round'): void {
  b.rod([u, y + 0.36, -0.02], [u, y + 0.36, 0.72], 0.016, 0.013, 6, iron()); b.rod([u, y + 0.12, 0], [u, y + 0.34, 0.32], 0.011, 0.011, 5, iron()); for (const z of [0.26, 0.6]) b.rod([u, y + 0.35, z], [u, y + 0.24, z], 0.006, 0.006, 4, iron());
  b.at(u, y, 0.43, () => {
    const o: V2[] = []; if (shape === 'round') for (let i = 0; i < 18; i++) o.push([Math.cos((i / 18) * 6.283) * 0.26, Math.sin((i / 18) * 6.283) * 0.26]); else o.push([-0.24, 0.24], [0.24, 0.24], [0.24, -0.06], [0, -0.28], [-0.24, -0.06]);
    b.slab(o, 0.05, wood(c, 0.03), { bevel: 0.014 }); for (const s of [1, -1]) b.at(0, 0, 0, () => picture(b, d, `icon${icon}`, 0, 0, 0.027, 0.36, 0.36), s > 0 ? 0 : 180);
  }, 90);
}
/** Lean-to porch roof along a face, attached at `y`, dropping to `y - drop` at depth `dp`. */
export function awning(b: Builder, a: number, e: number, y: number, dp: number, drop: number, c: number, trim: number, kind: 'shingle' | 'tin' | 'cloth' | 'plank' = 'shingle', c2 = 0xf0e2c0): void {
  if (kind === 'cloth') {
    const n = Math.round((e - a) / 0.32), w = (e - a) / n;
    for (let i = 0; i < n; i++) { const s = cloth(i % 2 ? c2 : c); b.sheet(2, 6, (u, t) => [a + (i + u) * w, y - drop * t - 0.07 * Math.sin(t * 3.14), dp * t], s, { flip: true, uv: [w, dp] }); b.sheet(5, 2, (u, t) => [a + (i + u) * w, y - drop - 0.02 - 0.17 * t * Math.sqrt(Math.max(0, 1 - Math.pow(u * 2 - 1, 2) * 0.85)), dp + 0.012], s, { flip: true, tone: () => 0.92 }); }
    b.rod([a, y - drop, dp], [e, y - drop, dp], 0.02, 0.02, 6, iron()); return;
  }
  if (kind === 'plank') { const n = Math.round((e - a) / 0.24), w = (e - a) / n; for (let i = 0; i < n; i++) b.beam([a + (i + 0.5) * w, y + b.rnd.j(0.012), 0], [a + (i + 0.5) * w, y - drop, dp + b.rnd.j(0.03)], w - 0.012, 0.04, wood(c, 0.14), 0.008); }
  else shingles(b, [a - 0.06, y - drop, dp], [e + 0.06, y - drop, dp], [e + 0.06, y, 0], [a - 0.06, y, 0], c, { tin: kind === 'tin', course: 0.3 });
  const t = coat(trim, 0.05); b.beam([a - 0.06, y - drop - 0.07, dp - 0.04], [e + 0.06, y - drop - 0.07, dp - 0.04], 0.07, 0.12, t, 0.014);
  for (const x of [a - 0.05, e + 0.05]) b.beam([x, y - 0.03, 0], [x, y - drop - 0.04, dp], 0.05, 0.1, t, 0.012);
  const n = Math.max(2, Math.round((e - a) / 0.9)); for (let i = 0; i <= n; i++) b.beam([a + (i / n) * (e - a), y - 0.09, 0], [a + (i / n) * (e - a), y - drop - 0.09, dp - 0.06], 0.05, 0.07, wood(shade(trim, 0.7)), 0.01);
}
export function railing(b: Builder, a: number, e: number, y: number, z: number, c: number, h = 0.62, fancy = false): void {
  const s = coat(c, 0.05), n = Math.max(2, Math.round((e - a) / 0.2)); b.box((a + e) / 2, y + h, z, e - a, 0.065, 0.09, s, { bevel: 0.016 }); b.box((a + e) / 2, y + 0.09, z, e - a, 0.05, 0.05, s);
  for (let i = 1; i < n; i++) { const x = a + (i / n) * (e - a); if (fancy) b.at(x, y + 0.1, z, () => b.lathe([[0.016, 0], [0.032, (h - 0.12) * 0.3], [0.014, (h - 0.12) * 0.52], [0.026, (h - 0.12) * 0.72], [0.018, h - 0.12]], 6, s)); else b.box(x, y + h / 2 + 0.04, z, 0.035, h - 0.12, 0.028, s, { grain: 'y', bevel: 0.006 }); }
}
