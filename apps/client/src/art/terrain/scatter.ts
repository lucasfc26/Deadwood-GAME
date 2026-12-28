import { type TownMap } from '@deadwood/shared';
import type * as THREE from 'three';
import { Builder, Rand, surf } from '../geometry/builder';
import { TEX } from '../materials/layers';
import { mix, shade } from '../materials/palette';
import { boulder, iron, tuft, wood } from '../props/kit';
import { TERRAIN_ID as ID } from './paint';

export interface RailLine { axis: 'x' | 'y'; at: number }
/** The town has one straight railway; it goes on beyond the map. */
export function railOf(map: TownMap): RailLine | null {
  const { width: W, height: H, terrain } = map;
  for (let x = 0; x < W; x++) if (terrain[x + W * 2] === ID.rail && terrain[x + W * (H - 3)] === ID.rail) return { axis: 'y', at: x + 0.5 };
  for (let y = 0; y < H; y++) if (terrain[y * W + 2] === ID.rail && terrain[y * W + W - 3] === ID.rail) return { axis: 'x', at: y + 0.5 };
  return null;
}
const hash = (x: number, y: number, k: number): number => { let h = Math.imul(x * 374761393 + y * 668265263 + k * 1274126177, 1103515245); h ^= h >>> 13; h = Math.imul(h, 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Small solid things that belong to the ground picture of one region: stones, tufts, boardwalks, track. */
export function buildScatter(map: TownMap, rail: RailLine | null, X0: number, Y0: number, X1: number, Y1: number, keep: (x: number, y: number) => boolean): THREE.InstancedBufferGeometry | null {
  const b = new Builder(false, 1234), { width: W, height: H, terrain } = map;
  const id = (x: number, y: number): number => (x >= 0 && y >= 0 && x < W && y < H ? (terrain[y * W + x] as number) : -1);
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && map.floors[0][y * W + x] !== 0;
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
    if (!keep(x + 0.5, y + 0.5)) continue;
    // beyond the map the pattern must repeat every 8 tiles, like the desert under it
    const t = id(x, y), hx = t < 0 ? ((x % 8) + 8) % 8 : x, hy = t < 0 ? ((y % 8) + 8) % 8 : y;
    if (inside(x, y)) continue;
    b.rnd = new Rand(hx * 7349 + hy * 911 + (t < 0 ? 5 : 1));
    const at = (): [number, number] => [x + b.rnd.next(), y + b.rnd.next()];
    const onRail = rail !== null && Math.abs((rail.axis === 'y' ? x : y) + 0.5 - rail.at) < 1.6;
    if (t === ID.boardwalk) {
      // boards run across the walking direction
      const lx = id(x - 1, y) === t || id(x + 1, y) === t, ly = id(x, y - 1) === t || id(x, y + 1) === t, wide = lx && ly;
      const along = wide ? Math.max(run(id, t, x, y, 1, 0), 0) >= run(id, t, x, y, 0, 1) : lx;
      for (let i = 0; i < 4; i++) {
        const c = shade(mix(0xa87b55, 0x9a8a78, hash(x * 4 + i, y, 3) * 0.6), 0.88 + hash(x * 4 + i, y, 7) * 0.22), j = (hash(x * 4 + i, y, 9) - 0.5) * 0.05;
        if (along) b.box(x + (i + 0.5) / 4, 0.02, y + 0.5, 0.232, 0.06, 1.0 + (id(x, y + 1) !== t ? j : 0.004), wood(c, 0.06), { grain: 'z', bevel: 0.014 }); else b.box(x + 0.5, 0.02, y + (i + 0.5) / 4, 1.0 + (id(x + 1, y) !== t ? j : 0.004), 0.06, 0.232, wood(c, 0.06), { grain: 'x', bevel: 0.014 });
        const nail = iron(0x5a4a40); if (along) for (const q of [0.16, 0.84]) b.box(x + (i + 0.5) / 4, 0.051, y + q, 0.025, 0.004, 0.025, nail, { bevel: 0.001 }); else for (const q of [0.16, 0.84]) b.box(x + q, 0.051, y + (i + 0.5) / 4, 0.025, 0.004, 0.025, nail, { bevel: 0.001 });
      }
      if (id(x, y + 1) !== t && !inside(x, y + 1)) b.box(x + 0.5, -0.03, y + 0.97, 1.0, 0.1, 0.07, wood(0x6f5440, 0.05), { grain: 'x' }); if (id(x + 1, y) !== t && !inside(x + 1, y)) b.box(x + 0.97, -0.03, y + 0.5, 0.07, 0.1, 1.0, wood(0x6f5440, 0.05), { grain: 'z' });
      continue;
    }
    if (onRail) { if (b.rnd.chance(0.5)) { const [px, py] = at(); boulder(b, px, 0.02, py, 0.06, 0.05, 0.05, 0x9a8c7c, b.rnd, 7); } continue; }
    const pebble = (n: number, c: number, big: number): void => { for (let i = 0; i < n; i++) { const [px, py] = at(), r = b.rnd.range(0.025, big); boulder(b, px, r * 0.25, py, r * b.rnd.range(0.9, 1.4), r * 0.7, r, shade(c, b.rnd.range(0.85, 1.1)), b.rnd, r > 0.07 ? 9 : 6); } };
    if (t === ID.grass) { for (let i = 0; i < 3; i++) if (b.rnd.chance(0.62)) { const [px, py] = at(); tuft(b, px, 0, py, b.rnd.range(0.13, 0.26), mix(0x8a8a44, 0xb0a052, b.rnd.next()), 5); } if (b.rnd.chance(0.2)) pebble(1, 0xb09a80, 0.07); }
    else if (t === ID.rock) { pebble(b.rnd.int(1, 3), 0xb39272, 0.15); if (b.rnd.chance(0.16)) { const [px, py] = at(); tuft(b, px, 0, py, 0.18, 0xa89a50, 5); } }
    else if (t === ID.gravel || t === ID.rail) pebble(b.rnd.int(1, 3), 0xa3968a, 0.07);
    else if (t === ID.sand || t === ID.dirt || t < 0) { if (b.rnd.chance(t < 0 ? 0.5 : 0.34)) pebble(b.rnd.int(1, 3), 0xb99a7c, 0.085); if (b.rnd.chance(t < 0 ? 0.13 : 0.07)) { const [px, py] = at(); tuft(b, px, 0, py, b.rnd.range(0.12, 0.2), 0xb5a55a, 5); } }
    else if (t === ID.road && b.rnd.chance(0.14)) pebble(1, 0xb09272, 0.045);
  }
  if (rail) {
    const y = rail.axis === 'y', a0 = y ? Y0 : X0, a1 = y ? Y1 : X1, lo = y ? X0 : Y0, hi = y ? X1 : Y1;
    if (rail.at > lo - 1 && rail.at < hi + 1) {
      const steel = surf(0x8d8078, TEX.metal, { spec: 0.7, gloss: 0.6, metal: 0.4 });
      for (let i = a0 * 2; i < a1 * 2; i++) { const s = (i + 0.5) / 2, h = ((i % 16) + 16) % 16; if (!keep(y ? rail.at : s, y ? s : rail.at)) continue; const c = shade(mix(0x7a5a44, 0x8d7a68, hash(h, 1, 2)), 0.85 + hash(h, 2, 2) * 0.25), tilt = (hash(h, 3, 1) - 0.5) * 5; b.at(y ? rail.at : s, 0.005, y ? s : rail.at, () => b.box(0, 0, 0, 1.62 + hash(h, 4, 4) * 0.12, 0.07, 0.22, wood(c, 0.05), { bevel: 0.02 }), (y ? 0 : 90) + tilt); }
      for (const g of [-0.55, 0.55]) for (let s = a0; s < a1; s++) { if (!keep(y ? rail.at : s + 0.5, y ? s + 0.5 : rail.at)) continue; b.box(y ? rail.at + g : s + 0.5, 0.055, y ? s + 0.5 : rail.at + g, y ? 0.055 : 1.002, 0.07, y ? 1.002 : 0.055, steel, { bevel: 0.012, grain: y ? 'z' : 'x' }); for (const q of [0.25, 0.75]) for (const e of [-0.055, 0.055]) b.box(y ? rail.at + g + e : s + q, 0.045, y ? s + q : rail.at + g + e, 0.05, 0.02, 0.05, iron(0x6a5a50), { bevel: 0.004 }); }
    }
  }
  return b.nv > 0 ? b.build() : null;
}
function run(id: (x: number, y: number) => number, t: number, x: number, y: number, dx: number, dy: number): number {
  let n = 0; for (let i = 1; i < 14 && id(x + dx * i, y + dy * i) === t; i++) n++; for (let i = 1; i < 14 && id(x - dx * i, y - dy * i) === t; i++) n++; return n;
}
