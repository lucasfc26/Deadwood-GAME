import { STOREY, type Building, type Door, type Level, type Room, type TownMap, type WindowDef } from '@deadwood/shared';
import type { Builder } from '../geometry/builder';

export type Side = 'S' | 'E' | 'N' | 'W';
/** Something that interrupts a wall, in the local frame of its face: `u` is the left edge of its one-tile slot. */
export interface Opening { u: number; level: Level; type: 'door' | 'window'; door?: Door; window?: WindowDef }

export interface BuildingPlan {
  building: Building;
  x0: number; y0: number; x1: number; y1: number;
  /** Openings of the four outer walls, sorted by level and u. */
  faces: Record<Side, Opening[]>;
  /** Interior partitions: tile edges without the outer ring. */
  inner: { x: number; y: number; side: 'N' | 'W'; level: Level; door?: Door }[];
}

export const DOOR_W = 0.86, DOOR_H = 2.0, WIN_W = 0.7, WIN_Y0 = 0.86, WIN_Y1 = 2.02;
export const WALL = 0.16;

export function planBuildings(map: TownMap): BuildingPlan[] {
  const plans = map.buildings.map((building): BuildingPlan => {
    const { x, y, w, h } = building.rect;
    return { building, x0: x, y0: y, x1: x + w, y1: y + h, faces: { S: [], E: [], N: [], W: [] }, inner: [] };
  });
  const byId = new Map(plans.map((p) => [p.building.id, p]));
  const add = (id: string, e: { x: number; y: number; side: 'N' | 'W'; level: Level }, o: Pick<Opening, 'type' | 'door' | 'window'> | null): void => {
    const p = byId.get(id);
    if (!p) return;
    const face: Side | null = e.side === 'N' ? (e.y === p.y0 ? 'N' : e.y === p.y1 ? 'S' : null) : e.x === p.x0 ? 'W' : e.x === p.x1 ? 'E' : null;
    if (!face) { p.inner.push({ x: e.x, y: e.y, side: e.side, level: e.level, ...(o?.door ? { door: o.door } : {}) }); return; }
    if (!o) return;
    const u = face === 'S' ? e.x - p.x0 : face === 'E' ? p.y1 - e.y - 1 : face === 'N' ? p.x1 - e.x - 1 : e.y - p.y0;
    p.faces[face].push({ u, level: e.level, ...o });
  };
  for (const w of map.walls) add(w.buildingId, w, null);
  for (const d of map.doors) add(d.buildingId, d, { type: 'door', door: d });
  for (const w of map.windows) add(w.buildingId, w, { type: 'window', window: w });
  for (const p of plans) for (const s of ['S', 'E', 'N', 'W'] as const) p.faces[s].sort((a, b) => a.level - b.level || a.u - b.u);
  return plans;
}

export const faceWidth = (p: BuildingPlan, s: Side): number => (s === 'S' || s === 'N' ? p.x1 - p.x0 : p.y1 - p.y0);

/** Runs `fn` in the frame of an outer face seen from outside: origin bottom left, x to the right, y up, z outwards. */
export function onFace(b: Builder, p: BuildingPlan, s: Side, fn: () => void, y = 0): void {
  if (s === 'S') b.at(p.x0, y, p.y1, fn);
  else if (s === 'E') b.at(p.x1, y, p.y1, fn, 90);
  else if (s === 'N') b.at(p.x1, y, p.y0, fn, 180);
  else b.at(p.x0, y, p.y0, fn, -90);
}
/** World position of a point of a face. */
export function facePoint(p: BuildingPlan, s: Side, u: number, out = 0): { x: number; y: number } {
  if (s === 'S') return { x: p.x0 + u, y: p.y1 + out };
  if (s === 'E') return { x: p.x1 + out, y: p.y1 - u };
  if (s === 'N') return { x: p.x1 - u, y: p.y0 - out };
  return { x: p.x0 - out, y: p.y0 + u };
}
export function roomAt(b: Building, level: Level, x: number, y: number): Room | null {
  return b.rooms.find((r) => r.level === level && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) ?? null;
}
export const topOf = (b: Building): number => b.storeys * STOREY;
