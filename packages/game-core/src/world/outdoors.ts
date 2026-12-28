/** Everything outside the walls: ground, barrier, plaza, cemetery, railway, street furniture, clutter and nature. */
import type { Building, PropKind, Rect, Rng, Vec2 } from '@deadwood/shared';
import { range, WARM, type Rot } from './blueprint.js';
import { BLOCKED, FREE, KEEP, OUTSIDE, type Draft } from './draft.js';
import type { Lot, Plan, Street } from './plan.js';
import { PROP_SPECS } from './prop-specs.js';

const grow = (r: Rect, n: number): Rect => ({ x: r.x - n, y: r.y - n, w: r.w + 2 * n, h: r.h + 2 * n });
const horizontal = (s: Rect) => s.w >= s.h;

/** Smooth random field in [0, 1): irregular patches instead of salt and pepper. */
function noiseField(rng: Rng, cell: number): (x: number, y: number) => number {
  const memo = new Map<number, number>();
  const node = (i: number, j: number): number => {
    const key = j * 1000 + i;
    let v = memo.get(key);
    if (v === undefined) {
      v = rng.fork(`${i},${j}`).next();
      memo.set(key, v);
    }
    return v;
  };
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x / cell);
    const j = Math.floor(y / cell);
    const u = ease(x / cell - i);
    const v = ease(y / cell - j);
    return (node(i, j) * (1 - u) + node(i + 1, j) * u) * (1 - v) + (node(i, j + 1) * (1 - u) + node(i + 1, j + 1) * u) * v;
  };
}

export function paintGround(draft: Draft, plan: Plan, buildings: readonly { lot: Lot; building: Building }[]): void {
  const { map, rng } = draft;
  const dry = noiseField(rng.fork('dry'), 7);
  const green = noiseField(rng.fork('green'), 9);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = { x, y, w: 1, h: 1 };
      if (dry(x, y) > 0.62) draft.paint(tile, 'dirt');
      if (green(x, y) > 0.7) draft.paint(tile, 'grass');
    }
  }
  for (const yard of [...plan.alleys, ...plan.backyards.map((b) => b.rect)]) draft.paint(yard, 'dirt', 0.75);
  for (const s of plan.streets) draft.paint(s, s.role === 'lane' ? 'dirt' : 'road');
  // Wheels wear the middle of a road, not its edges.
  for (const s of plan.streets) {
    const flat = horizontal(s);
    draft.paint(flat ? { x: s.x, y: s.y + s.h - 1, w: s.w, h: 1 } : { x: s.x + s.w - 1, y: s.y, w: 1, h: s.h }, 'dirt', 0.4);
    draft.paint(flat ? { x: s.x, y: s.y, w: s.w, h: 1 } : { x: s.x, y: s.y, w: 1, h: s.h }, 'dirt', 0.4);
  }
  // The main street comes from somewhere and leads elsewhere: the road goes on past the barrier.
  const main = plan.streets.find((s) => s.role === 'main') as Street;
  draft.paint({ x: main.x + main.w, y: main.y, w: map.width, h: main.h }, 'road');
  if (plan.rail === 'N') draft.paint({ x: 0, y: main.y, w: main.x, h: main.h }, 'road');

  draft.paint(plan.track, 'gravel');
  const t = plan.track;
  draft.paint(horizontal(t) ? { x: t.x, y: t.y + 1, w: t.w, h: 1 } : { x: t.x + 1, y: t.y, w: 1, h: t.h }, 'rail');
  draft.paint(plan.platform, 'boardwalk');
  for (const lot of plan.lots) {
    if (lot.kind === 'plaza') draft.paint(lot.rect, rng.chance(0.5) ? 'gravel' : 'dirt');
    if (lot.kind === 'cemetery') draft.paint(lot.rect, 'grass', 0.8);
  }
  // Raised sidewalk along every facade.
  for (const { lot } of buildings) draft.paint(facadeStrip(lot, 0, 1), 'boardwalk');
}

/** Tiles in front of a facade, from `from` to `from + depth` tiles away. */
export function facadeStrip(lot: Lot, from: number, depth: number): Rect {
  const r = lot.rect;
  return lot.front === 'S' ? { x: r.x, y: r.y + r.h + from, w: r.w, h: depth } : { x: r.x + r.w + from, y: r.y, w: depth, h: r.h };
}

/** Reserves the lanes of every street, leaving its first tile (porches) and its far side for furniture. */
export function reserveStreets(draft: Draft, plan: Plan): void {
  for (const s of plan.streets) {
    const across = horizontal(s) ? s.h : s.w;
    const lanes = Math.min(across - 1, Math.max(3, across - 3));
    draft.mark(horizontal(s) ? { x: s.x, y: s.y + 1, w: s.w, h: lanes } : { x: s.x + 1, y: s.y, w: lanes, h: s.h }, KEEP, true);
  }
  for (const lot of plan.lots) if (lot.building !== null) draft.mark(facadeStrip(lot, 1, 3), KEEP, true);
}

/**
 * Natural fence: a closed chain of boulders, cacti, scrub and gates around the playable tiles. Gaps between two
 * neighbours are always narrower than a player, which is why the chain only changes depth between boulders.
 */
export function buildBarrier(draft: Draft, plan: Plan): void {
  const { rng } = draft;
  const { x: x0, y: y0, w, h } = plan.inner;
  const main = plan.streets.find((s) => s.role === 'main') as Street;
  const t = plan.track;
  const track: [number, number] = plan.rail === 'N' ? [t.y, t.y + 3] : [t.x, t.x + 3];
  const road: [number, number] = [main.y, main.y + main.h];
  const sides: { n: number; from: number; tile: (along: number, out: number) => Vec2; gates: [number, number][]; rot: Rot }[] = [
    { n: w, from: x0, tile: (a, o) => ({ x: a, y: y0 - 1 - o }), gates: plan.rail === 'W' ? [track] : [], rot: 0 },
    { n: w, from: x0, tile: (a, o) => ({ x: a, y: y0 + h + o }), gates: plan.rail === 'W' ? [track] : [], rot: 0 },
    { n: h, from: y0, tile: (a, o) => ({ x: x0 - 1 - o, y: a }), gates: plan.rail === 'N' ? [track, road] : [], rot: 1 },
    { n: h, from: y0, tile: (a, o) => ({ x: x0 + w + o, y: a }), gates: plan.rail === 'N' ? [track, road] : [road], rot: 1 },
  ];
  const boulder = (a: Vec2, b: Vec2) => draft.put('rock_big', Math.min(a.x, b.x), Math.min(a.y, b.y), rng.int(0, 3) as Rot, { force: true });
  for (const side of sides) {
    const end = side.from + side.n;
    const inGate = (a: number) => side.gates.some(([p, q]) => a >= p && a < q);
    let out = 0;
    let a = side.from;
    while (a < end) {
      const spot = side.tile(a, 0);
      if (inGate(a)) {
        draft.put('fence', spot.x, spot.y, side.rot, { force: true });
        a++;
        continue;
      }
      const roomForTwo = a + 1 < end && !inGate(a + 1);
      if (out === 0 && (!roomForTwo || rng.chance(0.5))) {
        // Low vegetation between boulders: the horizon stays visible.
        const kind = rng.pick(['rock', 'cactus', 'bush', 'rock', 'cactus', 'dead_tree', 'tree'] as const);
        draft.put(kind, spot.x, spot.y, rng.int(0, 3) as Rot, { force: true });
        a++;
        continue;
      }
      if (!roomForTwo) {
        // Last single tile while the chain is one step back: close both depths.
        for (const o of [0, 1]) draft.put('rock', side.tile(a, o).x, side.tile(a, o).y, 0, { force: true });
        a++;
        out = 0;
        continue;
      }
      boulder(side.tile(a, out), side.tile(a + 1, out + 1));
      a += 2;
      const nearGate = [0, 1, 2, 3].some((k) => inGate(a + k)) || a + 3 >= end;
      out = nearGate ? 0 : rng.int(0, 1);
    }
  }
  for (const [cx, cy] of [[x0 - 2, y0 - 2], [x0 + w, y0 - 2], [x0 - 2, y0 + h], [x0 + w, y0 + h]] as const) draft.put('rock_big', cx, cy, 0, { force: true });
}

/** Tiles that cannot be walked to from the plaza become scenery. */
export function markOutside(draft: Draft, start: Vec2): void {
  const { width: w, height: h } = draft.map;
  const seen = new Uint8Array(w * h);
  const stack = [Math.floor(start.y) * w + Math.floor(start.x)];
  seen[stack[0] as number] = 1;
  while (stack.length > 0) {
    const i = stack.pop() as number;
    const x = i % w;
    for (const [nx, ny] of [[x + 1, (i - x) / w], [x - 1, (i - x) / w], [x, (i - x) / w + 1], [x, (i - x) / w - 1]] as const) {
      const o = draft.at(nx, ny);
      const j = ny * w + nx;
      if ((o !== FREE && o !== KEEP) || seen[j] === 1) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  for (let i = 0; i < w * h; i++) if (seen[i] === 0 && (draft.occupancy[i] === FREE || draft.occupancy[i] === KEEP)) draft.occupancy[i] = OUTSIDE;
}

export function decorateOutside(draft: Draft, plan: Plan): void {
  const { map, rng } = draft;
  const rocky = noiseField(rng.fork('rocky'), 5);
  const onWay = (x: number, y: number) => ['road', 'rail', 'gravel'].includes(draft.terrainAt(x, y));
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const o = draft.at(x, y);
      const inner = plan.inner;
      const beyond = x < inner.x || y < inner.y || x >= inner.x + inner.w || y >= inner.y + inner.h;
      if (beyond && !onWay(x, y) && (rocky(x, y) > 0.45 || o === BLOCKED)) draft.paint({ x, y, w: 1, h: 1 }, 'rock');
      if (o !== OUTSIDE || onWay(x, y)) continue;
      const big = draft.at(x + 1, y) === OUTSIDE && draft.at(x, y + 1) === OUTSIDE && draft.at(x + 1, y + 1) === OUTSIDE;
      if (big && !onWay(x + 1, y) && !onWay(x, y + 1) && !onWay(x + 1, y + 1) && rng.chance(0.13)) draft.put('rock_big', x, y, rng.int(0, 3) as Rot, { force: true });
      else if (rng.chance(0.2)) draft.put(rng.pick(['cactus', 'rock', 'bush', 'cactus', 'dead_tree', 'cactus_small']), x, y, rng.int(0, 3) as Rot, { force: true, jitter: true });
    }
  }
}

export function buildPlaza(draft: Draft, plaza: Rect): { center: Vec2; seats: Vec2[]; stand: Vec2 } {
  const { rng } = draft;
  const ringLeft = rng.chance(0.5);
  const center = {
    x: ringLeft ? plaza.x + 5 : plaza.x + plaza.w - 5,
    y: plaza.y + Math.floor(plaza.h / 2) + 0.5,
  };
  // The opening of the ring looks away from the camera, so the accused is seen from the front, framed by the town.
  const away = Math.PI * 1.25;
  const seats = range(0, 11).map((i) => {
    const angle = away + Math.PI * 0.2 + (i / 11) * Math.PI * 1.6;
    return { x: center.x + Math.cos(angle) * 3.4, y: center.y + Math.sin(angle) * 3.4 };
  });
  const stand = { x: center.x + Math.cos(away) * 1.2, y: center.y + Math.sin(away) * 1.2 };
  for (let y = plaza.y; y < plaza.y + plaza.h; y++) {
    for (let x = plaza.x; x < plaza.x + plaza.w; x++) {
      if (Math.hypot(x + 0.5 - center.x, y + 0.5 - center.y) < 4.4) draft.mark({ x, y, w: 1, h: 1 }, KEEP, true);
    }
  }
  const civic: Rect = { x: ringLeft ? plaza.x + 10 : plaza.x, y: plaza.y, w: plaza.w - 10, h: plaza.h };
  const mid = { x: civic.x + civic.w / 2, y: civic.y + civic.h / 2 };
  const nearest = (p: Vec2) => (x: number, y: number) => -2 * Math.hypot(x - p.x, y - p.y);
  const set = (kind: PropKind, target: Vec2, rot: Rot, within: Rect = civic) => {
    const spec = PROP_SPECS[kind];
    const spot = draft.findSpot(rot % 2 ? spec.td : spec.tw, rot % 2 ? spec.tw : spec.td, within, nearest(target));
    return spot && draft.put(kind, spot.x, spot.y, rot);
  };
  const monument = rng.pick(['fountain', 'statue', 'well'] as const);
  set(monument, mid, 0);
  set('gallows', { x: mid.x, y: civic.y + (rng.chance(0.5) ? 1.5 : civic.h - 1.5) }, rng.chance(0.5) ? 0 : 3);
  set('notice_board', { x: center.x + (ringLeft ? 4 : -4), y: plaza.y + 1 }, 0, plaza);
  if (monument !== 'well' && rng.chance(0.5)) set('well', { x: mid.x, y: mid.y + 4 }, 0);
  if (rng.chance(0.7)) set('market_stall', { x: mid.x, y: civic.y + civic.h - 1 }, 0);
  // Lamps and benches in the corners, where the ring leaves room.
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const corner = { x: plaza.x + 0.5 + cx * (plaza.w - 1), y: plaza.y + 0.5 + cy * (plaza.h - 1) };
    const lamp = set('lamp_post', corner, 0, plaza);
    if (lamp) draft.light(lamp.x, lamp.y, 2.3, 6, WARM, 0.1, null);
    const rot: Rot = cy === 0 ? 0 : 2;
    set('bench', { x: corner.x + (cx ? -2 : 2), y: corner.y }, rot, plaza);
    if (rng.chance(0.7)) set(rng.pick(['bush', 'tree', 'bush']), { x: corner.x, y: corner.y + (cy ? -2 : 2) }, 0, plaza);
  }
  for (let i = 0; i < 5; i++) {
    const p = draft.findSpot(1, 1, plaza);
    if (p) draft.put('flowers', p.x, p.y, 0, { jitter: true });
  }
  return { center, seats, stand };
}

export function buildCemetery(draft: Draft, yard: Rect, church: Rect | null): void {
  const { rng } = draft;
  const { x, y, w, h } = yard;
  const churchWest = church !== null && church.x < x;
  // Two gates, on the street and towards the church: nobody should get cornered among the graves.
  const south = x + rng.int(3, w - 5);
  const side = y + rng.int(3, h - 5);
  const sideX = churchWest ? x : x + w - 1;
  const gate = (tx: number, ty: number) => (ty === y + h - 1 && (tx === south || tx === south + 1)) || (tx === sideX && (ty === side || ty === side + 1));
  for (let ty = y; ty < y + h; ty++) {
    for (let tx = x; tx < x + w; tx++) {
      const onX = tx === x || tx === x + w - 1;
      const onY = ty === y || ty === y + h - 1;
      if (!onX && !onY) continue;
      if (gate(tx, ty)) draft.mark({ x: tx, y: ty, w: 1, h: 1 }, KEEP);
      else if (onX && onY) draft.put('fence_post', tx, ty, 0, { force: true });
      else draft.put('fence', tx, ty, onX ? 1 : 0, { force: true });
    }
  }
  draft.mark({ x: south, y: y + h - 3, w: 2, h: 3 }, KEEP, true);
  draft.mark({ x: churchWest ? x : x + w - 3, y: side, w: 3, h: 2 }, KEEP, true);
  const dug = { x: x + rng.int(2, w - 4), y: y + 2 };
  draft.put('open_grave', dug.x, dug.y);
  draft.put('coffin', dug.x + 1, dug.y, 0, { verb: 'hide', ms: 1200 });
  draft.put(rng.pick(['dead_tree', 'tree']), rng.chance(0.5) ? x + 1 : x + w - 2, y + 1);
  for (let ty = y + 2; ty < y + h - 2; ty += 2) {
    for (let tx = x + 1; tx < x + w - 1; tx += rng.chance(0.8) ? 2 : 1) {
      if (rng.chance(0.86)) draft.put(rng.chance(0.45) ? 'tombstone_cross' : 'tombstone', tx, ty, 0, { jitter: true });
      if (rng.chance(0.2)) draft.put('flowers', tx, ty + 1, 0, { jitter: true });
    }
  }
  const lamp = { x: south + (rng.chance(0.5) ? -1 : 2), y: y + h };
  if (draft.put('lamp_post', lamp.x, lamp.y)) draft.light(lamp.x + 0.5, lamp.y + 0.5, 2.3, 5, WARM, 0.3, null);
}

export function buildRailway(draft: Draft, plan: Plan): void {
  const { rng, map } = draft;
  const { track, platform: p } = plan;
  const alongX = plan.rail === 'N';
  const rot: Rot = alongX ? (rng.chance(0.5) ? 1 : 3) : rng.chance(0.5) ? 0 : 2;
  const forward = rot === 0 || rot === 3 ? 1 : -1;
  const put = (kind: PropKind, at: number) => (alongX ? draft.put(kind, at, track.y, rot) : draft.put(kind, track.x, at, rot));
  const centre = Math.floor(alongX ? p.x + p.w / 2 : p.y + p.h / 2);
  // Engine ahead, carriages behind, all stopped alongside the platform.
  const cars = rng.int(1, 2);
  const total = 6 + 5 * cars;
  const lo = (alongX ? plan.inner.x : plan.inner.y) + 1;
  const hi = lo + (alongX ? plan.inner.w : plan.inner.h) - 2;
  const from = Math.max(lo, Math.min(hi - total, centre - Math.floor(total / 2)));
  put('locomotive', forward === 1 ? from + 5 * cars : from);
  // Coupled from the engine backwards: filling a gap between two vehicles would cut the ground in two.
  for (let i = 0; i < cars; i++) put('train_car', forward === 1 ? from + 5 * (cars - 1 - i) : from + 6 + 5 * i);
  // A forgotten freight car on the far end of the line.
  const far = from - lo > hi - (from + total) ? lo + rng.int(0, 3) : hi - 5 - rng.int(0, 3);
  if (Math.abs(far - from) > total + 6 && rng.chance(0.75)) put('train_car', far);

  // The platform keeps its edge clear; furniture stays against the station wall.
  const wall: Rect = alongX ? { x: p.x, y: p.y + p.h - 1, w: p.w, h: 1 } : { x: p.x + p.w - 1, y: p.y, w: 1, h: p.h };
  const back: Rot = alongX ? 2 : 1;
  for (const kind of ['bench', 'luggage', 'bench', 'luggage', 'crate', 'barrel'] as const) {
    const spec = PROP_SPECS[kind];
    const turned = back % 2 === 1;
    const spot = draft.findSpot(turned ? spec.td : spec.tw, turned ? spec.tw : spec.td, wall);
    if (spot) draft.put(kind, spot.x, spot.y, back);
  }
  for (const end of [0, 1]) {
    const x = alongX ? p.x + end * (p.w - 1) : p.x + p.w - 1;
    const y = alongX ? p.y + p.h - 1 : p.y + end * (p.h - 1);
    if (draft.put('lamp_post', x, y)) draft.light(x + 0.5, y + 0.5, 2.3, 5.5, WARM, 0.1, null);
  }
  const sign = draft.findSpot(1, 1, grow(p, 1), () => 0);
  if (sign) draft.put('signpost', sign.x, sign.y);
  // From here on nothing else may clutter the platform or lie across the rails.
  draft.mark(p, KEEP, true);
  draft.mark(track, KEEP, true);
  // Water for the boilers beside the line.
  const tower = draft.findSpot(2, 2, grow({ x: 0, y: 0, w: map.width, h: map.height }, -5), (x, y) => -Math.abs((alongX ? y : x) - ((alongX ? track.y : track.x) + 5)) * 2 - Math.abs((alongX ? x : y) - centre) * 0.3);
  if (tower) draft.put('water_tower', tower.x, tower.y);
}

/** Lamps along the far side of the streets: pools of light with real darkness between them. */
export function lightStreets(draft: Draft, plan: Plan): void {
  const { rng } = draft;
  for (const s of plan.streets) {
    const flat = horizontal(s);
    const length = flat ? s.w : s.h;
    const spacing = s.role === 'main' ? 9 : s.role === 'lane' ? 17 : 12;
    for (let a = rng.int(3, 5); a < length - 2; a += spacing + rng.int(-1, 1)) {
      for (const shift of [0, 1, -1, 2, -2]) {
        const x = flat ? s.x + a + shift : s.x + s.w - 1;
        const y = flat ? s.y + s.h - 1 : s.y + a + shift;
        // Two streets meeting at a corner would each light it.
        if (draft.map.props.some((p) => p.kind === 'lamp_post' && Math.hypot(p.x - x - 0.5, p.y - y - 0.5) < 4)) continue;
        if (!draft.put('lamp_post', x, y)) continue;
        draft.light(x + 0.5, y + 0.5, 2.3, s.role === 'main' ? 6 : 5.2, WARM, 0.1, null);
        // Lamp posts attract things: people leave them where there is light.
        if (rng.chance(0.45)) draft.put(rng.pick(['barrel', 'crate', 'signpost', 'barrel', 'hay']), flat ? x + 1 : x, flat ? y : y + 1, 0, { jitter: true });
        break;
      }
    }
  }
}

/** Porch, hitching rail and trade clutter that tell what each building is before reading its sign. */
export function dressBuildings(draft: Draft, buildings: readonly { lot: Lot; building: Building }[]): void {
  const { rng, map } = draft;
  for (const { lot, building } of buildings) {
    const south = lot.front === 'S';
    const porch = facadeStrip(lot, 0, 1);
    const out: Rot = south ? 0 : 3;
    const onPorch = (kind: PropKind) => {
      const spec = PROP_SPECS[kind];
      const spot = draft.findSpot(south ? spec.tw : spec.td, south ? spec.td : spec.tw, porch);
      return spot && draft.put(kind, spot.x, spot.y, out);
    };
    const main = map.doors.find((d) => d.buildingId === building.id && d.kind === 'main');
    if (main) {
      // Lanterns either side of the entrance; they belong to the building, so a blackout takes them too.
      const step = 0.75;
      for (const side of building.kind === 'residence' ? [1] : [1, -1]) {
        const x = south ? main.x + 0.5 + side * step : main.x + 0.12;
        const y = south ? main.y + 0.12 : main.y + 0.5 + side * step;
        draft.exact('lantern', x, y, out, { variant: 0 });
        if (side === 1) draft.light(main.x + (south ? 0.5 : 0.3), main.y + (south ? 0.3 : 0.5), 1.8, building.storeys === 2 ? 5 : 4, WARM, 0.2, building.id);
      }
      if (building.kind === 'residence') {
        for (const side of [1, -1, 2, -2]) {
          const x = south ? main.x + side : main.x;
          const y = south ? main.y : main.y + side;
          const post = draft.put('fence_post', x, y);
          if (!post) continue;
          draft.interact('mailbox', post, 1.5, 1500, post.id, building.id);
          break;
        }
      }
    }
    const PORCH: Partial<Record<Building['kind'], readonly PropKind[]>> = {
      saloon: ['barrel', 'bench', 'barrel'], hotel: ['bench', 'plant_pot', 'luggage', 'bench'], bank: ['plant_pot', 'plant_pot'], clinic: ['bench', 'flowers'],
      sheriff_office: ['bench', 'barrel'], warehouse: ['crate', 'crate_stack', 'sack', 'barrel'], blacksmith: ['hay', 'barrel', 'crate'], church: ['flowers', 'bench', 'flowers'],
      station: ['luggage', 'bench'], residence: ['plant_pot', 'flowers', 'barrel'],
    };
    for (const kind of PORCH[building.kind] ?? []) if (rng.chance(0.85)) onPorch(kind);

    // Horses wait across the lanes, never in front of the door.
    const parking = facadeStrip(lot, 4, 3);
    const park = (kind: PropKind, rot: Rot) => {
      const spec = PROP_SPECS[kind];
      const spot = draft.findSpot(rot % 2 ? spec.td : spec.tw, rot % 2 ? spec.tw : spec.td, parking);
      return spot ? draft.put(kind, spot.x, spot.y, rot) : null;
    };
    if (['saloon', 'sheriff_office', 'hotel', 'bank', 'blacksmith'].includes(building.kind)) {
      const rail = park('hitching_post', south ? 0 : 1);
      if (rail) {
        park('horse', south ? (rng.pick([1, 3]) as Rot) : (rng.pick([0, 2]) as Rot));
        const trough = park('trough', south ? 0 : 1);
        if (trough) draft.paint({ x: Math.floor(trough.x), y: Math.floor(trough.y), w: 1, h: 1 }, 'mud');
      }
    }
    if (building.kind === 'warehouse' || building.kind === 'blacksmith' || building.kind === 'station') park(rng.pick(['cart', 'wagon']), south ? 1 : 0);
  }
}

export function clutterAlleys(draft: Draft, plan: Plan): void {
  const { rng } = draft;
  for (const a of plan.alleys) {
    for (let y = a.y + 1; y < a.y + a.h - 1; y++) {
      // Against either wall, so the passage stays straight and readable.
      if (!rng.chance(0.4)) continue;
      const x = rng.chance(0.5) ? a.x : a.x + a.w - 1;
      draft.put(rng.pick(['barrel', 'crate', 'crate_stack', 'barrel', 'sack', 'hay']), x, y, rng.int(0, 3) as Rot, { jitter: true });
    }
  }
  for (const { rect } of plan.backyards) {
    for (let i = 0; i < (rect.w * rect.h) / 9; i++) {
      const p = draft.findSpot(1, 1, rect);
      if (p) draft.put(rng.pick(['barrel', 'crate', 'hay', 'bush', 'cactus_small', 'sack']), p.x, p.y, rng.int(0, 3) as Rot, { jitter: true });
    }
  }
}

/** Leftover ground gets a purpose. Features are dealt in rotation, so a town never has three identical corrals. */
export function fillYards(draft: Draft, plan: Plan): void {
  const { rng } = draft;
  let windmill = false;
  const drop = (kind: PropKind, within: Rect, rot: Rot, near?: Vec2) => {
    const spec = PROP_SPECS[kind];
    const p = draft.findSpot(rot % 2 ? spec.td : spec.tw, rot % 2 ? spec.tw : spec.td, within, near && ((x, y) => -Math.hypot(x - near.x, y - near.y)));
    return p && draft.put(kind, p.x, p.y, rot);
  };
  const features: ((r: Rect) => void)[] = [
    (r) => corral(draft, { x: r.x, y: r.y, w: Math.min(r.w, 8), h: Math.min(r.h, 7) }),
    // Orchard: rows of fruit trees with aisles between them.
    (r) => {
      for (let y = r.y + 1; y < r.y + r.h - 1; y += 3) for (let x = r.x + 1; x < r.x + r.w - 1; x += 2) if (rng.chance(0.85)) draft.put('tree', x, y, rng.int(0, 3) as Rot, { jitter: true });
    },
    // Travellers' camp: a wagon, seats and their load around a clearing.
    (r) => {
      const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      draft.mark({ x: Math.floor(c.x), y: Math.floor(c.y), w: 1, h: 1 }, KEEP, true);
      drop('wagon', r, rng.int(0, 3) as Rot, c);
      for (const kind of ['bench', 'barrel', 'sack', 'crate', 'bench', 'horse'] as const) drop(kind, r, rng.int(0, 3) as Rot, c);
    },
    // Vegetable patch behind a fence line.
    (r) => {
      for (let x = r.x; x < r.x + r.w; x++) draft.put('fence', x, r.y, 0);
      for (let y = r.y + 2; y < r.y + r.h - 1; y += 2) for (let x = r.x; x < r.x + r.w; x++) if (rng.chance(0.75)) draft.put(rng.pick(['flowers', 'bush', 'flowers', 'cactus_small']), x, y, 0, { jitter: true });
    },
    // Open-air market.
    (r) => {
      for (const kind of ['market_stall', 'market_stall', 'crate', 'sack', 'barrel', 'cart'] as const) drop(kind, r, kind === 'cart' ? 1 : 0);
    },
  ];
  const deal = rng.shuffle(features);
  let turn = 0;
  const yards = plan.yards.slice().sort((a, b) => b.w * b.h - a.w * a.h);
  for (const yard of yards) {
    const freight = plan.rail === 'W' && yard.x === plan.inner.x + 5;
    // Tall yards hold two features, one above the other.
    const parts = yard.h >= 11 ? 2 : 1;
    for (let i = 0; i < parts && !freight; i++) {
      const part = { x: yard.x, y: yard.y + Math.floor((yard.h * i) / parts), w: yard.w, h: Math.floor(yard.h / parts) - (parts - 1) };
      if (part.w >= 5 && part.h >= 5) (deal[turn++ % deal.length] as (r: Rect) => void)(part);
    }
    if (!windmill && yard.w >= 3) windmill = drop('windmill', yard, 0) !== null;
    const extras: PropKind[] = freight ? ['crate_stack', 'crate', 'luggage', 'cart', 'barrel', 'crate_stack', 'sack'] : ['hay', 'barrel', 'tree', 'bush', 'crate'];
    if (freight) drop('wagon', yard, rng.int(0, 3) as Rot);
    for (let i = 0; i < Math.floor((yard.w * yard.h) / (freight ? 10 : 18)); i++) drop(rng.pick(extras), yard, rng.int(0, 3) as Rot);
  }
  if (!windmill) {
    const p = draft.findSpot(2, 2, plan.inner);
    if (p) draft.put('windmill', p.x, p.y);
  }
  // Residents need water: one well away from the plaza.
  const well = draft.findSpot(2, 2, plan.inner, (_, y) => y * 0.05);
  if (well) draft.put('well', well.x, well.y);
  // A couple of wagons that came in and never left.
  const main = plan.streets.find((s) => s.role === 'main') as Street;
  for (const kind of ['wagon', 'cart', 'wagon'] as const) {
    const p = draft.findSpot(PROP_SPECS[kind].td, PROP_SPECS[kind].tw, { x: main.x, y: main.y + main.h - 2, w: main.w, h: 2 });
    if (p && rng.chance(0.7)) draft.put(kind, p.x, p.y, rng.pick([1, 3]) as Rot);
  }
}

function corral(draft: Draft, r: Rect): void {
  const { rng } = draft;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (draft.at(x, y) !== FREE) return;
  const gate = r.x + rng.int(1, r.w - 3);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      const onX = x === r.x || x === r.x + r.w - 1;
      const onY = y === r.y || y === r.y + r.h - 1;
      if (!onX && !onY) continue;
      if (y === r.y + r.h - 1 && (x === gate || x === gate + 1)) draft.mark({ x, y, w: 1, h: 1 }, KEEP);
      else if (onX && onY) draft.put('fence_post', x, y, 0, { force: true });
      else draft.put('fence', x, y, onX ? 1 : 0, { force: true });
    }
  }
  const pen = grow(r, -1);
  for (const kind of ['horse', 'hay', 'trough', 'horse'] as const) {
    const rot = kind === 'hay' ? 0 : kind === 'trough' ? 0 : (rng.int(0, 3) as Rot);
    const spec = PROP_SPECS[kind];
    const p = draft.findSpot(rot % 2 ? spec.td : spec.tw, rot % 2 ? spec.tw : spec.td, pen);
    if (p) draft.put(kind, p.x, p.y, rot);
  }
}

export function scatterNature(draft: Draft, plan: Plan): void {
  const { rng } = draft;
  const wild = noiseField(rng.fork('wild'), 6);
  const { x: x0, y: y0, w, h } = plan.inner;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const ground = draft.terrainAt(x, y);
      if (draft.at(x, y) !== FREE || ground === 'boardwalk' || ground === 'road' || ground === 'rail') continue;
      const density = 0.03 + 0.14 * wild(x, y);
      if (!rng.chance(density)) continue;
      const kind = rng.weighted(
        ['cactus', 'cactus_small', 'bush', 'rock', 'dead_tree', 'skull', 'tumbleweed', 'flowers'] as const,
        (k) => ({ cactus: ground === 'grass' ? 0 : 3, cactus_small: 3, bush: ground === 'grass' ? 5 : 2, rock: 2, dead_tree: 0.8, skull: 0.7, tumbleweed: 1.5, flowers: ground === 'grass' ? 5 : 0.4 })[k],
      );
      draft.put(kind, x, y, rng.int(0, 3) as Rot, { jitter: true });
    }
  }
}

/** Well separated starting points around the plaza: nobody spawns shoulder to shoulder or inside the trial ring. */
export function chooseSpawns(draft: Draft, plaza: Rect, trial: Vec2): Vec2[] {
  const { rng } = draft;
  const options: Vec2[] = [];
  const zone = grow(plaza, 5);
  for (let y = zone.y; y < zone.y + zone.h; y++) {
    for (let x = zone.x; x < zone.x + zone.w; x++) {
      const o = draft.at(x, y);
      if ((o === FREE || o === KEEP) && Math.hypot(x + 0.5 - trial.x, y + 0.5 - trial.y) > 4.2) options.push({ x: x + 0.5, y: y + 0.5 });
    }
  }
  const chosen: Vec2[] = options.length > 0 ? [rng.pick(options)] : [];
  while (chosen.length < 16 && chosen.length < options.length) {
    // Farthest point first, then thinning out.
    let best = options[0] as Vec2;
    let bestD = -1;
    for (const p of options) {
      const d = Math.min(...chosen.map((c) => Math.hypot(c.x - p.x, c.y - p.y)));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
    chosen.push(best);
  }
  for (const p of chosen) draft.mark({ x: Math.floor(p.x), y: Math.floor(p.y), w: 1, h: 1 }, KEEP);
  return chosen;
}
