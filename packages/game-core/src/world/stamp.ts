/** Turns a Blueprint (facade towards +y) into world geometry: optional mirror, then facade to the south or the east. */
import type { Edge, Rect, TownMap, Vec2 } from '@deadwood/shared';
import type { Blueprint, Rot } from './blueprint.js';

export interface Placement {
  /** North-west corner of the footprint in town. */
  x: number;
  y: number;
  front: 'S' | 'E';
  mirror: boolean;
}

/** Turning the facade from +y to +x is a transposition (x <-> y), so front S and front E are both "seen" fronts. */
export const transposeRot = (r: number): Rot => (3 - r) as Rot;
const mirrorRot = (r: number): Rot => ((4 - r) % 4) as Rot;

export function footprint(bp: Blueprint, at: Placement): Rect {
  return at.front === 'S' ? { x: at.x, y: at.y, w: bp.w, h: bp.d } : { x: at.x, y: at.y, w: bp.d, h: bp.w };
}

export function transform(bp: Blueprint, at: Placement) {
  const point = (p: Vec2): Vec2 => {
    const x = at.mirror ? bp.w - p.x : p.x;
    return at.front === 'S' ? { x: at.x + x, y: at.y + p.y } : { x: at.x + p.y, y: at.y + x };
  };
  const rect = (r: Rect): Rect => {
    const a = point({ x: r.x, y: r.y });
    const b = point({ x: r.x + r.w, y: r.y + r.h });
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  };
  const edge = (e: Edge): Edge => {
    const r = rect({ x: e.x, y: e.y, w: e.side === 'N' ? 1 : 0, h: e.side === 'N' ? 0 : 1 });
    return { x: r.x, y: r.y, level: e.level, side: r.w === 1 ? 'N' : 'W' };
  };
  const rot = (r: Rot): Rot => {
    const m = at.mirror ? mirrorRot(r) : r;
    return at.front === 'S' ? m : transposeRot(m);
  };
  return { point, rect, edge, rot };
}

const transposeEdge = <T extends Edge>(e: T): T => ({ ...e, x: e.y, y: e.x, side: e.side === 'N' ? 'W' : 'N' });
const swap = <T extends Vec2>(p: T): T => ({ ...p, x: p.y, y: p.x });
const swapRect = <T extends Rect>(r: T): T => ({ ...r, x: r.y, y: r.x, w: r.h, h: r.w });

/**
 * Reflects a whole town along the screen's vertical axis. South and east facades trade places, so everything the
 * camera could see before is still visible: a free doubling of the possible street plans.
 */
export function transposeTown(map: TownMap): TownMap {
  const { width: w, height: h } = map;
  const grid = (g: Uint8Array): Uint8Array => {
    const out = new Uint8Array(g.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + y] = g[y * w + x] as number;
    return out;
  };
  const FRONT = { S: 'E', E: 'S', N: 'W', W: 'N' } as const;
  return {
    ...map,
    width: h,
    height: w,
    terrain: grid(map.terrain),
    floors: [grid(map.floors[0]), grid(map.floors[1])],
    buildings: map.buildings.map((b) => ({ ...b, rect: swapRect(b.rect), front: FRONT[b.front], rooms: b.rooms.map(swapRect) })),
    walls: map.walls.map(transposeEdge),
    doors: map.doors.map(transposeEdge),
    windows: map.windows.map(transposeEdge),
    props: map.props.map((p) => ({ ...swap(p), rot: transposeRot(p.rot), solid: p.solid ? { hx: p.solid.hy, hy: p.solid.hx } : null })),
    interactables: map.interactables.map(swap),
    lights: map.lights.map(swap),
    stairs: map.stairs.map((s) => ({ ...s, bottom: swap(s.bottom), top: swap(s.top) })),
    areas: map.areas.map(swapRect),
    spawns: map.spawns.map(swap),
    trial: { center: swap(map.trial.center), seats: map.trial.seats.map(swap), stand: swap(map.trial.stand) },
  };
}
