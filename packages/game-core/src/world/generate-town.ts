/** Orchestrates the generator: design buildings -> plan lots -> stamp -> dress -> validate, re-rolling if needed. */
import { FLOORS, Rng, sizeOfSeed, TERRAINS, type Area, type Building, type PlaceKind, type Rect, type TownMap } from '@deadwood/shared';
import type { GenerateTown } from '../contracts.js';
import type { Blueprint } from './blueprint.js';
import { compileWorld } from './create-world.js';
import { BUILDING, Draft, KEEP, round } from './draft.js';
import { designBuilding, type BuildingKind } from './interiors.js';
import { makeLore, Namer } from './lore.js';
import {
  buildBarrier, buildCemetery, buildPlaza, buildRailway, chooseSpawns, clutterAlleys, decorateOutside, dressBuildings, fillYards, lightStreets, markOutside,
  paintGround, reserveStreets, scatterNature,
} from './outdoors.js';
import { buildCourt } from './court.js';
import { HOMES, planTown, type Lot, type Plan } from './plan.js';
import { transform, transposeTown, type Placement } from './stamp.js';
import { pruneInteractables, validateTown } from './validate.js';

const MAX_ATTEMPTS = 24;

export const generateTown: GenerateTown = (seed) => generateWithReport(seed).map;

/** Also tells how many layouts were discarded and why, for tests and tuning. */
export function generateWithReport(seed: string): { map: TownMap; rejected: string[][]; pruned: number } {
  const rejected: string[][] = [];
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let errors: string[];
    try {
      const map = buildTown(seed, new Rng(attempt === 0 ? `town/${seed}` : `town/${seed}#${attempt}`));
      const world = compileWorld(map);
      map.trial = buildCourt(map, world);
      const pruned = pruneInteractables(map, world);
      errors = validateTown(map, world);
      if (errors.length === 0) return { map, rejected, pruned };
    } catch (e) {
      errors = [e instanceof Error ? e.message : String(e)];
    }
    rejected.push(errors);
  }
  throw new Error(`no valid town for seed "${seed}": ${rejected.at(-1)?.slice(0, 3).join('; ')}`);
}

function buildTown(seed: string, rng: Rng): TownMap {
  const kinds: BuildingKind[] = ['saloon', 'hotel', 'bank', 'sheriff_office', 'clinic', 'church', 'warehouse', 'blacksmith', 'station'];
  const size = sizeOfSeed(seed);
  const [fewest, most] = HOMES[size];
  const homes = rng.fork('homes').int(fewest, most);
  for (let i = 0; i < homes; i++) kinds.push('residence');
  const ids = kinds.map((k, i) => (k === 'residence' ? `residence_${i - 8}` : k));
  const blueprints = kinds.map((k, i) => {
    const first = designBuilding(k, rng.fork(`building/${ids[i]}`));
    if (size === 'medium') return first;
    // Of a few designs, the most compact or the most generous one.
    const others = (size === 'small' ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3]).map((n) => designBuilding(k, rng.fork(`building/${ids[i]}/${n}`)));
    const better = size === 'small' ? (a: Blueprint, b: Blueprint) => b.w * b.d < a.w * a.d : (a: Blueprint, b: Blueprint) => b.w * b.d > a.w * a.d;
    return others.reduce((a, b) => (better(a, b) ? b : a), first);
  });
  const plan = planTown(rng.fork('plan'), blueprints.map((b, i) => ({ kind: kinds[i] as BuildingKind, w: b.w, d: b.d })), size);

  const { width, height } = plan;
  const names = new Namer(rng.fork('names'));
  const map: TownMap = {
    seed, width, height,
    terrain: new Uint8Array(width * height).fill(TERRAINS.indexOf('sand')),
    floors: [new Uint8Array(width * height), new Uint8Array(width * height)],
    buildings: [], walls: [], doors: [], windows: [], props: [], interactables: [], lights: [], stairs: [], areas: [], spawns: [],
    // The court needs the finished town: see buildCourt.
    plaza: { x: 0, y: 0 }, trial: { center: { x: 0, y: 0 }, seats: [], stand: { x: 0, y: 0 }, cells: [] },
    lore: { townName: names.town, founded: 0, story: { key: '', params: {} }, mayor: '', newspaper: '' },
  };
  const draft = new Draft(map, rng.fork('outdoors'));
  const mirrorRng = rng.fork('mirror');
  const placed: { lot: Lot; building: Building }[] = [];
  for (const lot of plan.lots) {
    if (lot.building === null) continue;
    const at: Placement = { x: lot.rect.x, y: lot.rect.y, front: lot.front, mirror: mirrorRng.chance(0.5) };
    const building = stampBuilding(map, blueprints[lot.building] as Blueprint, at, ids[lot.building] as string, lot, names.name(lot.kind), mirrorRng.int(0, 5));
    placed.push({ lot, building });
    draft.mark(lot.rect, BUILDING);
  }
  // Both the step outside each door and the one after it stay clear forever.
  for (const d of map.doors) {
    if (d.kind !== 'main' && d.kind !== 'back') continue;
    for (const k of [-2, -1, 0, 1]) draft.mark(d.side === 'N' ? { x: d.x, y: d.y + k, w: 1, h: 1 } : { x: d.x + k, y: d.y, w: 1, h: 1 }, KEEP, true);
  }

  paintGround(draft, plan, placed);
  reserveStreets(draft, plan);
  buildBarrier(draft, plan);
  const plaza = (plan.lots.find((l) => l.kind === 'plaza') as Lot).rect;
  const graveyard = (plan.lots.find((l) => l.kind === 'cemetery') as Lot).rect;
  map.plaza = buildPlaza(draft, plaza);
  markOutside(draft, map.plaza);
  buildCemetery(draft, graveyard, placed.find((p) => p.building.kind === 'church')?.building.rect ?? null);
  map.spawns = chooseSpawns(draft, plaza, map.plaza);
  buildRailway(draft, plan);
  lightStreets(draft, plan);
  dressBuildings(draft, placed);
  fillYards(draft, plan);
  clutterAlleys(draft, plan);
  scatterNature(draft, plan);
  decorateOutside(draft, plan);

  const flip = rng.fork('flip').chance(0.5);
  map.areas = nameAreas(map, plan, placed, names, flip);
  const nameOf = (kind: PlaceKind) => map.buildings.find((b) => b.kind === kind)?.name ?? '';
  map.lore = makeLore(rng.fork('lore'), names, nameOf);
  return flip ? transposeTown(map) : map;
}

function stampBuilding(map: TownMap, bp: Blueprint, at: Placement, id: string, lot: Lot, name: string, variant: number): Building {
  const t = transform(bp, at);
  const { width } = map;
  const building: Building = {
    id, kind: lot.kind, name, rect: { ...lot.rect }, storeys: bp.storeys, front: lot.front, variant,
    rooms: bp.rooms.map((r, i) => ({ id: `${id}_r${i}`, kind: r.kind, level: r.level, ...t.rect(r) })),
  };
  map.buildings.push(building);
  bp.rooms.forEach((room) => {
    const r = t.rect(room);
    const code = FLOORS.indexOf(room.floor);
    for (let y = r.y; y < r.y + r.h; y++) map.floors[room.level].fill(code, y * width + r.x, y * width + r.x + r.w);
  });
  for (const w of bp.walls()) map.walls.push({ ...t.edge(w), buildingId: id, exterior: w.exterior });

  let used = 0;
  const use = (item: Omit<TownMap['interactables'][number], 'id' | 'buildingId'>) =>
    map.interactables.push({ id: `use_${id}_${used++}`, buildingId: id, ...item, x: round(item.x), y: round(item.y) });
  const middle = (e: { x: number; y: number; side: 'N' | 'W' }) => (e.side === 'N' ? { x: e.x + 0.5, y: e.y } : { x: e.x, y: e.y + 0.5 });
  bp.doors.forEach((d, i) => {
    const edge = t.edge(d);
    const doorId = `door_${id}_${i}`;
    map.doors.push({ ...edge, id: doorId, buildingId: id, kind: d.kind, style: d.style });
    use({ kind: 'door', ...middle(edge), level: d.level, radius: 1.4, refId: doorId, durationMs: 0 });
  });
  bp.windows.forEach((w, i) => {
    const edge = t.edge(w);
    const windowId = `window_${id}_${i}`;
    map.windows.push({ ...edge, id: windowId, buildingId: id });
    use({ kind: 'window', ...middle(edge), level: w.level, radius: 1.3, refId: windowId, durationMs: 0 });
  });

  const swapped = at.front === 'E';
  const stairsId = `stairs_${id}`;
  // The stairs share their id with their ground-floor prop, so an interactable's refId resolves to both.
  const propId = (i: number) => (bp.stairs?.prop === i ? stairsId : `prop_${id}_${i}`);
  bp.props.forEach((p, i) => {
    const pos = t.point(p);
    const solid = p.solid ? (swapped ? { hx: p.solid.hy, hy: p.solid.hx } : { ...p.solid }) : null;
    map.props.push({ id: propId(i), kind: p.kind, x: round(pos.x), y: round(pos.y), level: p.level, rot: t.rot(p.rot), variant: p.variant, solid, opaque: p.opaque, buildingId: id });
  });
  for (const it of bp.interacts) {
    use({ kind: it.kind, ...t.point(it), level: it.level, radius: it.radius, refId: it.prop === null ? null : propId(it.prop), durationMs: it.ms });
  }
  bp.lights.forEach((l, i) => {
    const pos = t.point(l);
    map.lights.push({ id: `light_${id}_${i}`, x: round(pos.x), y: round(pos.y), level: l.level, z: l.z, radius: l.radius, color: l.color, flicker: l.flicker, buildingId: id });
  });
  if (bp.stairs) {
    const bottom = t.point(bp.stairs.bottom);
    const top = t.point(bp.stairs.top);
    map.stairs.push({ id: stairsId, buildingId: id, bottom, top });
    use({ kind: 'stairs', ...bottom, level: 0, radius: 1.3, refId: stairsId, durationMs: 0 });
    use({ kind: 'stairs', ...top, level: 1, radius: 1.3, refId: stairsId, durationMs: 0 });
  }
  return building;
}

/** Ordered from specific to general: the first match wins. */
function nameAreas(map: TownMap, plan: Plan, placed: readonly { lot: Lot; building: Building }[], names: Namer, flip: boolean): Area[] {
  const areas: Area[] = [];
  const add = (kind: PlaceKind, name: string, r: Rect, buildingId: string | null = null) => {
    if (r.w > 0 && r.h > 0) areas.push({ id: `area_${areas.length}_${kind}`, kind, name, level: buildingId ? null : 0, buildingId, x: r.x, y: r.y, w: r.w, h: r.h });
  };
  for (const { building } of placed) add(building.kind, building.name, building.rect, building.id);
  add('station', 'Plataforma da Estação', plan.platform);
  for (const lot of plan.lots) if (lot.building === null) add(lot.kind, names.name(lot.kind), lot.rect);
  const order = { main: 0, station: 1, street: 2, lane: 3, avenue: 4 } as const;
  for (const s of [...plan.streets].sort((a, b) => order[a.role] - order[b.role])) {
    const name = names.name('street');
    add('street', s.role === 'main' ? name.replace(/^Rua/, 'Avenida') : s.role === 'lane' ? name.replace(/^Rua/, 'Travessa') : name, s);
  }
  for (const { rect, lot } of plan.backyards) {
    const b = placed.find((p) => p.lot === plan.lots[lot])?.building;
    if (b) add('alley', `Fundos: ${b.name}`, rect);
  }
  for (const a of plan.alleys) add('alley', names.name('alley'), a);
  add('outskirts', 'Linha do Trem', plan.track);
  for (const y of plan.yards) if (y.w >= 3) add('outskirts', 'Terreno Baldio', y);
  // Transposition swaps north with west and south with east, so the labels are chosen for the final orientation.
  const [n, s, w, e] = flip ? ['Oeste', 'Leste', 'Norte', 'Sul'] : ['Norte', 'Sul', 'Oeste', 'Leste'];
  const { width: W, height: H } = map;
  const band = 12;
  add('outskirts', `Arredores do ${n}`, { x: 0, y: 0, w: W, h: band });
  add('outskirts', `Arredores do ${s}`, { x: 0, y: H - band, w: W, h: band });
  add('outskirts', `Arredores do ${w}`, { x: 0, y: 0, w: Math.floor(W / 2), h: H });
  add('outskirts', `Arredores do ${e}`, { x: Math.floor(W / 2), y: 0, w: W - Math.floor(W / 2), h: H });
  return areas;
}
