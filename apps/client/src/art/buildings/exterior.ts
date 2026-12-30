import { STOREY, type Building, type Door } from '@deadwood/shared';
import type * as THREE from 'three';
import { Builder, hashString, surf, type V2 } from '../geometry/builder';
import type { Decals } from '../materials/decals';
import { TEX } from '../materials/layers';
import { PAL, mix, pickBy, shade } from '../materials/palette';
import { brass, coat, gold, iron, lanternBody, paint, picture, polish, post, ring, sackBody, stone, wood } from '../props/kit';
import {
  awning, chimney, cladding, doorFrame, doorLeaves, gableAcross, gableEnd, hangingSign, hip, holesOf, railing, shingles, signBoard, windowUnit, type WallKind, type WindowStyle,
} from './parts';
import { DOOR_H, WALL, WIN_W, WIN_Y0, WIN_Y1, faceWidth, facePoint, onFace, topOf, type BuildingPlan, type Opening, type Side } from './plan';

export interface ShellDoor { door: Door; side: Side; u: number; geometry: THREE.InstancedBufferGeometry }
/** Centre of a lit pane in world space, for the night glow. */
export interface Pane { side: Side; x: number; y: number; z: number; w: number; h: number; round?: boolean }
export interface Exterior {
  shell: THREE.InstancedBufferGeometry;
  /** Porch posts and columns: they stand among the actors, so each one is a sprite of its own. */
  posts: { geometry: THREE.InstancedBufferGeometry; x: number; y: number }[];
  doors: ShellDoor[];
  panes: Pane[];
  /** Cladding used by the low interior version of the outer walls. */
  wall: { kind: WallKind; c: number };
  trim: number;
  height: number;
  /** Only when built to be walked around: everything that closes the windows, apart from their frames. */
  glass?: THREE.InstancedBufferGeometry;
  /** Same case: the doors again, open. */
  openDoors?: ShellDoor[];
}

interface Look { wall: WallKind; c: number; trim: number; roof: number; accent: number; door: number }
const LOOKS: Record<string, readonly Look[]> = {
  saloon: [
    { wall: 'clap', c: 0xa9503c, trim: 0xead3a4, roof: 0x936950, accent: 0x54705f, door: 0xef995a }, { wall: 'clap', c: 0x5f7f74, trim: 0xead3a4, roof: 0xa56141, accent: 0xa5453a, door: 0xda8550 },
    { wall: 'clap', c: 0xc08a4c, trim: 0xf0e0bc, roof: 0x846850, accent: 0x8d3832, door: 0xb36341 }, { wall: 'clap', c: 0x9a7492, trim: 0xe9d3a8, roof: 0x7e6158, accent: 0xc28a3a, door: 0xef995a },
  ],
  hotel: [
    { wall: 'clap', c: 0xd9b980, trim: 0xf6ead0, roof: 0xa96141, accent: 0x8d3832, door: 0x9f583c }, { wall: 'clap', c: 0x8fa3a0, trim: 0xf6ead0, roof: 0x84746a, accent: 0x5a3a2c, door: 0x9f583c },
    { wall: 'clap', c: 0xc98a72, trim: 0xf6ead0, roof: 0x7e614b, accent: 0x54705f, door: 0x7c503c },
  ],
  bank: [{ wall: 'stone', c: 0xb8a58c, trim: 0xdccbaa, roof: 0x847461, accent: 0x54705f, door: 0x8a553c }, { wall: 'stone', c: 0xc2a07c, trim: 0xe6d5b4, roof: 0x936349, accent: 0x8d3832, door: 0x67776c }, { wall: 'stone', c: 0xa39c94, trim: 0xd8ccb6, roof: 0x706e6a, accent: 0x4d6180, door: 0x8a553c }],
  church: [{ wall: 'clap', c: 0xf0e8d6, trim: 0xfaf4e4, roof: 0x917461, accent: 0x8a5c3c, door: 0xb36940 }, { wall: 'clap', c: 0xe9dfca, trim: 0xf8f0de, roof: 0xa56141, accent: 0x5f4030, door: 0x7c9982 }],
  station: [{ wall: 'board', c: 0xc79a58, trim: 0x7a3a2c, roof: 0x916147, accent: 0xf0e0bc, door: 0x9f4937 }, { wall: 'board', c: 0x9fae88, trim: 0x4f5f4a, roof: 0xa56141, accent: 0xf0e0bc, door: 0x67775d }, { wall: 'board', c: 0xb5694a, trim: 0xeed9ae, roof: 0x7e6d5d, accent: 0xf0e0bc, door: 0x7c503c }],
  sheriff_office: [{ wall: 'brick', c: 0xb0644a, trim: 0xe2c894, roof: 0x846850, accent: 0x4d6180, door: 0x754937 }, { wall: 'clap', c: 0x8a7358, trim: 0xe6cfa4, roof: 0x846850, accent: 0x4d6180, door: 0x9f583c }, { wall: 'stone', c: 0xb09478, trim: 0x7a563c, roof: 0x936349, accent: 0x8d3832, door: 0x8a553c }],
  clinic: [{ wall: 'clap', c: 0xe6dcc4, trim: 0x7f9a90, roof: 0x84937b, accent: 0xa5382e, door: 0x7ca096 }, { wall: 'plaster', c: 0xe4d2b0, trim: 0x8a5c3c, roof: 0xcd7447, accent: 0xa5382e, door: 0x8aada5 }, { wall: 'clap', c: 0xb5c2b4, trim: 0xf4ecd8, roof: 0x917461, accent: 0xa5382e, door: 0xb36940 }],
  blacksmith: [{ wall: 'board', c: 0x7d6350, trim: 0x5a4234, roof: 0x7e6752, accent: 0xb5643a, door: 0x905f44 }, { wall: 'log', c: 0x94704f, trim: 0x5f4636, roof: 0x916e50, accent: 0xb5643a, door: 0x905f44 }, { wall: 'board', c: 0x8f7a64, trim: 0x5a4234, roof: 0xa56141, accent: 0xb5643a, door: 0x755546 }],
  warehouse: [{ wall: 'board', c: 0xa0503a, trim: 0xe9d9b8, roof: 0x917a61, accent: 0xe9d9b8, door: 0xb35541 }, { wall: 'board', c: 0x9a7a58, trim: 0x6a4c38, roof: 0x936349, accent: 0xe9d9b8, door: 0x9f6e50 }, { wall: 'board', c: 0x6f7f78, trim: 0xe0d0ac, roof: 0x846850, accent: 0xe9d9b8, door: 0x758177 }],
  residence: [
    { wall: 'clap', c: 0xc9a56c, trim: 0xf2e6ca, roof: 0xb96341, accent: 0x54705f, door: 0x6d8c77 }, { wall: 'log', c: 0xa57a52, trim: 0x6a4a36, roof: 0xa57b50, accent: 0x8d3832, door: 0xb7463f },
    { wall: 'clap', c: 0x8ba08e, trim: 0xf2e6ca, roof: 0x847461, accent: 0xb5643a, door: 0xeb7d49 }, { wall: 'plaster', c: 0xe0c496, trim: 0x7a5238, roof: 0xde7b52, accent: 0x4d6180, door: 0x6485a0 },
    { wall: 'clap', c: 0xb87062, trim: 0xf0e2c4, roof: 0x7e614b, accent: 0x4a5a50, door: 0x607164 }, { wall: 'clap', c: 0x8c9bb0, trim: 0xf2e6ca, roof: 0xa96141, accent: 0xc9a04c, door: 0xfaad4b },
  ],
};

export const lookOf = (b: Building): Look => {
  const residenceIndex = b.kind === 'residence' ? hashString(b.id) : 0;
  return pickBy(LOOKS[b.kind] ?? (LOOKS.residence as readonly Look[]), b.variant + residenceIndex);
};

/** Slight lean, sagging ridges and bowed fronts; the ground line never moves. */
function crooked(b: Building): (p: [number, number, number]) => void {
  const h = hashString(b.id + b.variant), a = (h % 628) / 100, k = 0.6 + ((h >> 8) % 100) / 140;
  const cx = b.rect.x + b.rect.w / 2, cy = b.rect.y + b.rect.h / 2, rh = b.storeys * STOREY;
  const stiff = b.kind === 'bank' || b.kind === 'church' ? 0.45 : 1;
  return (p) => {
    const t = Math.max(0, p[1]) / STOREY;
    p[0] += stiff * k * (0.022 * t * t * Math.sin(a) + 0.018 * t * Math.sin(p[2] * 0.9 + a));
    p[2] += stiff * k * (0.02 * t * t * Math.cos(a) + 0.018 * t * Math.sin(p[0] * 0.8 + a * 2));
    if (p[1] > rh - 0.1) p[1] -= stiff * 0.07 * k * Math.max(0, 1 - (Math.pow((p[0] - cx) / (b.rect.w * 0.5), 2) + Math.pow((p[2] - cy) / (b.rect.h * 0.5), 2)) * 0.5) * Math.min(1, (p[1] - rh + 0.1));
    p[1] += 0.012 * stiff * k * t * Math.sin(p[0] * 1.3 + p[2] * 1.1 + a);
  };
}

/** `round`: dressed on its four sides, with real holes for doors and windows, instead of only on the two an isometric camera sees. */
export function buildExterior(p: BuildingPlan, d: Decals, round = false): Exterior {
  const bd = p.building, L = lookOf(bd), v = bd.variant, front: Side = bd.front === 'E' ? 'E' : 'S', side: Side = front === 'S' ? 'E' : 'S';
  const seed = hashString(bd.id) ^ (v * 7919), b = new Builder(false, seed);
  b.warp = crooked(bd);
  const glass = new Builder(false, seed), openDoors: ShellDoor[] = [];
  glass.warp = b.warp;
  const W = faceWidth(p, front), D = faceWidth(p, side), H = topOf(bd), key = `sign:${bd.id}`;
  const posts: Exterior['posts'] = [], panes: Pane[] = [], doors: ShellDoor[] = [];
  const addPost = (u: number, out: number, build: (q: Builder) => void): void => {
    const at = facePoint(p, front, u, out), q = new Builder(false, seed + posts.length + 1);
    q.at(at.x, 0, at.y, () => build(q), front === 'E' ? 90 : 0);
    posts.push({ geometry: q.build(), x: at.x, y: at.y });
  };
  const F = (fn: () => void, y = 0): void => onFace(b, p, front, fn, y);
  const trim = coat(L.trim, 0.05, { spec: 0.18 });
  const base = L.wall === 'stone' ? 0 : 0.18;

  // ---- hidden back walls only close the volume and cast shadows
  const plain = wood(shade(L.c, 0.7));
  if (!round) for (const s of ['N', 'W'] as const) onFace(b, p, s, () => b.box(faceWidth(p, s) / 2, H / 2, -0.06, faceWidth(p, s), H, 0.1, plain, { bevel: 0.002 }));

  // ---- visible walls
  const win: WindowStyle = windowStyle(bd, L);
  for (const s of round ? (['S', 'E', 'N', 'W'] as const) : (['S', 'E'] as const)) {
    const w = faceWidth(p, s), list = p.faces[s], isFront = s === front;
    onFace(b, p, s, () => {
      cladding(b, L.wall, L.c, w, base, H, holesOf(list), bd.kind === 'church' || bd.kind === 'bank' ? 0.05 : 0.13);
      if (base) { const doorsHere = list.filter((o) => o.type === 'door' && o.level === 0); let u = 0; for (const o of [...doorsHere, null]) { const e = o ? o.u + 0.05 : w; if (e > u + 0.05) { const m = Math.max(1, Math.round((e - u) / 0.7)); for (let i = 0; i < m; i++) b.box(u + ((i + 0.5) / m) * (e - u), base / 2, 0.0, (e - u) / m - 0.01, base, 0.12, stone(shade(0x9c8a78, b.rnd.range(0.86, 1.06))), { bevel: 0.022 }); } u = o ? o.u + 0.95 : w; } }
      // corner boards, storey band and frieze
      if (L.wall !== 'log') for (const x of [0.06, w - 0.06]) b.box(x, H / 2 - 0.04, 0.018, 0.16, H - 0.08, 0.08, L.wall === 'stone' ? stone(shade(L.trim, 0.96)) : trim, { grain: 'y', bevel: 0.018 });
      else for (const x of [0.02, w - 0.02]) for (let i = 0; i < Math.round(H / 0.26); i++) { b.push().move(x, (i + 0.5) * 0.26, 0.02).rotX(90); b.cyl(0, -0.06, 0, 0.13, 0.13, 0.24, 10, wood(i % 2 ? 0xc79a66 : 0xb5875a, 0.06)); b.pop(); }
      if (bd.storeys === 2) b.box(w / 2, STOREY - 0.04, 0.03, w, 0.16, 0.09, trim, { bevel: 0.018 });
      // it stays under the slope of the roof, which is already lower where the board sticks out
      b.box(w / 2, H - 0.17, 0.03, w, 0.18, 0.09, L.wall === 'stone' ? stone(L.trim) : trim, { bevel: 0.018 });
      for (const o of list) if (!round || o.type === 'door') opening(b, d, p, s, o, L, win, isFront, panes, round);
      if (!isFront) sideDressing(b, d, p, s, w, L, list);
    });
    // the glass is a mesh of its own, in the very same place
    if (round) for (const o of list) if (o.type === 'window') onFace(b, p, s, () => onFace(glass, p, s, () => windowUnit(b, d, o.u, o.level * STOREY, win, glass)));
    for (const o of list) if (o.type === 'door' && o.door && (o.level === 0 || round)) {
      const q = new Builder(false, seed);
      onFace(q, p, s, () => doorLeaves(q, o.u, o.level * STOREY, (o.door as Door).style, L.door, false));
      doors.push({ door: o.door, side: s, u: o.u, geometry: q.build() });
      if (!round) continue;
      const r = new Builder(false, seed);
      onFace(r, p, s, () => doorLeaves(r, o.u, o.level * STOREY, (o.door as Door).style, L.door, true));
      openDoors.push({ door: o.door, side: s, u: o.u, geometry: r.build() });
    }
  }

  // ---- roofs, signs and porches by trade
  const main = p.faces[front].find((o) => o.door?.kind === 'main'), mu = (main?.u ?? W / 2 - 0.5) + 0.5;
  let height = H + 1;
  const evenly = (n: number, inset: number): number[] => Array.from({ length: n }, (_, i) => inset + (i / (n - 1)) * (W - inset * 2)).map((u) => (Math.abs(u - mu) < 0.62 ? mu + Math.sign(u - mu || 1) * 0.72 : u));
  const wooden = (h: number, c: number, brackets = true) => (q: Builder): void => {
    q.box(0, 0.09, 0, 0.2, 0.18, 0.2, coat(shade(c, 0.85)), { bevel: 0.02 }); q.box(0, h / 2, 0, 0.12, h, 0.12, coat(c), { grain: 'y', bevel: 0.022 }); q.box(0, h - 0.05, 0, 0.19, 0.08, 0.19, coat(c), { bevel: 0.015 });
    if (brackets) for (const s of [1, -1]) q.at(s * 0.06, h - 0.08, 0, () => { q.push().scale(s, 1, 1); q.slab([[0, 0], [0.26, 0], [0.2, -0.06], [0.09, -0.1], [0.05, -0.28], [0, -0.3]], 0.04, coat(c), { bevel: 0.008 }); q.pop(); });
  };

  switch (bd.kind) {
    case 'saloon': {
      F(() => {
        parapet(b, W, H, 1.15, L, 'arch'); signBoard(b, d, key, W / 2, H + 0.56, 0.2, Math.min(W * 0.62, 6.2), 0x4a2a20, 0xd9b26a);
        // balcony
        b.box(W / 2, STOREY - 0.05, 0.5, W + 0.1, 0.1, 1.08, wood(0x8a6243)); for (let i = 0; i < Math.round(W * 4); i++) b.box((i + 0.5) / 4, STOREY + 0.012, 0.52, 0.235, 0.035, 1.06, wood(0xa07450, 0.12), { grain: 'z' }); b.box(W / 2, STOREY - 0.08, 1.04, W + 0.14, 0.2, 0.07, trim, { bevel: 0.02 });
        railing(b, 0.05, W - 0.05, STOREY + 0.03, 0.98, L.trim, 0.62, true); b.at(0.04, 0, 0, () => railing(b, -0.98, -0.02, STOREY + 0.03, 0, L.trim, 0.62, true), 90); b.at(W - 0.04, 0, 0, () => railing(b, -0.98, -0.02, STOREY + 0.03, 0, L.trim, 0.62, true), 90);
        const n = Math.round(W / 2.2) + 1; for (const u of evenly(n, 0.12)) { b.box(u, STOREY + 1.0, 0.98, 0.1, 1.95, 0.1, trim, { grain: 'y', bevel: 0.016 }); }
        awning(b, -0.05, W + 0.05, STOREY + 2.28, 1.14, 0.26, L.accent, L.trim, 'shingle');
        hangingSign(b, d, 1, mu - 1.35, 1.72, 0x4a2a20); for (const u of [mu - 0.75, mu + 0.75]) void u;
        for (let i = 0; i < 9; i++) { const u = 0.3 + (i / 8) * (W - 0.6); b.at(u, STOREY - 0.2, 1.06, () => b.slab([[-W / 18, 0.02], [W / 18, 0.02], [W / 24, -0.06], [0, -0.12], [-W / 24, -0.06]], 0.03, wood(i % 2 ? L.accent : L.trim, 0.03), { bevel: 0.008 })); }
      });
      backRoof(b, p, front, W, D, H, 0.55, L); height = H + 2;
      for (const u of evenly(Math.round(W / 2.2) + 1, 0.12)) addPost(u, 0.96, wooden(STOREY - 0.1, L.trim));
      break;
    }
    case 'hotel': {
      F(() => {
        b.box(W / 2, STOREY - 0.05, 0.5, W + 0.1, 0.1, 1.08, wood(0x8a6243)); for (let i = 0; i < Math.round(W * 4); i++) b.box((i + 0.5) / 4, STOREY + 0.012, 0.52, 0.235, 0.035, 1.06, wood(0xb08a64, 0.1), { grain: 'z' }); b.box(W / 2, STOREY - 0.08, 1.04, W + 0.14, 0.2, 0.07, trim, { bevel: 0.02 });
        railing(b, 0.05, W - 0.05, STOREY + 0.03, 0.98, L.trim, 0.62); for (const u of [0.04, W - 0.04]) b.at(u, 0, 0, () => railing(b, -0.98, -0.02, STOREY + 0.03, 0, L.trim, 0.62), 90);
        const us = evenly(Math.round(W / 2) + 1, 0.12); for (const u of us) { b.box(u, STOREY + 1.0, 0.98, 0.1, 1.98, 0.1, trim, { grain: 'y', bevel: 0.016 }); for (const s of [1, -1]) if (u + s * 0.3 > 0 && u + s * 0.3 < W) b.at(u + s * 0.05, STOREY + 1.94, 0.98, () => { b.push().scale(s, 1, 1); b.slab([[0, 0], [0.42, 0], [0.34, -0.05], [0.16, -0.1], [0.07, -0.26], [0, -0.3]], 0.035, trim, { bevel: 0.007 }); b.pop(); }); }
        awning(b, -0.05, W + 0.05, STOREY + 2.3, 1.14, 0.28, L.roof, L.trim); signBoard(b, d, key, W / 2, STOREY - 0.12, 1.12, Math.min(W * 0.5, 4.6), L.accent, 0xe9cf96, 0.92);
        hangingSign(b, d, 4, mu + 1.45, 1.7, L.accent, 'shield');
      });
      const top = (): void => { hip(b, W, D, H, Math.min(2.0, Math.min(W, D) * 0.2), L.roof, L.trim, 0.36); };
      F(top);
      F(() => { // dormers
        for (const u of [W * 0.28, W * 0.72]) b.at(u - 0.6, 0, -1.25, () => { b.box(0.6, H + 0.62, -0.5, 1.1, 0.9, 1.1, wood(L.c, 0.06)); b.at(0.1, 0, 0.06, () => { const y = H + 0.18 - WIN_Y0; b.push().move(0.5 - 0.5, y, 0); windowUnit(b, d, 0, 0, { frame: L.trim, hood: 'flat' }); b.pop(); }); b.at(0, 0, 0.06, () => gableAcross(b, 1.2, 1.4, H + 1.3, 0.42, L.roof, { trim: L.trim, over: 0.12, end: 0.14, wall: { kind: 'clap', c: L.c } })); });
        chimney(b, W * 0.86, H + 0.6, -D * 0.4, 1.5, 0xa8604a); chimney(b, W * 0.16, H + 0.6, -D * 0.55, 1.5, 0xa8604a);
      });
      height = H + 2.4;
      for (const u of evenly(Math.round(W / 2) + 1, 0.12)) addPost(u, 0.96, wooden(STOREY - 0.1, L.trim));
      break;
    }
    case 'bank': {
      F(() => {
        // heavy cornice with dentils, stepped attic, coat of arms
        b.box(W / 2, H + 0.08, 0.1, W + 0.34, 0.16, 0.34, stone(L.trim), { bevel: 0.03 }); for (let i = 0; i < W * 2.6; i++) b.box(0.18 + i / 2.6, H - 0.06, 0.13, 0.17, 0.13, 0.13, stone(shade(L.trim, 0.95)), { bevel: 0.015 });
        b.box(W / 2, H + 0.55, -0.12, W, 0.8, 0.3, stone(L.c), { bevel: 0.02 }); b.box(W / 2, H + 0.98, -0.08, W + 0.16, 0.12, 0.42, stone(L.trim), { bevel: 0.03 });
        b.at(W / 2, H + 1.0, -0.08, () => { const o: V2[] = [[-1.9, 0], [1.9, 0], [1.7, 0.16]]; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; o.push([Math.cos(a) * 1.05, 0.2 + Math.sin(a) * 0.52]); } o.push([-1.7, 0.16]); b.slab(o, 0.3, stone(L.trim), { bevel: 0.03 }); b.push().move(0, 0.36, 0.17).rotX(90); b.cyl(0, -0.01, 0, 0.29, 0.28, 0.06, 24, gold); b.pop(); picture(b, d, 'icon5', 0, 0.36, 0.225, 0.46, 0.46); });
        for (const u of [0.35, W - 0.35]) b.at(u, H + 1.04, -0.08, () => { b.box(0, 0.06, 0, 0.36, 0.12, 0.36, stone(L.trim), { bevel: 0.02 }); b.lathe([[0.1, 0.12], [0.17, 0.2], [0.19, 0.32], [0.12, 0.44], [0.03, 0.5], [0, 0.56]], 14, stone(L.trim)); });
        signBoard(b, d, key, W / 2, H + 0.62, 0.1, Math.min(W * 0.55, 4.8), 0x3a2f28, 0xc9a25a, 0.62);
        // portico
        const pw = 3.6; b.box(mu, 2.3, 0.52, pw, 0.22, 1.1, stone(L.trim), { bevel: 0.03 }); b.box(mu, 2.45, 0.54, pw + 0.16, 0.1, 1.22, stone(shade(L.trim, 1.04)), { bevel: 0.03 }); b.at(mu, 2.49, 0.58, () => b.slab([[-pw / 2, 0], [pw / 2, 0], [0, 0.42]], 1.0, stone(L.trim), { bevel: 0.03 })); b.at(mu, 2.63, 1.085, () => picture(b, d, 'icon8', 0, 0.02, 0, 0.28, 0.28, 0xb08a4c));
      });
      flatRoof(b, p, front, W, D, H, L.roof); height = H + 1.6;
      for (const u of [mu - 1.6, mu - 0.8, mu + 0.8, mu + 1.6]) addPost(u, 0.86, (q) => {
        q.push().scale(1, 0.915, 1); const s = stone(L.trim); q.box(0, 0.09, 0, 0.36, 0.18, 0.36, s, { bevel: 0.025 }); q.lathe([[0.16, 0.18], [0.17, 0.22], [0.135, 0.28], [0.13, 1.1], [0.115, 2.12], [0.15, 2.18], [0.17, 2.24]], 16, s, { wob: (a) => 1 + 0.02 * Math.cos(a * 12) }); q.box(0, 2.31, 0, 0.36, 0.14, 0.36, s, { bevel: 0.025 }); q.pop();
      });
      break;
    }
    case 'church': {
      const rise = Math.min(2.7, W * 0.32);
      F(() => {
        gableAcross(b, W, D, H, rise, L.roof, { trim: L.trim, wall: { kind: 'clap', c: L.c }, over: 0.26, end: 0.26 });
        b.at(W / 2, H + rise * 0.36, 0.03, () => { b.push().rotX(90); b.lathe([[0.42, -0.03], [0.53, -0.03], [0.53, 0.08], [0.42, 0.08]], 28, trim); b.pop(); b.push().rotX(90); b.cyl(0, -0.02, 0, 0.43, 0.43, 0.03, 28, paint(0x2a2320)); b.pop(); const c = [0xa33a35, 0xe0b04c, 0x3f6fa3, 0x5d8f5c]; for (let i = 0; i < 8; i++) b.at(0, 0, 0.02, () => b.slab([[0.03, 0.1], [-0.03, 0.1], [-0.13, 0.37], [0, 0.4], [0.13, 0.37]], 0.012, surf(c[i % 4] as number, TEX.flat, { spec: 0.8, gloss: 0.8, glow: 0.12 }), { bevel: 0.003 }), 0, 0, i * 45); b.ball(0, 0, 0.03, 0.09, 0.09, 0.02, gold, 10); });
        const at = facePoint(p, front, W / 2, 0.02); panes.push({ side: front, x: at.x, y: at.y, z: H + rise * 0.36, w: 0.86, h: 0.86, round: true });
        b.at(W / 2, H + rise + 0.05, 0.22, () => { b.box(0, 0.42, 0, 0.09, 0.9, 0.08, trim, { bevel: 0.015 }); b.box(0, 0.56, 0, 0.5, 0.09, 0.08, trim, { bevel: 0.015 }); });
        // entrance canopy
        b.at(mu - 0.95, 0, 1.0, () => gableAcross(b, 1.9, 0.95, 2.26, 0.62, L.roof, { trim: L.trim, wall: { kind: 'clap', c: L.c }, over: 0.12, end: 0.1 })); signBoard(b, d, key, mu, 2.42, 2.02, 1.9, L.trim, L.accent, 0.46);
      });
      steeple(b, p, H, rise, L); height = H + 6;
      for (const u of [mu - 0.85, mu + 0.85]) addPost(u, 0.88, wooden(2.2, L.trim));
      break;
    }
    case 'station': {
      F(() => {
        hip(b, W, D, H, 1.35, L.roof, L.trim, 0.62); const g = 2.8; b.at(mu - g / 2, 0, 0.18, () => { gableAcross(b, g, 2.6, H + 0.12, 1.05, L.roof, { trim: L.trim, wall: { kind: 'board', c: L.c }, over: 0.2, end: 0.22 }); b.box(g / 2, H + 0.05, 0.0, g, 0.2, 0.08, trim); });
        b.at(mu, H + 0.56, 0.24, () => { b.push().rotX(90); b.lathe([[0.3, -0.04], [0.4, -0.04], [0.4, 0.07], [0.3, 0.07]], 26, wood(L.trim)); b.cyl(0, -0.02, 0, 0.31, 0.31, 0.03, 26, paint(0xf0e4cc)); b.pop(); picture(b, d, 'clock', 0, 0, 0.03, 0.6, 0.6); });
        awning(b, -0.1, W + 0.1, 2.5, 1.12, 0.24, L.roof, L.trim); signBoard(b, d, key, mu, 2.52, 1.14, Math.min(W * 0.46, 4.6), 0x3a2a22, L.accent, 0.72); hangingSign(b, d, 6, mu - 2.3, 1.62, 0x3a2a22, 'shield');
        chimney(b, W * 0.82, H + 0.5, -D * 0.5, 1.35, 0xa8604a);
      });
      height = H + 1.8; for (const u of evenly(Math.round(W / 2.4) + 1, 0.15)) addPost(u, 0.96, wooden(2.2, L.trim));
      break;
    }
    case 'sheriff_office': {
      F(() => {
        parapet(b, W, H, 0.98, L, 'step'); signBoard(b, d, key, W / 2, H + 0.44, 0.2, Math.min(W * 0.62, 5.0), 0x3a2a22, 0xc9a25a, 0.78);
        b.at(W / 2, H + 1.24, 0.1, () => { const o: V2[] = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.17 : 0.38; o.push([Math.cos(a) * r, -Math.sin(a) * r]); } b.slab(o, 0.07, gold, { bevel: 0.02 }); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * Math.PI * 2) / 5; b.ball(Math.cos(a) * 0.39, -Math.sin(a) * 0.39, 0, 0.045, 0.045, 0.045, gold, 8); } b.push().rotX(90); b.lathe([[0.1, 0.035], [0.12, 0.05], [0.1, 0.055]], 16, brass); b.pop(); });
        awning(b, -0.04, W + 0.04, 2.5, 1.1, 0.26, L.roof, L.trim, 'plank'); hangingSign(b, d, 0, mu + 1.4, 1.62, L.accent);
        b.at(mu - 1.35, 1.35, 0.035, () => { picture(b, d, 'poster0', 0, 0, 0, 0.32, 0.43); picture(b, d, 'poster3', 0.3, -0.05, 0.004, 0.3, 0.4); });
      });
      backRoof(b, p, front, W, D, H, 0.5, L); height = H + 1.7; for (const u of evenly(Math.round(W / 2.4) + 1, 0.12)) addPost(u, 0.95, wooden(2.16, mix(L.trim, 0x7a563c, L.wall === 'brick' ? 0.65 : 0.2), false));
      break;
    }
    case 'clinic': {
      F(() => {
        const rise = Math.min(1.95, W * 0.21); gableAcross(b, W, D, H, rise, L.roof, { trim: L.trim, wall: { kind: L.wall === 'plaster' ? 'plaster' : 'clap', c: L.c }, vent: false }); b.at(W / 2, H + rise * 0.68, 0.05, () => { b.push().scale(0.8, 0.8, 1); b.push().rotX(90); b.cyl(0, -0.03, 0, 0.42, 0.42, 0.06, 26, wood(0xf6eedb, 0.02)); b.lathe([[0.4, -0.03], [0.48, -0.03], [0.48, 0.07], [0.4, 0.07]], 26, trim); b.pop(); b.box(0, 0, 0.05, 0.52, 0.17, 0.04, paint(L.accent)); b.box(0, 0, 0.05, 0.17, 0.52, 0.04, paint(L.accent)); b.pop(); });
        awning(b, -0.04, W + 0.04, 2.46, 1.1, 0.24, L.accent, L.trim, v % 2 ? 'shingle' : 'cloth'); signBoard(b, d, key, W / 2, H + 0.4, 0.09, Math.min(W * 0.42, 3.6), 0xf0e6cf, L.trim, 0.66); hangingSign(b, d, 2, mu + 1.3, 1.6, 0xf4ecd8); chimney(b, W * 0.8, H + 0.4, -D * 0.55, 1.4, 0xb0785a);
      });
      height = H + 2; for (const u of evenly(Math.round(W / 2.6) + 1, 0.12)) addPost(u, 0.95, wooden(2.16, L.trim));
      break;
    }
    case 'blacksmith': {
      F(() => {
        const rise = Math.min(1.55, W * 0.2); gableAcross(b, W, D, H, rise, L.roof, { trim: L.trim, wall: { kind: 'board', c: L.c }, tin: v % 2 === 0 }); signBoard(b, d, key, W / 2, H + 0.28, 0.1, Math.min(W * 0.6, 4.6), 0x3f2c22, L.accent, 0.72);
        b.at(W / 2, H + 1.0, 0.09, () => b.tube([[-0.16, -0.24, 0], [-0.24, -0.02, 0], [-0.15, 0.17, 0], [0, 0.24, 0], [0.15, 0.17, 0], [0.24, -0.02, 0], [0.16, -0.24, 0]], () => 0.055, 8, iron(0x8a8078), { steps: 24, flat: 0.6 }));
        awning(b, -0.04, W + 0.04, 2.48, 1.1, 0.3, mix(L.roof, 0x8a6a50, 0.4), L.trim, 'plank'); hangingSign(b, d, 3, mu - 1.35, 1.6, 0x3f2c22, 'shield');
        for (let i = 0; i < 4; i++) b.at(0.6 + i * 0.2, 1.5 + (i % 2) * 0.06, 0.05, () => ring(b, 0.075, 0.016, iron(0x7a6a60), 14, 6), 0, 90);
      });
      // the forge stack is where the forge is
      { const r = bd.rooms.find((q) => q.kind === 'forge'), cx = r ? r.x + Math.min(1.4, r.w / 2) : p.x0 + 1.4, cy = r ? r.y + 0.6 : p.y0 + 0.6; b.box(cx, H * 0.5 + 0.95, cy, 1.05, H + 1.9, 0.95, stone(0x9a8672), { tx: 0.72, tz: 0.72, bevel: 0.03 }); chimney(b, cx, H + 1.4, cy, 1.25, 0x9c5a42, 0.66); }
      height = H + 3; for (const u of evenly(Math.round(W / 2.6) + 1, 0.12)) addPost(u, 0.95, wooden(2.14, L.trim, false));
      break;
    }
    case 'warehouse': {
      F(() => {
        const rise = Math.min(1.9, W * 0.19); gableAcross(b, W, D, H, rise, L.roof, { trim: L.trim, wall: { kind: 'board', c: L.c }, tin: v % 2 === 1 }); signBoard(b, d, key, W / 2, H + 0.36, 0.1, Math.min(W * 0.52, 5.4), 0x3f2c22, L.trim, 0.78);
        b.at(W / 2, H + rise * 0.74, 0.02, () => { b.push().scale(0.8, 0.8, 1); b.box(0, 0, 0, 0.9, 0.62, 0.06, wood(shade(L.door, 0.9), 0.08)); for (const s of [1, -1]) { b.box(s * 0.45, 0, 0.03, 0.08, 0.7, 0.05, trim); b.box(0, s * 0.33, 0.03, 0.98, 0.08, 0.05, trim); } b.beam([-0.4, -0.28, 0.045], [0.4, 0.28, 0.045], 0.03, 0.07, trim); b.pop(); }); b.beam([W / 2, H + rise - 0.16, -0.3], [W / 2, H + rise - 0.16, 0.95], 0.12, 0.13, wood(0x7a563a)); b.tube([[W / 2, H + rise - 0.2, 0.82], [W / 2, H + rise - 1.0, 0.82]], () => 0.014, 5, surf(0xc7a673, TEX.hair)); b.at(W / 2, H + rise - 1.62, 0.82, () => sackBody(b, 0, 0, 0, 0.2, 0.52, 0xcfb083));
        for (const u of [mu - 1.2, mu + 1.2]) void u; b.at(1.1, 1.4, 0.03, () => picture(b, d, 'icon7', 0, 0, 0, 0.7, 0.7)); b.at(W - 1.1, 1.4, 0.03, () => picture(b, d, 'stencil2', 0, 0, 0, 0.9, 0.5, 0xffffff));
        awning(b, mu - 2, mu + 2, 2.42, 1.05, 0.26, L.roof, L.trim, 'tin');
      });
      height = H + 2.1; for (const u of [mu - 1.9, mu + 1.9]) addPost(u, 0.92, wooden(2.12, L.trim === 0xe9d9b8 ? 0x7a563a : L.trim, false));
      break;
    }
    default: {
      const style = (hashString(bd.id) + v) % 3, rise = Math.min(1.65, Math.min(W, D) * 0.24);
      F(() => {
        const wall = { kind: L.wall === 'log' ? ('board' as const) : L.wall, c: L.wall === 'log' ? 0x9a7350 : L.c };
        if (style === 0) gableAcross(b, W, D, H, rise, L.roof, { trim: L.trim, wall, vent: true });
        else if (style === 1) { // ridge parallel to the street
          b.at(0, 0, 0, () => { if (front === 'E') b.push().move(0, 0, -D).rotY(-90); else b.push().move(W, 0, 0).rotY(90); /* the end wall goes where the camera sees it */ gableAcross(b, D, W, H, rise, L.roof, { trim: L.trim, wall, vent: true }); b.pop(); });
        } else hip(b, W, D, H, rise * 1.05, L.roof, L.trim, 0.32);
        const cx = style === 1 ? W * 0.3 : W * 0.78; chimney(b, cx, H + 0.2, -D * 0.5, 1.6 + (style === 1 ? 0.5 : 0.1), v % 2 ? 0x9c8c7a : 0xa8604a, 0.5);
        if (style === 0) awning(b, -0.04, W + 0.04, 2.44, 1.08, 0.22, mix(L.roof, L.accent, 0.3), L.trim); else if (style === 1) awning(b, mu - 1.5 < 0 ? 0 : mu - 1.5, Math.min(W, mu + 1.5), 2.42, 1.06, 0.24, L.accent, L.trim, 'plank'); else b.at(mu - 1.1, 0, 1.06, () => gableAcross(b, 2.2, 1.06, 2.22, 0.55, L.roof, { trim: L.trim, wall, over: 0.14, end: 0.1 }));
        signBoard(b, d, key, mu + (mu > W / 2 ? -1.45 : 1.45), 0.62, 0.06, 1.25, 0xc9a06a, 0x8a6243, 0.3);
      });
      const us = style === 0 ? evenly(Math.round(W / 2.4) + 1, 0.12) : style === 1 ? [Math.max(0.1, mu - 1.4), Math.min(W - 0.1, mu + 1.4)] : [mu - 0.95, mu + 0.95]; for (const u of us) addPost(u, 0.94, wooden(2.16, L.trim, style !== 1)); height = H + 2;
    }
  }
  if (b.warp) b.warp = null;
  return { shell: b.build(), posts, doors, panes, wall: { kind: L.wall, c: L.c }, trim: L.trim, height, ...(round ? { glass: glass.build(), openDoors } : {}) };
}

function windowStyle(bd: Building, L: Look): WindowStyle {
  const h = hashString(bd.id) + bd.variant;
  switch (bd.kind) {
    case 'sheriff_office': return { frame: L.trim, bars: true, hood: 'flat' };
    case 'bank': return { frame: L.trim, hood: 'arch', bars: true, curtain: 0x54705f };
    case 'church': return { frame: L.trim, hood: 'peak', glass: `glass${h % 3}` };
    case 'saloon': return { frame: L.trim, hood: 'peak', curtain: 0xa5453a };
    case 'hotel': return { frame: L.trim, shutters: L.accent, hood: 'flat', curtain: 0xf0e6cf };
    case 'clinic': return { frame: L.trim, hood: 'flat', curtain: 0xf4ecd8, box: h % 2 === 0 };
    case 'residence': return { frame: L.trim, hood: h % 2 ? 'peak' : 'flat', box: h % 3 !== 0, curtain: [0xf0e6cf, 0xb5c2b4, 0xd8a08a][h % 3] as number, ...(h % 2 ? { shutters: L.accent } : {}) };
    default: return { frame: L.trim, hood: 'flat' };
  }
}

function opening(b: Builder, d: Decals, p: BuildingPlan, s: Side, o: Opening, L: Look, win: WindowStyle, front: boolean, panes: Pane[], round = false): void {
  const y = o.level * STOREY;
  if (o.type === 'window') {
    windowUnit(b, d, o.u, y, win);
    const at = facePoint(p, s, o.u + 0.5, 0.02);
    panes.push({ side: s, x: at.x, y: at.y, z: y + (WIN_Y0 + WIN_Y1) / 2, w: WIN_W, h: WIN_Y1 - WIN_Y0 });
    return;
  }
  doorFrame(b, o.u, y, L.trim, { hood: true, reveal: !round });
  if (o.door && !round) doorLeaves(b, o.u, y, o.door.style, L.door, true); // seen through the doorway when the closed leaf is hidden
  if (front && o.door?.kind === 'main') b.box(o.u + 0.5, y + 0.015, 0.22, 0.8, 0.03, 0.3, surf(0x8a5a3c, TEX.hay, { spec: 0.02 }), { bevel: 0.008 });
}

/** False front above the eaves. */
function parapet(b: Builder, w: number, y: number, h: number, L: Look, shape: 'arch' | 'step'): void {
  const n = Math.round(w / 0.3), top = (u: number): number => { const t = Math.abs(u / w - 0.5) * 2; return shape === 'arch' ? h * (0.72 + 0.62 * Math.pow(Math.max(0, Math.cos(t * 1.9)), 0.8) * (t < 0.62 ? 1 : 0) + (t >= 0.62 ? 0 : 0)) : t < 0.42 ? h * 1.2 : t < 0.78 ? h * 0.95 : h * 0.7; };
  for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n) * w, t = top(u); if (L.wall === 'brick') b.box(u, y + t / 2, -0.08, w / n + 0.002, t, 0.2, surf(L.c, TEX.brick, { spec: 0.08 }), { bevel: 0.002 }); else if (L.wall === 'stone') b.box(u, y + t / 2, -0.08, w / n + 0.002, t, 0.2, stone(L.c), { bevel: 0.006 }); else b.box(u, y + t / 2, -0.07, w / n - 0.008, t, 0.12, coat(L.c, 0.06), { grain: 'y', bevel: 0.012 }); }
  const tr = coat(L.trim, 0.05); let from = 0, cur = top((0.5 / n) * w);
  if (shape === 'step') for (let i = 1; i <= n; i++) { const t = i < n ? top(((i + 0.5) / n) * w) : -1; if (Math.abs(t - cur) > 0.01) { const a = (from / n) * w, e = (i / n) * w; b.box((a + e) / 2, y + cur + 0.05, -0.02, e - a + 0.14, 0.13, 0.3, tr, { bevel: 0.025 }); from = i; cur = t; } }
  else for (let i = 0; i < n; i++) { const a = (i / n) * w, e = ((i + 1) / n) * w, t0 = top(a + 0.01), t1 = top(e - 0.01); b.beam([a - 0.01, y + t0 + 0.05, -0.02], [e + 0.01, y + t1 + 0.05, -0.02], 0.3, 0.12, tr, 0.02); }
  for (let i = 0; i < Math.round(w / 0.55); i++) { const u = 0.3 + i * 0.55; if (u < w - 0.2) b.box(u, y + 0.02, 0.07, 0.09, 0.2, 0.14, tr, { bevel: 0.015 }); } b.box(w / 2, y + 0.13, 0.05, w + 0.12, 0.07, 0.24, tr, { bevel: 0.018 });
  // braces hold the front from behind
  for (let i = 0; i < 4; i++) { const u = w * (0.14 + i * 0.24); b.beam([u, y + h * 0.75, -0.14], [u, y + 0.1, -0.95], 0.07, 0.07, wood(0x7a5a44)); }
}
/** Low gable hidden behind a false front, with the side wall closed underneath. */
function backRoof(b: Builder, p: BuildingPlan, front: Side, w: number, d: number, y: number, rise: number, L: Look): void {
  onFace(b, p, front, () => { b.at(0, 0, -0.16, () => gableAcross(b, w, d - 0.16, y, rise, L.roof, { trim: L.trim, over: 0.22, end: 0.0, front: false, back: true })); chimney(b, w * 0.8, y + 0.1, -d * 0.55, 1.25, 0xa8604a, 0.5); for (const [u, z] of [[0.25, 0.3], [0.45, 0.62]] as const) b.at(w * u, y + rise * 0.8, -d * z, () => { b.box(0, 0.12, 0, 0.46, 0.3, 0.46, wood(0x7a5a44)); b.box(0, 0.29, 0, 0.56, 0.05, 0.56, surf(0x6a625c, TEX.metal, { spec: 0.3 })); }); });
}
function flatRoof(b: Builder, p: BuildingPlan, front: Side, w: number, d: number, y: number, c: number): void {
  onFace(b, p, front, () => {
    b.box(w / 2, y + 0.12, -d / 2, w - 0.1, 0.06, d - 0.1, surf(c, TEX.gravel, { spec: 0.04 }), { bevel: 0.004 }); const s = stone(0xc2b096); for (const x of [0.02, w - 0.02]) { b.box(x, y + 0.28, -d / 2, 0.24, 0.44, d, stone(0xb8a58c), { bevel: 0.02 }); b.box(x, y + 0.53, -d / 2, 0.34, 0.09, d + 0.1, s, { bevel: 0.025 }); } b.box(w / 2, y + 0.28, -d + 0.05, w, 0.44, 0.24, stone(0xb8a58c), { bevel: 0.02 });
    // skylight and stack
    b.at(w * 0.35, y + 0.15, -d * 0.5, () => { b.box(0, 0.12, 0, 1.6, 0.24, 1.1, wood(0x5f7a68)); shingles(b, [-0.85, 0.24, 0.6], [0.85, 0.24, 0.6], [0.85, 0.62, 0], [-0.85, 0.62, 0], 0x8fb0b0, { tin: true }); shingles(b, [0.85, 0.24, -0.6], [-0.85, 0.24, -0.6], [-0.85, 0.62, 0], [0.85, 0.62, 0], 0x8fb0b0, { tin: true }); }); chimney(b, w * 0.82, y + 0.1, -d * 0.7, 1.2, 0xa8604a, 0.5);
  });
}
function steeple(b: Builder, p: BuildingPlan, H: number, rise: number, L: Look): void {
  const r = p.building.rooms.find((q) => q.kind === 'bell_tower'), s = 2.0;
  const cx = r ? Math.max(p.x0 + s / 2, Math.min(p.x1 - s / 2, r.x + r.w / 2)) : p.x0 + s / 2 + 0.3, cz = r ? Math.max(p.y0 + s / 2, r.y + r.h / 2 - 0.3) : p.y0 + s / 2;
  const t = coat(L.trim, 0.04), y0 = H - 0.2, y1 = H + rise + 0.9;
  b.at(cx, 0, cz, () => {
    b.box(0, (y0 + y1) / 2, 0, s - 0.1, y1 - y0, s - 0.1, wood(shade(L.c, 0.8)));
    for (const ry of [0, 90]) b.at(0, 0, 0, () => b.at(-s / 2, 0, s / 2, () => { cladding(b, 'clap', L.c, s, y0, y1, [], 0.05); for (const x of [0.05, s - 0.05]) b.box(x, (y0 + y1) / 2, 0.02, 0.14, y1 - y0, 0.07, t, { grain: 'y' }); }), ry);
    b.box(0, y1 + 0.06, 0, s + 0.34, 0.14, s + 0.34, t, { bevel: 0.03 });
    // belfry with the bell
    const bh = 1.15; for (const x of [-0.8, 0.8]) for (const z of [-0.8, 0.8]) b.box(x, y1 + 0.12 + bh / 2, z, 0.2, bh, 0.2, t, { grain: 'y', bevel: 0.02 }); b.box(0, y1 + 0.14, 0, 1.6, 0.04, 1.6, wood(0x6a5040)); for (const ry of [0, 90]) b.at(0, y1 + 0.12, 0, () => { b.at(0, 0, 0.8, () => railing(b, -0.75, 0.75, 0, 0, L.trim, 0.4)); b.at(0, bh - 0.02, 0.8, () => b.slab([[-0.8, 0], [0.8, 0], [0.8, -0.34], [0.66, -0.34], [0.5, -0.16], [0.2, -0.05], [-0.2, -0.05], [-0.5, -0.16], [-0.66, -0.34], [-0.8, -0.34]], 0.12, t, { bevel: 0.015 })); }, ry);
    b.at(0, y1 + 0.5, 0, () => { b.lathe([[0.36, 0], [0.33, 0.05], [0.24, 0.24], [0.2, 0.44], [0.1, 0.56], [0, 0.58]], 20, brass); b.ball(0, -0.02, 0, 0.07, 0.08, 0.07, iron(), 8); b.rod([-0.8, 0.64, 0], [0.8, 0.64, 0], 0.045, 0.045, 8, wood(0x6a4a36)); });
    const y2 = y1 + 0.12 + bh; b.box(0, y2 + 0.05, 0, s + 0.42, 0.13, s + 0.42, t, { bevel: 0.03 }); const e = s / 2 + 0.16, tip = y2 + 2.5; const c: [number, number, number][] = [[e, y2 + 0.1, e], [e, y2 + 0.1, -e], [-e, y2 + 0.1, -e], [-e, y2 + 0.1, e]]; for (let i = 0; i < 4; i++) shingles(b, c[(i + 3) % 4]!, c[i]!, [0, tip, 0], [0, tip, 0], L.roof, { course: 0.3 });
    b.at(0, tip - 0.05, 0, () => { b.ball(0, 0.02, 0, 0.09, 0.1, 0.09, gold, 10); b.box(0, 0.42, 0, 0.07, 0.72, 0.07, gold); b.at(0, 0.52, 0, () => b.box(0, 0, 0, 0.42, 0.07, 0.07, gold), 45); });
  });
}
/** Life on the long side: painted advert, woodpile, ladder, patched boards. */
function sideDressing(b: Builder, d: Decals, p: BuildingPlan, s: Side, w: number, L: Look, list: readonly Opening[]): void {
  const free = (a: number, e: number, lv: number): boolean => a > 0.2 && e < w - 0.2 && !list.some((o) => o.level === lv && o.u + 1 > a && o.u < e);
  const k = p.building.kind;
  if (k === 'saloon' || k === 'warehouse') for (let u = 0.6; u < w - 3.2; u += 0.4) if (free(u, u + 2.6, 0)) { b.box(u + 1.3, 1.45, 0.012, 2.6, 1.2, 0.02, wood(k === 'saloon' ? 0xe2c48a : 0x5f3a2c, 0.03), { bevel: 0.004 }); picture(b, d, k === 'saloon' ? 'saloonsign' : 'general', u + 1.3, 1.45, 0.026, 2.3, k === 'saloon' ? 1.0 : 0.46); break; }
  if (k !== 'saloon' && k !== 'warehouse' && k !== 'church' && k !== 'bank') {
    const key = ['general', 'express', 'saloonsign'][hashString(p.building.id) % 3] as string, H = key === 'saloonsign' ? 1.1 : 0.62;
    if (L.wall === 'clap' || L.wall === 'board' || L.wall === 'brick') for (let u = 0.8; u < w - 3.4; u += 0.5) if (free(u, u + 2.8, 0)) { picture(b, d, key, u + 1.4, 1.45, 0.014, 2.8, H, 0xc9bda8); break; }
    if (k === 'residence' || k === 'clinic') for (let u = w - 1.4; u > 0.6; u -= 0.4) if (free(u, u + 0.9, 0)) {
      for (let i = 0; i < 34; i++) { const t = i / 34, y = t * 2.3, q = u + 0.45 + Math.sin(t * 7) * 0.16 + b.rnd.j(0.34 * (1 - t * 0.5)); b.ball(q, y, 0.03, 0.1, 0.09, 0.05, surf(shade(b.rnd.chance(0.5) ? PAL.leaf : PAL.leafDark, b.rnd.range(0.85, 1.15)), TEX.grass, { jit: 0.1 }), 6); }
      for (let i = 0; i < 9; i++) b.ball(u + 0.45 + b.rnd.j(0.4), b.rnd.range(0.4, 2.2), 0.09, 0.035, 0.035, 0.03, surf(b.rnd.pick([0xe9b949, 0xd8674a, 0xf0e4c4]), TEX.flat), 6);
      break;
    }
  }
  for (let i = 0; i < Math.round(w / 3); i++) { const u = b.rnd.range(0.5, w - 0.9), y = b.rnd.range(0.5, 2.2); if (L.wall === 'clap' && free(u - 0.1, u + 0.7, 0) && b.rnd.chance(0.6)) b.at(u + 0.3, y, 0.02, () => { b.box(0, 0, 0, 0.62, 0.17, 0.025, wood(0xa58a6c, 0.1)); for (const q of [-0.26, 0.26]) b.ball(q, 0.02, 0.014, 0.013, 0.013, 0.008, iron(), 5); }, 0, 0, b.rnd.j(7)); }
  void lanternBody; void polish; void PAL; void s; void DOOR_H; void WALL; void gableEnd;
}
