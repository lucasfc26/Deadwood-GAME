/**
 * The trial is held in the sheriff's hall, in front of the cells: the seats of the public, the spot of the accused and
 * the places where the condemned are locked up. Computed on the finished map, so it is right whichever way it was turned.
 */
import type { TownMap, Vec2 } from '@deadwood/shared';
import type { CompiledWorld } from './create-world.js';

export const SEATS = 12;
/** Fewer than this would crowd the cells in a long match. */
export const MIN_CELL_SPOTS = 6;
/** The outer row of tiles belongs to the furniture. */
const FURNITURE = 1;
const ELBOW_ROOM = 0.35;
/** The opening of the ring looks away from the camera, so the accused is seen from the front. */
const AWAY = Math.PI * 1.25;

const round = (v: number): number => Math.round(v * 1000) / 1000;

export function buildCourt(map: TownMap, world: CompiledWorld): TownMap['trial'] {
  const office = map.buildings.find((b) => b.kind === 'sheriff_office');
  const hall = office?.rooms.find((r) => r.kind === 'sheriff_room');
  if (!office || !hall) throw new Error('no hall for the trial');
  const center = { x: hall.x + hall.w / 2, y: hall.y + hall.h / 2 };
  const rx = hall.w / 2 - FURNITURE - ELBOW_ROOM;
  const ry = hall.h / 2 - FURNITURE - ELBOW_ROOM;
  const on = (angle: number): Vec2 => ({ x: round(center.x + Math.cos(angle) * rx), y: round(center.y + Math.sin(angle) * ry) });
  return {
    center, seats: evenly(on, AWAY + Math.PI * 0.2, AWAY + Math.PI * 1.8, SEATS),
    stand: { x: round(center.x + Math.cos(AWAY) * 1.1), y: round(center.y + Math.sin(AWAY) * 1.1) },
    cells: cellSpots(office.rooms.filter((r) => r.kind === 'cells').sort((a, b) => away(a, center) - away(b, center)), world),
  };
}

/** Nearest cell first: the first prisoners should be in the picture. */
const away = (r: { x: number; y: number; w: number; h: number }, p: Vec2): number => Math.hypot(r.x + r.w / 2 - p.x, r.y + r.h / 2 - p.y);

/** Points at equal walking distance along a curve: equal angles would crowd the ends of an oval. */
function evenly(on: (t: number) => Vec2, from: number, to: number, count: number): Vec2[] {
  const STEPS = 720;
  const points = Array.from({ length: STEPS + 1 }, (_, i) => on(from + ((to - from) * i) / STEPS));
  const at = [0];
  for (let i = 1; i <= STEPS; i++) at.push(at[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y));
  return Array.from({ length: count }, (_, k) => points[at.findIndex((d) => d >= (at[STEPS]! * k) / (count - 1) - 1e-9)]!);
}

/** Free floor of every cell, spread out, taking the cells in turns so that the first prisoners do not share one. */
function cellSpots(rooms: readonly { x: number; y: number; w: number; h: number }[], world: CompiledWorld): Vec2[] {
  const perRoom = rooms.map((r) => {
    const free: Vec2[] = [];
    for (let y = r.y + 0.5; y <= r.y + r.h - 0.5; y += 0.25) for (let x = r.x + 0.5; x <= r.x + r.w - 0.5; x += 0.25) if (world.isFree({ x, y, level: 0 }, () => false)) free.push({ x, y });
    const chosen: Vec2[] = [];
    const middle = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const gap = (p: Vec2) => (chosen.length === 0 ? 2 - Math.hypot(p.x - middle.x, p.y - middle.y) : Math.min(...chosen.map((c) => Math.hypot(c.x - p.x, c.y - p.y))));
    for (;;) {
      const next = free.reduce<Vec2 | null>((best, p) => (best && gap(best) >= gap(p) ? best : p), null);
      if (!next || gap(next) < 0.6) return chosen;
      chosen.push(next);
    }
  });
  const longest = Math.max(0, ...perRoom.map((s) => s.length));
  return Array.from({ length: longest }, (_, i) => perRoom.flatMap((s) => s[i] ?? [])).flat();
}
