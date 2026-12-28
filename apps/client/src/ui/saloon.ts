import type { TownMap } from '@deadwood/shared';

/** Tiles from the saloon walls at which its piano can no longer be heard. */
const EARSHOT = 11;

/** 1 inside the saloon, falling to 0 at the edge of earshot. In steps of 0.05, so that it rarely changes. */
export function saloonNearness(map: Pick<TownMap, 'buildings'> | null, you: { x: number; y: number }, placeKind: string | null): number {
  if (placeKind === 'saloon') return 1;
  let near = 0;
  for (const { kind, rect } of map?.buildings ?? []) {
    if (kind !== 'saloon') continue;
    const dx = Math.max(rect.x - you.x, 0, you.x - rect.x - rect.w);
    const dy = Math.max(rect.y - you.y, 0, you.y - rect.y - rect.h);
    near = Math.max(near, 0.75 * (1 - Math.hypot(dx, dy) / EARSHOT));
  }
  return Math.round(near * 20) / 20;
}
