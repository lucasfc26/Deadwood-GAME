import { FLOORS, STOREY, type Building, type Level, type TownMap } from '@deadwood/shared';
import type * as THREE from 'three';
import { Builder, hashString, surf, type Surf } from '../geometry/builder';
import type { Decals } from '../materials/decals';
import { TEX } from '../materials/layers';
import { PAL, mix, shade } from '../materials/palette';
import { cloth, coat, glassy, iron, paint, stone, wood } from '../props/kit';
import { cladding, doorFrame, doorLeaves, holesOf, type DoorStyle, type WallKind } from './parts';
import { DOOR_H, DOOR_W, WIN_W, WIN_Y0, WIN_Y1, faceWidth, roomAt, type BuildingPlan, type Opening } from './plan';

/** Height at which partitions and the two walls nearest the camera are cut. */
export const LOW = 0.62;
const CAP = 0x4a3428;

type Paper = 'stripe' | 'damask' | 'plaster' | 'board' | 'brick' | 'stone' | 'tile' | 'steel';
export interface RoomStyle { dado: number; dadoKind: 'panel' | 'board' | 'tile' | 'stone' | 'none'; paper: number; kind: Paper; trim: number }
const st = (dado: number, dadoKind: RoomStyle['dadoKind'], paper: number, kind: Paper, trim: number): RoomStyle => ({ dado, dadoKind, paper, kind, trim });

const ROOMS: Record<string, RoomStyle> = {
  bar: st(0x7a4630, 'panel', 0xa5493f, 'damask', 0xd0a062), gambling_den: st(0x5f3a2c, 'panel', 0x4d7058, 'damask', 0xc9a05c), private_room: st(0x6f4232, 'panel', 0x8d4a52, 'damask', 0xd0a062),
  dining: st(0x8a5a3c, 'panel', 0xc9a56c, 'stripe', 0xe6cfa4), reception: st(0x7d4f36, 'panel', 0x7f9a86, 'stripe', 0xe6cfa4), guest_room: st(0xa0714a, 'panel', 0xd0b080, 'stripe', 0xf0e0bc), balcony: st(0x9a6a48, 'panel', 0xb5684a, 'damask', 0xe6cfa4),
  corridor: st(0x7d5038, 'panel', 0xc2a072, 'stripe', 0xe6cfa4), office: st(0x6f4430, 'panel', 0x6f8078, 'stripe', 0xd9b880), loading_office: st(0x8a6243, 'board', 0xb59a74, 'board', 0xd9b880),
  bathroom: st(0xe2e4d8, 'tile', 0x8fb0ac, 'plaster', 0xf3ead8), kitchen: st(0xdcd6c0, 'tile', 0xd9b980, 'plaster', 0xe9d9b8), treatment: st(0xdfe6dc, 'tile', 0xb5cbbf, 'plaster', 0xf3ead8), pharmacy: st(0xdfe6dc, 'tile', 0xa9c2b4, 'plaster', 0xf3ead8), ward: st(0xdfe6dc, 'tile', 0xc9d2c2, 'plaster', 0xf3ead8), clinic_reception: st(0x8fa89c, 'panel', 0xe2d8bc, 'stripe', 0xf3ead8),
  sheriff_room: st(0x8a5a3c, 'board', 0xb8875a, 'plaster', 0xd9b880), cells: st(0x8f8274, 'stone', 0xa89a88, 'stone', 0x6f6459), interrogation: st(0x7f756a, 'stone', 0x9a8f80, 'stone', 0x6f6459), archive: st(0x7a563c, 'board', 0xa58a68, 'board', 0xc9a878),
  teller_area: st(0x6a4230, 'panel', 0x5f7a68, 'damask', 0xd4ad71), customer_area: st(0x6a4230, 'panel', 0xd4b884, 'damask', 0xe6cfa4), vault: st(0x6f787a, 'none', 0x7f898b, 'steel', 0x565f62), documents: st(0x7a4c34, 'panel', 0x9a8a6a, 'stripe', 0xd9b880),
  nave: st(0xa87850, 'board', 0xf0e6d2, 'plaster', 0xe0c490), sacristy: st(0x8a5f44, 'panel', 0xd9c49c, 'plaster', 0xe0c490), bell_tower: st(0x9a8c7a, 'stone', 0xb3a591, 'stone', 0x8a6243),
  forge: st(0x7d6e62, 'stone', 0x94785c, 'board', 0x6f4f3a), waiting_room: st(0x6f7f6a, 'board', 0xe0cc9c, 'plaster', 0xf0e0bc), ticket_office: st(0x7a4c34, 'panel', 0xc28a5a, 'stripe', 0xe6cfa4),
  living: st(0x9a6a48, 'panel', 0xb5c2a0, 'stripe', 0xf0e0bc), bedroom: st(0xa87a54, 'panel', 0xa8b8c4, 'stripe', 0xf0e0bc), entry: st(0x8a5f44, 'panel', 0xd9b980, 'stripe', 0xf0e0bc),
};
const BARE = st(0x94704f, 'board', 0xa88460, 'board', 0x7a583e);
export const roomStyle = (kind: string | undefined, seed: number): RoomStyle => {
  const s = (kind && ROOMS[kind]) || BARE;
  // rooms that come in numbers do not repeat the same paper
  return kind === 'guest_room' || kind === 'bedroom' || kind === 'living' ? { ...s, paper: [s.paper, 0xc99a8a, 0x9fb09a, 0xa9b2c4, 0xd9bd8a][seed % 5] as number } : s;
};

function upper(s: RoomStyle): Surf {
  switch (s.kind) {
    case 'stripe': return surf(s.paper, TEX.paperStripe, { spec: 0.04 });
    case 'damask': return surf(s.paper, TEX.paperDamask, { spec: 0.08 });
    case 'brick': return surf(s.paper, TEX.brick, { spec: 0.06 });
    case 'stone': return surf(s.paper, TEX.masonry, { spec: 0.08 });
    case 'steel': return surf(s.paper, TEX.metal, { spec: 0.5, gloss: 0.5, metal: 0.25 });
    case 'tile': return surf(s.paper, TEX.checker, { spec: 0.3 });
    default: return surf(s.paper, TEX.plaster, { spec: 0.04 });
  }
}
/** Dressing of [a, e] x [y0, y1] of a wall seen from the room, in face space with z = 0 on the surface. */
function dressing(b: Builder, s: RoomStyle, a: number, e: number, y0: number, y1: number, full: boolean): void {
  const w = e - a, m = (a + e) / 2, D = 0.92;
  if (w < 0.01 || y1 - y0 < 0.01) return;
  const band = (lo: number, hi: number, fn: (l: number, h: number) => void): void => { const l = Math.max(lo, y0), h = Math.min(hi, y1); if (h - l > 0.02) fn(l, h); };
  const dadoTop = s.dadoKind === 'none' ? 0 : D;
  band(0, dadoTop, (l, h) => {
    if (s.dadoKind === 'tile') { b.box(m, (l + h) / 2, 0, w, h - l, 0.03, surf(s.dado, TEX.flat, { spec: 0.5, gloss: 0.6 }), { bevel: 0.002 }); const n = Math.round((h - l) / 0.153); for (let i = 1; i <= n; i++) b.box(m, l + ((h - l) * i) / n, 0.014, w, 0.008, 0.004, paint(shade(s.dado, 0.72)), { bevel: 0.001 }); for (let u = Math.ceil(a / 0.2) * 0.2; u < e - 0.01; u += 0.2) b.box(u, (l + h) / 2, 0.014, 0.008, h - l, 0.004, paint(shade(s.dado, 0.72)), { bevel: 0.001 }); }
    else if (s.dadoKind === 'stone') { const rows = Math.max(1, Math.round((h - l) / 0.3)); for (let r = 0; r < rows; r++) for (let k = 0, n = Math.max(1, Math.round(w / 0.5)); k < n; k++) b.box(a + ((k + 0.5) / n) * w, l + ((r + 0.5) / rows) * (h - l), b.rnd.next() * 0.01, w / n - 0.012, (h - l) / rows - 0.012, 0.05, stone(shade(s.dado, b.rnd.range(0.9, 1.08))), { bevel: 0.018 }); }
    else { const n = Math.max(1, Math.round(w / (s.dadoKind === 'panel' ? 0.5 : 0.17))), p = w / n, c = coat(s.dado, 0.05, { spec: 0.24, gloss: 0.4 });
      for (let i = 0; i < n; i++) { const x = a + (i + 0.5) * p; if (s.dadoKind === 'board') b.box(x, (l + h) / 2, 0, p - 0.01, h - l, 0.035, wood(s.dado, 0.1), { grain: 'y', bevel: 0.008 }); else { b.box(x, (l + h) / 2, 0, p, h - l, 0.02, c, { grain: 'y', bevel: 0.001 }); const ph = h - l - 0.24; if (ph > 0.1) { b.box(x, l + 0.14 + ph / 2, 0.014, p - 0.13, ph, 0.022, coat(shade(s.dado, 1.1), 0.05, { spec: 0.24 }), { grain: 'y', bevel: 0.016 }); } } } }
  });
  if (dadoTop > 0 && y1 >= D && y0 < D) b.box(m, D + 0.02, 0.024, w, 0.065, 0.055, coat(s.trim, 0.04), { bevel: 0.014 });
  band(dadoTop, STOREY, (l, h) => { if (s.kind === 'board') { const n = Math.max(1, Math.round(w / 0.24)); for (let i = 0; i < n; i++) b.box(a + ((i + 0.5) / n) * w, (l + h) / 2, -0.004, w / n - 0.008, h - l, 0.03, wood(s.paper, 0.1), { grain: 'y', bevel: 0.006 }); } else b.quad([a, l, 0.004], [e, l, 0.004], [e, h, 0.004], [a, h, 0.004], upper(s), [a, l, e, h]); });
  if (s.kind === 'steel') for (let u = Math.ceil(a * 2) / 2; u < e; u += 0.5) for (let y = Math.max(0.15, y0 + 0.1); y < y1; y += 0.48) b.ball(u, y, 0.01, 0.022, 0.022, 0.012, iron(0x59615f), 6);
  if (y0 < 0.1) b.box(m, 0.075, 0.026, w, 0.15, 0.05, coat(shade(s.dadoKind === 'none' ? s.trim : s.dado, 0.72), 0.04), { bevel: 0.012 });
  if (full && y1 > STOREY - 0.1) b.box(m, STOREY - 0.07, 0.035, w, 0.14, 0.09, coat(s.trim, 0.04), { bevel: 0.025 });
}

/** North and west walls of one storey, seen from inside, at full height. Built with the floor at y = 0. */
/** `round`: the four walls, thin enough to share the space with the facade and with real holes for windows. */
export function buildBackWalls(p: BuildingPlan, level: Level, d: Decals, round = false): THREE.InstancedBufferGeometry {
  const bd = p.building, seed = hashString(bd.id), b = new Builder(false, seed + level);
  for (const side of round ? (['N', 'W', 'S', 'E'] as const) : (['N', 'W'] as const)) {
    const w = faceWidth(p, side), list = p.faces[side].filter((o) => o.level === level);
    // room frame: x along the wall, z into the room
    const run = (fn: () => void): void => { if (side === 'N') b.at(p.x0, 0, p.y0 + 0.08, fn); else if (side === 'W') b.at(p.x0 + 0.08, 0, p.y1, fn, 90); else if (side === 'S') b.at(p.x1, 0, p.y1 - 0.08, fn, 180); else b.at(p.x1 - 0.08, 0, p.y0, fn, -90); };
    const local: Opening[] = list.map((o) => ({ ...o, level: 0, u: w - 1 - o.u })), holes = holesOf(local);
    run(() => {
      // structure behind the paper, with its cut face on top
      for (let i = 0; i < w; i++) {
        const o = local.find((q) => q.u === i), h = holes[local.indexOf(o as Opening)], tx = side === 'N' ? p.x0 + i + 0.5 : side === 'W' ? p.x0 + 0.5 : side === 'S' ? p.x1 - i - 0.5 : p.x1 - 0.5, ty = side === 'N' ? p.y0 + 0.5 : side === 'W' ? p.y1 - i - 0.5 : side === 'S' ? p.y1 - 0.5 : p.y0 + i + 0.5;
        const room = roomAt(bd, level, tx, ty), s = roomStyle(room?.kind, room ? hashString(room.id) : 0), core = paint(shade(s.paper, 0.6)), z = round ? -0.045 : -0.1, deep = round ? 0.06 : 0.17;
        const slab = (a: number, e: number, y0: number, y1: number): void => { if (e - a > 0.01 && y1 - y0 > 0.01) { b.box((a + e) / 2, (y0 + y1) / 2, z, e - a, y1 - y0, deep, core, { bevel: 0.001 }); dressing(b, s, a, e, y0, y1, true); } };
        if (!h) slab(i, i + 1, 0, STOREY);
        else { slab(i, h.u0, 0, STOREY); slab(h.u1, i + 1, 0, STOREY); slab(h.u0, h.u1, h.y1, STOREY); if (h.y0 > 0) slab(h.u0, h.u1, 0, h.y0); }
        if (o?.type === 'window') innerWindow(b, i, s, room?.kind === 'nave' ? d.uv(`glass${seed % 3}`) : null, hashString(bd.id + (room?.id ?? '')), round);
        if (o?.type === 'door') doorFrame(b, i, 0, s.trim, { hood: true, thick: 0.09 });
        // pilaster where two rooms meet
        const nx = side === 'N' ? roomAt(bd, level, tx - 1, ty) : side === 'W' ? roomAt(bd, level, tx, ty + 1) : side === 'S' ? roomAt(bd, level, tx + 1, ty) : roomAt(bd, level, tx, ty - 1); if (i > 0 && nx && room && nx.id !== room.id) b.box(i, STOREY / 2, 0.0, 0.14, STOREY, 0.09, coat(s.trim, 0.04), { grain: 'y', bevel: 0.015 });
      }
      if (!round) b.box(w / 2, STOREY + 0.012, -0.09, w + 0.02, 0.05, 0.22, wood(CAP, 0.06), { bevel: 0.01 });
    });
  }
  if (!round) b.box(p.x0, STOREY / 2, p.y0, 0.2, STOREY + 0.05, 0.2, wood(CAP, 0.05), { grain: 'y' });
  return b.build();
}
function innerWindow(b: Builder, u: number, s: RoomStyle, glass: readonly [number, number, number, number] | null, seed: number, round = false): void {
  const c = u + 0.5, y0 = WIN_Y0, y1 = WIN_Y1, h = y1 - y0, m = (y0 + y1) / 2, w = WIN_W, f = coat(s.trim, 0.04, { spec: 0.2 });
  if (glass) b.quad([c - w / 2, y0, -0.07], [c + w / 2, y0, -0.07], [c + w / 2, y1, -0.07], [c - w / 2, y1, -0.07], surf(0xffffff, TEX.decal, { glow: 0.55 }), glass);
  else if (round) { // the thickness of the wall, seen through the hole
    for (const k of [1, -1]) b.box(c + k * (w / 2 + 0.02), m, -0.06, 0.05, h + 0.06, 0.16, f, { bevel: 0.004 }); for (const y of [y0 - 0.02, y1 + 0.02]) b.box(c, y, -0.06, w + 0.08, 0.05, 0.16, f, { bevel: 0.004 });
  } else for (let i = 0; i < 4; i++) b.quad([c - w / 2, y0 + (h * i) / 4, -0.07], [c + w / 2, y0 + (h * i) / 4, -0.07], [c + w / 2, y0 + (h * (i + 1)) / 4, -0.07], [c - w / 2, y0 + (h * (i + 1)) / 4, -0.07], glassy([0xe0b888, 0xecd2a4, 0xf0e2c0, 0xdfe6da][i] as number, 0.5));
  b.box(c, m, -0.045, 0.035, h, 0.035, f, { grain: 'y' }); b.box(c, y0 + h * 0.52, -0.045, w, 0.04, 0.035, f);
  for (const k of [1, -1]) b.box(c + k * (w / 2 + 0.035), m, 0.02, 0.09, h + 0.06, 0.06, f, { grain: 'y', bevel: 0.012 });
  b.box(c, y1 + 0.045, 0.025, w + 0.2, 0.1, 0.075, f, { bevel: 0.012 }); b.box(c, y0 - 0.03, 0.05, w + 0.2, 0.06, 0.14, f, { bevel: 0.012 });
  if (glass || s.dadoKind === 'stone' || s.kind === 'board') return;
  const cu = cloth([0xb5483e, 0xe9d9b8, 0x6f8a78, 0xc98a4a, 0x7a8fa8][seed % 5] as number); b.rod([c - w / 2 - 0.16, y1 + 0.13, 0.09], [c + w / 2 + 0.16, y1 + 0.13, 0.09], 0.014, 0.014, 6, surf(PAL.brass, TEX.metal, { spec: 0.7, gloss: 0.7, metal: 0.6 }));
  for (const k of [1, -1]) b.sheet(12, 8, (p, t) => { const tie = 0.45 + 0.55 * Math.min(1, Math.abs(t - 0.38) * 2.2); return [c + k * (w / 2 + 0.15 - p * 0.3 * tie), y0 - 0.16 + (h + 0.3) * t, 0.09 + 0.018 * Math.sin(p * 19)]; }, cu, { tone: (p) => 0.84 + 0.18 * Math.sin(p * 19) });
}

/** Floors of a storey: real boards, slabs and tiles. The top surface is at y = 0. */
export function buildFloor(map: TownMap, bd: Building, level: Level, tag: number): THREE.InstancedBufferGeometry {
  const b = new Builder(false, hashString(bd.id) + 31 * level), r = bd.rect, F = map.floors[level];
  const at = (x: number, y: number): string => FLOORS[F[y * map.width + x] ?? 0] ?? 'none';
  const base = [0xb07c50, 0xa87a58, 0xba8a5c, 0x9f7452][tag % 4] as number, dark = shade(mix(base, 0x6a4a38, 0.6), 0.95);
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const k = at(x, y);
    if (k === 'none') continue;
    const room = roomAt(bd, level, x + 0.5, y + 0.5), rs = room ? hashString(room.id) : 0;
    if (k === 'planks' || k === 'planks_dark') {
      const c = k === 'planks' ? base : dark;
      for (let i = 0; i < 4; i++) {
        const row = y * 4 + i, joint = (Math.imul(row, 2654435761) >>> 0) % 5, cut = (x + joint) % 5 === 0 ? ((row * 37) % 60) / 100 + 0.2 : 0, tone = (q: number): number => shade(c, 0.9 + (((Math.imul(row * 7 + Math.floor((x + joint) / 5) + q, 40503) >>> 0) % 100) / 100) * 0.2);
        const plank = (a: number, e: number, q: number): void => { b.box(x + (a + e) / 2, -0.02, y + (i + 0.5) / 4, e - a + (e === 1 ? 0.004 : 0), 0.04, 0.244, surf(tone(q), TEX.wood, { spec: 0.18, gloss: 0.4 }), { bevel: 0.006 }); };
        if (cut) { plank(0, cut - 0.004, 0); plank(cut, 1, 1); } else plank(0, 1, 1);
      }
    } else if (k === 'stone') for (const [i, j, w, h] of (x + y) % 2 ? [[0, 0, 0.6, 0.5], [0.6, 0, 0.4, 0.5], [0, 0.5, 0.4, 0.5], [0.4, 0.5, 0.6, 0.5]] : [[0, 0, 0.5, 0.6], [0.5, 0, 0.5, 0.4], [0, 0.6, 0.5, 0.4], [0.5, 0.4, 0.5, 0.6]]) b.box(x + (i as number) + (w as number) / 2, -0.03 + b.rnd.j(0.004), y + (j as number) + (h as number) / 2, (w as number) - 0.016, 0.06, (h as number) - 0.016, stone(shade(0xa39482, b.rnd.range(0.88, 1.08))), { bevel: 0.012 });
    else if (k === 'tile') { const pal = [[0xe6dcc6, 0x8fa8a0], [0xe9dcc0, 0xb5705a], [0xe4ddcc, 0x6f7f86]][rs % 3] as [number, number]; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) b.box(x + 0.25 + i * 0.5, -0.02, y + 0.25 + j * 0.5, 0.49, 0.04, 0.49, surf(shade(pal[(i + j) % 2] as number, b.rnd.range(0.94, 1.04)), TEX.flat, { spec: 0.35, gloss: 0.6 }), { bevel: 0.008 }); }
    else if (k === 'carpet') {
      const c = [0x9a3f3a, 0x4d6a58, 0x55698a, 0x8a5a3c, 0x74485c][rs % 5] as number;
      b.box(x + 0.5, -0.02, y + 0.5, 1.002, 0.04, 1.002, surf(shade(base, 0.8), TEX.wood, { spec: 0.15 }), { bevel: 0.001 });
      const q = (dx: number, dy: number): boolean => !!room && x + dx >= room.x && x + dx < room.x + room.w && y + dy >= room.y && y + dy < room.y + room.h;
      const l = q(-1, 0) ? 0 : 0.3, rr = q(1, 0) ? 0 : 0.3, t = q(0, -1) ? 0 : 0.3, u = q(0, 1) ? 0 : 0.3;
      const lay = (g: number, y1: number, s: Surf): void => { const X0 = x + (l ? l + g : 0), X1 = x + 1 - (rr ? rr + g : 0), Z0 = y + (t ? t + g : 0), Z1 = y + 1 - (u ? u + g : 0); if (X1 > X0 && Z1 > Z0) b.quad([X0, y1, Z1], [X1, y1, Z1], [X1, y1, Z0], [X0, y1, Z0], s, [X0, -Z1, X1, -Z0]); };
      lay(0, 0.012, surf(mix(c, 0xe9cf96, 0.7), TEX.felt, { spec: 0.02 })); lay(0.05, 0.015, surf(shade(c, 0.78), TEX.felt, { spec: 0.02 })); lay(0.12, 0.018, surf(c, TEX.carpet, { spec: 0.02 }));
    } else { b.quad([x, 0, y + 1], [x + 1, 0, y + 1], [x + 1, 0, y], [x, 0, y], surf(0x9a7250, TEX.dirt, { spec: 0.02 }), [x, -y - 1, x + 1, -y]); for (let i = 0; i < 3; i++) b.at(x + b.rnd.next(), 0.006, y + b.rnd.next(), () => b.box(0, 0, 0, 0.17, 0.006, 0.014, surf(PAL.straw, TEX.flat)), b.rnd.next() * 180); }
  }
  return b.build();
}

// ------------------------------------------------------------------------------------------------ shared pieces
export type Axis = 'N' | 'W';
/** Runs `fn` in the frame of the visible face of the edge at the origin; z = 0 is the wall line. */
function onEdge(b: Builder, axis: Axis, fn: () => void): void { if (axis === 'N') fn(); else b.at(0, 0, 1, fn, 90); }

/** What the visible side of a low wall looks like. */
export type LowStyle = { type: 'room'; s: RoomStyle } | { type: 'out'; kind: WallKind; c: number; trim: number } | { type: 'bars' };
export function buildLowWall(axis: Axis, s: LowStyle, look: number): THREE.InstancedBufferGeometry {
  const b = new Builder(false, 77 + look);
  onEdge(b, axis, () => {
    if (s.type === 'bars') {
      b.box(0.5, 0.09, 0, 1.0, 0.18, 0.16, stone(0x9a8c7c), { bevel: 0.02 }); const f = iron(0x57504a); for (const y of [0.3, 1.15, 2.0]) b.box(0.5, y, 0, 1.0, 0.055, 0.045, f, { bevel: 0.01 }); for (let i = 0; i < 7; i++) b.rod([(i + 0.5) / 7, 0.16, 0], [(i + 0.5) / 7, 2.1, 0], 0.018, 0.018, 7, f); for (const x of [0]) b.box(x, 1.08, 0, 0.075, 2.16, 0.075, f, { grain: 'y' });
      return;
    }
    const w = 1.12; b.box(0.5, LOW / 2, 0, w, LOW, 0.13, paint(s.type === 'out' ? shade(s.c, 0.8) : 0x6a5444), { bevel: 0.002 });
    if (s.type === 'room') b.at(0, 0, 0.068, () => dressing(b, s.s, -0.06, 1.06, 0, LOW, false)); else b.at(-0.06, 0, 0.075, () => { cladding(b, s.kind, s.c, w, 0.16, LOW, [], 0.1); b.box(w / 2, 0.08, 0, w, 0.16, 0.05, stone(shade(0x9c8a78, 0.96 + look * 0.04)), { bevel: 0.02 }); });
    const cap = s.type === 'room' ? s.s.trim : s.trim; b.box(0.5, LOW + 0.02, 0, w + 0.03, 0.065, 0.235, coat(mix(cap, 0xb08a60, 0.25), 0.05, { spec: 0.2 }), { bevel: 0.018 });
  });
  return b.build();
}
export function buildDoorFrame(axis: Axis, style: DoorStyle, trim: number): THREE.InstancedBufferGeometry {
  const b = new Builder(false, 5);
  onEdge(b, axis, () => {
    if (style === 'bars') { const f = iron(0x57504a); for (const x of [0.035, 0.965]) b.box(x, 1.08, 0, 0.08, 2.16, 0.09, f, { grain: 'y' }); b.box(0.5, 2.1, 0, 1, 0.09, 0.09, f); return; }
    if (style === 'metal') { const f = surf(0x6a7376, TEX.metal, { spec: 0.6, gloss: 0.55, metal: 0.3 }); for (const x of [0.01, 0.99]) b.box(x, 1.08, 0, 0.17, 2.16, 0.32, f, { grain: 'y', bevel: 0.03 }); b.box(0.5, 2.14, 0, 1.15, 0.2, 0.32, f, { bevel: 0.03 }); return; }
    doorFrame(b, 0, 0, trim, { thick: 0.1 }); b.box(0.5, 0.01, 0, DOOR_W, 0.02, 0.2, wood(shade(trim, 0.6)), { bevel: 0.006 });
  });
  return b.build();
}
/** `open` leaves swing away from the camera, from the jamb that keeps the doorway clear on screen. */
export function buildDoorLeaf(axis: Axis, style: DoorStyle, c: number, open: boolean): THREE.InstancedBufferGeometry {
  const b = new Builder(false, 9);
  onEdge(b, axis, () => {
    if (axis === 'W') { b.push().move(1, 0, 0).scale(-1, 1, 1); doorLeaves(b, 0, 0, style, c, open); b.pop(); } else doorLeaves(b, 0, 0, style, c, open);
  });
  return b.build();
}
/** Height of a doorway, for whoever aligns things with it. */
export const DOORWAY = DOOR_H;

/** Partitions at full height, dressed for the room on either side, and the ceiling of a storey. For whoever walks among them. */
export function buildPartitions(map: TownMap, p: BuildingPlan, level: Level): THREE.InstancedBufferGeometry {
  const bd = p.building, b = new Builder(false, hashString(bd.id) + 91 + level);
  const mine = p.inner.filter((e) => e.level === level);
  const sides = (e: { x: number; y: number; side: Axis }) => [roomAt(bd, level, e.x + 0.5, e.y + 0.5), e.side === 'N' ? roomAt(bd, level, e.x + 0.5, e.y - 0.5) : roomAt(bd, level, e.x - 0.5, e.y + 0.5)] as const;
  // rooms that a barred door joins are separated by bars all along
  const pair = (e: { x: number; y: number; side: Axis }): string => sides(e).map((r) => r?.id ?? '').sort().join('|');
  const barred = new Set(mine.filter((e) => e.door?.style === 'bars').map(pair));
  for (const e of mine) {
    const [near, far] = sides(e), face = (fn: () => void): void => { if (e.side === 'N') b.at(e.x, 0, e.y, fn); else b.at(e.x, 0, e.y + 1, fn, 90); };
    const style = (r: typeof near): RoomStyle => roomStyle(r?.kind, r ? hashString(r.id) : 0), a = style(near), z = style(far);
    if (barred.has(pair(e))) {
      const f = iron(0x57504a);
      face(() => {
        if (!e.door) { b.box(0.5, 0.09, 0, 1.0, 0.18, 0.16, stone(0x9a8c7c), { bevel: 0.02 }); for (const y of [0.3, 1.15, 2.0]) b.box(0.5, y, 0, 1.0, 0.055, 0.045, f, { bevel: 0.01 }); for (let i = 0; i < 7; i++) b.rod([(i + 0.5) / 7, 0.16, 0], [(i + 0.5) / 7, 2.1, 0], 0.018, 0.018, 7, f); b.box(0, 1.08, 0, 0.075, 2.16, 0.075, f, { grain: 'y' }); }
        else { for (const x of [0.035, 0.965]) b.box(x, 1.08, 0, 0.08, 2.16, 0.09, f, { grain: 'y' }); }
        b.box(0.5, 2.13, 0, 1, 0.09, 0.09, f); b.box(0.5, 2.36, 0, 1.0, 0.42, 0.12, paint(shade(a.paper, 0.75)), { bevel: 0.002 });
      });
      continue;
    }
    const wall = (x0: number, x1: number, y0: number, y1: number): void => {
      face(() => {
        b.box((x0 + x1) / 2, (y0 + y1) / 2, 0, x1 - x0, y1 - y0, 0.09, paint(shade(a.paper, 0.6)), { bevel: 0.001 });
        b.at(0, 0, 0.055, () => dressing(b, a, x0, x1, y0, y1, true));
        b.at(1, 0, -0.055, () => dressing(b, z, 1 - x1, 1 - x0, y0, y1, true), 180);
      });
    };
    if (!e.door) { wall(0, 1, 0, STOREY); continue; }
    const g = (1 - DOOR_W) / 2 - 0.02;
    wall(0, g, 0, STOREY); wall(1 - g, 1, 0, STOREY); wall(g, 1 - g, DOOR_H + 0.02, STOREY);
    face(() => { doorFrame(b, 0, 0, a.trim, { thick: 0.1 }); b.box(0.5, 0.01, 0, DOOR_W, 0.02, 0.2, wood(shade(a.trim, 0.6)), { bevel: 0.006 }); });
  }
  // the storey above, seen from below: open where its floor is, over the stairs
  const above = level === 0 && bd.storeys === 2 ? map.floors[1] : null, y = STOREY - 0.05, boards = surf(0x9a7352, TEX.wood, { spec: 0.08 });
  const { x: rx, y: ry, w, h } = bd.rect, covered = (x: number, q: number): boolean => !above || (above[q * map.width + x] ?? 0) !== 0;
  for (let q = ry; q < ry + h; q++) for (let x = rx, from = -1; x <= rx + w; x++) {
    const on = x < rx + w && covered(x, q);
    if (on && from < 0) from = x;
    if (!on && from >= 0) { for (let i = 0; i < 3; i++) b.box((from + x) / 2, y, q + (i + 0.5) / 3, x - from, 0.04, 0.327, { ...boards, c: shade(0x9a7352, 0.9 + (((q * 3 + i) * 37) % 11) / 50) }, { bevel: 0.004 }); if (q % 2 === ry % 2) b.box((from + x) / 2, y - 0.09, q + 0.5, x - from, 0.15, 0.13, wood(0x6f4f3a, 0.06), { grain: 'x', bevel: 0.012 }); from = -1; }
  }
  return b.build();
}
/** Both states of every inner door of a storey, already in place. */
export function buildInnerDoors(p: BuildingPlan, level: Level, c: number): { door: NonNullable<BuildingPlan['inner'][number]['door']>; closed: THREE.InstancedBufferGeometry; open: THREE.InstancedBufferGeometry }[] {
  return p.inner.flatMap((e) => {
    const { door } = e;
    if (e.level !== level || !door) return [];
    const make = (open: boolean): THREE.InstancedBufferGeometry => {
      const b = new Builder(false, 9);
      b.at(e.x, 0, e.y, () => onEdge(b, e.side, () => doorLeaves(b, 0, 0, door.style, c, open)));
      return b.build();
    };
    return [{ door, closed: make(false), open: make(true) }];
  });
}
