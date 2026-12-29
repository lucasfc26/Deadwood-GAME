/**
 * Macro layout. The town is four rows of lots separated by streets running west-east, cut by an avenue north-south that
 * jogs at the main street, so nobody can watch the whole town from one corner:
 *
 *   row 0  ........  Station Street      Two rail variants: tracks along the north (the station sits in row 0) or along
 *   row 1  ........  MAIN STREET         the west (the station closes the main street like a stage set). transposeTown()
 *   row 2  ........  Second Street       doubles both.
 *   row 3  ........  South lane
 *
 * Lots face the street south of them, or the avenue / the plaza to their east: the two directions the camera sees.
 * Buildings are packed into the eight half-rows by random search, so blocks, alleys and neighbours differ every time.
 */
import type { Rect, Rng, TownSize } from '@deadwood/shared';
import type { BuildingKind } from './interiors.js';

export interface LotRequest {
  kind: BuildingKind;
  /** Facade width and depth of the already designed building. */
  w: number;
  d: number;
}
export interface Lot {
  /** Index into the requests, or null for open lots. */
  building: number | null;
  kind: BuildingKind | 'plaza' | 'cemetery';
  rect: Rect;
  front: 'S' | 'E';
}
export interface Street extends Rect {
  role: 'main' | 'street' | 'avenue' | 'station' | 'lane';
}
export interface Plan {
  width: number;
  height: number;
  /** Tiles players can use; the natural barrier grows outwards from its border. */
  inner: Rect;
  rail: 'N' | 'W';
  /** Three tiles wide strip of ballast with the track in the middle, spanning the map. */
  track: Rect;
  platform: Rect;
  lots: Lot[];
  streets: Street[];
  /** Gaps between neighbours: the back passages. */
  alleys: Rect[];
  /** Ground between a building's back wall and the street behind it. */
  backyards: { rect: Rect; lot: number }[];
  /** Leftover ground at the ends of the rows. */
  yards: Rect[];
}

/** First playable tile: leaves room for the barrier and some scenery beyond it. */
const MARGIN = 5;
const FRINGE = 2;
/** Fewest and most homes. */
export const HOMES = { small: [2, 2], medium: [3, 5], large: [8, 9] } as const;
const SHAPES = {
  small: { streets: [4, 6, 4, 3], plaza: [12, 13], plazaDepth: 11, width: 0 },
  medium: { streets: [5, 7, 6, 4], plaza: [15, 17], plazaDepth: 12, width: 72 },
  large: { streets: [6, 8, 7, 5], plaza: [18, 20], plazaDepth: 14, width: 100 },
} as const;
type Shape = (typeof SHAPES)[TownSize];

interface Item {
  building: number | null;
  kind: Lot['kind'];
  w: number;
  d: number;
  front: 'S' | 'E';
}
const width = (i: Item) => (i.front === 'S' ? i.w : i.d);
const depth = (i: Item) => (i.front === 'S' ? i.d : i.w);

/** How unhappy a kind is in each row: public life belongs on the main street, trades and homes on the edges. */
const ROW_COST: Record<BuildingKind, readonly [number, number, number, number]> = {
  saloon: [12, 0, 3, 10], hotel: [10, 0, 3, 7], bank: [12, 0, 2, 8], sheriff_office: [12, 0, 2, 7], clinic: [8, 2, 1, 4],
  church: [8, 6, 1, 0], warehouse: [0, 8, 6, 1], blacksmith: [1, 5, 4, 0], station: [0, 99, 99, 99], residence: [1, 6, 3, 0],
};

export function planTown(rng: Rng, requests: readonly LotRequest[], size: TownSize = 'medium'): Plan {
  const shape = SHAPES[size];
  // Tracks along the west need a freight yard, which a small town has no room for.
  const rail: Plan['rail'] = rng.chance(0.5) || size === 'small' ? 'N' : 'W';
  // Rows 0-1 and rows 2-3 are packed separately: each pair has its own avenue position within a shared total width.
  let best: { cells: Item[][]; needs: Pair[]; total: number; score: number } | null = null;
  for (let attempt = 0; attempt < (size === 'small' ? 600 : 160); attempt++) {
    const cells = assign(rng, requests, rail, shape);
    const widths = cells.map(need);
    const needs: Pair[] = [0, 1].map((p) => [Math.max(widths[p * 4]!, widths[p * 4 + 2]!), Math.max(widths[p * 4 + 1]!, widths[p * 4 + 3]!)]);
    const total = Math.max(...needs.map(([l, r]) => l + r));
    // Squared, so that one deserted half-row costs more than several slightly loose ones.
    const uneven = widths.reduce((sum, n) => sum + (n < total / 2 ? (total / 2 - n) ** 2 : 0), 0);
    // A compact town also saves on depth: deep buildings share a row.
    const deep = size === 'small' ? [0, 2, 4, 6].reduce((sum, c) => sum + Math.max(...[...cells[c]!, ...cells[c + 1]!].map(depth)), 0) : 0;
    const score = (total + deep) * 4 + uneven * (size === 'small' ? 0 : 0.08);
    if (!best || score < best.score) best = { cells, needs, total, score };
  }
  if (!best) throw new Error('unreachable');
  const { cells, needs } = best;
  const avenueW = rng.int(4, 5);
  const left = rail === 'W' ? MARGIN + 18 : MARGIN + FRINGE;
  // Never smaller than the promised town, even on a lucky packing.
  const total = Math.max(best.total, shape.width - left - avenueW - FRINGE - MARGIN);
  const avenues = needs.map(([l, r]) => left + rng.int(l, total - r));
  const right = left + total + avenueW;

  const plan: Plan = {
    width: right + FRINGE + MARGIN, height: 0, inner: { x: MARGIN, y: MARGIN, w: 0, h: 0 }, rail,
    track: { x: 0, y: 0, w: 0, h: 0 }, platform: { x: 0, y: 0, w: 0, h: 0 }, lots: [], streets: [], alleys: [], backyards: [], yards: [],
  };
  const streetX = rail === 'W' ? MARGIN + 13 : MARGIN;
  const streetW = right + FRINGE - streetX;
  let y = rail === 'N' ? MARGIN + 7 : MARGIN + FRINGE;
  const top = y;
  let crossing = y;
  for (let r = 0; r < 4; r++) {
    const row = [cells[r * 2]!, cells[r * 2 + 1]!];
    const rowDepth = Math.max(...row.flat().map(depth));
    const avenue = avenues[r >> 1]!;
    layCell(rng, plan, row[0]!, left, avenue - left, y, rowDepth, 0);
    layCell(rng, plan, row[1]!, avenue + avenueW, right - avenue - avenueW, y, rowDepth, 1);
    y += rowDepth;
    const h = shape.streets[r] as number;
    // Each half of the avenue spans two rows and meets the main street on its own side.
    if (r === 1) plan.streets.push({ x: avenue, y: top, w: avenueW, h: y - top, role: 'avenue' });
    if (r === 3) plan.streets.push({ x: avenue, y: crossing, w: avenueW, h: y + h - crossing, role: 'avenue' });
    plan.streets.push({ x: streetX, y, w: streetW, h, role: r === 1 ? 'main' : r === 3 ? 'lane' : 'street' });
    y += h;
    if (r === 1) crossing = y;
  }
  plan.height = y + 1 + MARGIN;
  plan.inner.w = plan.width - 2 * MARGIN;
  plan.inner.h = plan.height - 2 * MARGIN;

  if (rail === 'N') {
    plan.track = { x: 0, y: MARGIN + 1, w: plan.width, h: 3 };
    const s = plan.lots.find((l) => l.kind === 'station')!.rect;
    plan.platform = { x: s.x - 1, y: s.y - 3, w: s.w + 2, h: 3 };
  } else {
    layRailside(rng, plan, requests);
  }
  return plan;
}

type Pair = [left: number, right: number];
const need = (items: readonly Item[]): number => (items.length === 0 ? 0 : items.reduce((s, i) => s + width(i), 0) + 2 * (items.length - 1));

function assign(rng: Rng, requests: readonly LotRequest[], rail: Plan['rail'], shape: Shape): Item[][] {
  const cells: Item[][] = Array.from({ length: 8 }, () => []);
  const item = (i: number): Item => ({ building: i, kind: requests[i]!.kind, w: requests[i]!.w, d: requests[i]!.d, front: 'S' });
  const plazaCell = rng.pick([2, 3, 4, 5]);
  cells[plazaCell]!.push({ building: null, kind: 'plaza', w: rng.int(shape.plaza[0], shape.plaza[1]), d: shape.plazaDepth, front: 'S' });
  const rest: number[] = [];
  requests.forEach((q, i) => {
    if (q.kind === 'station') {
      if (rail === 'N') cells[rng.int(0, 1)]!.push(item(i));
    } else if (q.kind === 'church') {
      // The cemetery always lies beside the church, on either side.
      const at = rng.pick([rail === 'N' ? 6 : 0, rail === 'N' ? 7 : 1, 4, 5, 6, 7].filter((c) => c !== plazaCell));
      const grave: Item = { building: null, kind: 'cemetery', w: rng.int(9, 11), d: q.d, front: 'S' };
      cells[at]!.push(...(rng.chance(0.5) ? [item(i), grave] : [grave, item(i)]));
    } else if (!(rail === 'W' && q.kind === 'warehouse')) {
      rest.push(i);
    }
  });
  // Big buildings first, each to the cheapest half-row, with noise so that no two searches agree.
  rest.sort((a, b) => requests[b]!.w - requests[a]!.w || a - b);
  for (const i of rest) {
    const cost = (c: number) => need(cells[c]!) + ROW_COST[requests[i]!.kind][c >> 1]! + rng.range(0, 8);
    const target = cells.map((_, c) => ({ c, cost: cost(c) })).reduce((a, b) => (b.cost < a.cost ? b : a)).c;
    // Church and cemetery must stay together: newcomers join at either end.
    if (rng.chance(0.5)) cells[target]!.push(item(i));
    else cells[target]!.unshift(item(i));
  }
  for (const [c, items] of cells.entries()) {
    // The plaza opens onto the avenue, at the heart of the town.
    const p = items.findIndex((i) => i.kind === 'plaza');
    if (p < 0) continue;
    const [plaza] = items.splice(p, 1);
    if (c % 2 === 0) items.push(plaza!);
    else items.unshift(plaza!);
  }
  // Some corner buildings turn to look down the avenue or across the plaza.
  for (let c = 0; c < 8; c += 2) {
    const items = cells[c]!;
    const rowDepth = Math.max(0, ...[...items, ...cells[c + 1]!].map((i) => i.d));
    const last = items.at(-1)?.kind === 'plaza' ? items.length - 2 : items.length - 1;
    const corner = items[last];
    if (corner && corner.building !== null && corner.kind !== 'church' && corner.kind !== 'station' && corner.w <= rowDepth && rng.chance(0.65)) corner.front = 'E';
  }
  return cells;
}

/** Spreads the spare width of a half-row between its alleys and one yard at the outer end. */
function layCell(rng: Rng, plan: Plan, items: readonly Item[], x: number, w: number, y: number, rowDepth: number, side: 0 | 1): void {
  let slack = w - need(items);
  const gaps = items.map(() => 2);
  for (let i = 0; i < items.length - 1; i++) {
    const extra = Math.min(slack, rng.int(0, 2));
    gaps[i] = 2 + extra;
    slack -= extra;
  }
  let at = x;
  if (side === 0) {
    if (slack > 0) plan.yards.push({ x, y, w: slack, h: rowDepth });
    at += slack;
  }
  items.forEach((item, i) => {
    const iw = width(item);
    const h = item.building === null ? rowDepth : depth(item);
    // The station hugs its platform; homes sit back from the street now and then.
    const setback = item.kind === 'residence' && item.front === 'S' && h < rowDepth ? rng.int(0, 1) : 0;
    const ry = item.kind === 'station' ? y : y + rowDepth - h - setback;
    const lot = plan.lots.length;
    plan.lots.push({ building: item.building, kind: item.kind, front: item.front, rect: { x: at, y: ry, w: iw, h } });
    if (ry > y) plan.backyards.push({ lot, rect: { x: at, y, w: iw, h: ry - y } });
    at += iw;
    if (i < items.length - 1) {
      plan.alleys.push({ x: at, y, w: gaps[i]!, h: rowDepth });
      at += gaps[i]!;
    }
  });
  if (side === 1 && slack > 0) plan.yards.push({ x: at, y, w: slack, h: rowDepth });
}

/** West-side tracks: the station closes the main street and the warehouse has its own siding. */
function layRailside(rng: Rng, plan: Plan, requests: readonly LotRequest[]): void {
  const facade = MARGIN + 13;
  const main = plan.streets.find((s) => s.role === 'main')!;
  const bottom = plan.inner.y + plan.inner.h;
  plan.track = { x: MARGIN + 1, y: 0, w: 3, h: plan.height };
  const si = requests.findIndex((q) => q.kind === 'station');
  const wi = requests.findIndex((q) => q.kind === 'warehouse');
  const s = requests[si]!;
  const h = requests[wi]!;
  const sy = main.y + Math.floor((main.h - s.w) / 2) + rng.int(-1, 1);
  plan.lots.push({ building: si, kind: 'station', front: 'E', rect: { x: facade - s.d, y: sy, w: s.d, h: s.w } });
  plan.platform = { x: facade - s.d - 3, y: sy - 1, w: 3, h: s.w + 2 };
  const gap = rng.int(3, 5);
  const above = sy - gap - h.w >= plan.inner.y + 1;
  const below = sy + s.w + gap + h.w <= bottom - 1;
  const wy = above && (!below || rng.chance(0.5)) ? sy - gap - h.w : sy + s.w + gap;
  plan.lots.push({ building: wi, kind: 'warehouse', front: 'E', rect: { x: facade - h.d, y: wy, w: h.d, h: h.w } });
  plan.streets.unshift({ x: facade, y: plan.inner.y, w: 5, h: plan.inner.h, role: 'station' });
  // What remains beside the tracks is freight yard.
  const taken = [[sy - 1, sy + s.w + 1], [wy - 1, wy + h.w + 1]].sort((a, b) => a[0]! - b[0]!);
  let from = plan.inner.y + 1;
  for (const [a, b] of [...taken, [bottom - 1, bottom - 1]]) {
    if (a! - from >= 3) plan.yards.push({ x: MARGIN + 5, y: from, w: 8, h: a! - from });
    from = Math.max(from, b!);
  }
}
