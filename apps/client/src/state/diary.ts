import type { TownMap } from '@deadwood/shared';

/** Somebody seen somewhere, as a careful person would jot it down: from when to when, by the town clock. */
export interface Sighting {
  playerId: string;
  /** null = out in the streets. */
  place: string | null;
  round: number;
  from: string;
  to: string;
}
const MOST = 400;

/** Adds what is seen right now. Whoever is still where they were only gets their last line extended. */
export function jot(list: readonly Sighting[], seen: readonly { playerId: string; place: string | null }[], round: number, clock: string): readonly Sighting[] {
  let out: Sighting[] | null = null;
  for (const s of seen) {
    const from = out ?? list;
    const at = from.findLastIndex((x) => x.playerId === s.playerId);
    const last = from[at];
    const same = last !== undefined && last.place === s.place && last.round === round;
    if (same && last.to === clock) continue;
    out ??= [...list];
    if (same) out[at] = { ...last, to: clock };
    else out.push({ playerId: s.playerId, place: s.place, round, from: clock, to: clock });
  }
  if (!out) return list;
  return out.length > MOST ? out.slice(-MOST) : out;
}

const holds = (r: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
export function placeNameOf(map: Pick<TownMap, 'buildings' | 'areas'>, x: number, y: number): string | null {
  return map.buildings.find((b) => holds(b.rect, x, y))?.name ?? map.areas.find((a) => a.buildingId === null && holds(a, x, y))?.name ?? null;
}
