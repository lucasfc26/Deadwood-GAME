import { STOREY, type Building } from '@deadwood/shared';
import type { Geometry } from './sight-field';

/** Footprint on the ground, in tiles. A lamp is one of no size. */
export interface Footprint {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Parapet or false front above the last ceiling. */
const CREST = 0.75;
/** How far a point moves along both tile axes when it slides behind something one unit taller. */
const TILES_PER_Z = ((128 / Math.SQRT2) * Math.cos(Math.PI / 6)) / 64;

export const footprint = (b: Building): Footprint => ({ x0: b.rect.x, y0: b.rect.y, x1: b.rect.x + b.rect.w, y1: b.rect.y + b.rect.h });
export const crest = (b: Building): number => b.storeys * STOREY + CREST;

/** 1: a is painted after b. -1: before. 0: they never overlap on screen or it does not matter. */
export function compare(a: Footprint, b: Footprint): -1 | 0 | 1 {
  const front = a.x0 >= b.x1 || a.y0 >= b.y1;
  const back = a.x1 <= b.x0 || a.y1 <= b.y0;
  return front === back ? 0 : front ? 1 : -1;
}

/** Back-to-front painting order of things standing on the ground (depth-first topological sort). */
export function paintOrder(items: readonly Footprint[]): number[] {
  const state = new Uint8Array(items.length);
  const out: number[] = [];
  const visit = (i: number): void => {
    if (state[i] !== 0) return;
    state[i] = 1;
    for (let j = 0; j < items.length; j++) if (j !== i && compare(items[i]!, items[j]!) === 1) visit(j);
    out.push(i);
  };
  // Starting from the back keeps the result close to depth order even where nothing overlaps.
  const by = items.map((f, i) => [f.x0 + f.y0 + f.x1 + f.y1, i] as const).sort((a, b) => a[0] - b[0]);
  for (const [, i] of by) visit(i);
  return out;
}

/** Does the building stand between the camera and a point at height z? */
export function hides(b: Building, x: number, y: number, z: number): boolean {
  const near = Math.max(b.rect.x - x, b.rect.y - y, 0);
  const far = Math.min(b.rect.x + b.rect.w - x, b.rect.y + b.rect.h - y, (crest(b) - z) * TILES_PER_Z);
  return far > 0.05 && near < far;
}

/** Silhouette of the building on screen: ground corners at the front, roof corners at the back. */
export function silhouette(b: Building, out: Geometry): void {
  const { x0, y0, x1, y1 } = footprint(b);
  const h = crest(b);
  const ring = [[x0, y1, 0], [x1, y1, 0], [x1, y0, 0], [x1, y0, h], [x0, y0, h], [x0, y1, h]] as const;
  for (let i = 1; i < ring.length - 1; i++) {
    for (const [x, y, z] of [ring[0], ring[i]!, ring[i + 1]!]) out.vertex(x, y, z, x, y, z);
  }
}
