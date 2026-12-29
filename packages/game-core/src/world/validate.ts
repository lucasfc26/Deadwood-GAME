/**
 * Proof that a town is playable, run on the real collision world with a real player circle. The generator re-rolls a
 * layout that fails; tests assert that the final result always passes.
 */
import { TOWN_INTERACT_KINDS, sizeOfSeed, type Interactable, type InteractKind, type TownMap, type Vec2, type WorldPos } from '@deadwood/shared';
import { MIN_CELL_SPOTS, SEATS } from './court.js';
import { HOMES } from './plan.js';
import { compileWorld, type CompiledWorld } from './create-world.js';

const CLOSED = () => false;
const REQUIRED = ['saloon', 'sheriff_office', 'bank', 'hotel', 'clinic', 'church', 'warehouse', 'blacksmith', 'station'] as const;

/** Interactions a town can spare: many of each exist, so losing one behind a bed or a woodpile harms nobody. */
const OPTIONAL: readonly InteractKind[] = ['window', 'search', 'hide', 'sit', 'work', 'water'];

/**
 * Can a player stand somewhere within reach? Doors and windows sit on the wall itself, so sight to them is
 * meaningless; everything else must also be in view.
 */
function usable(it: Interactable, world: CompiledWorld, plaza: WorldPos): boolean {
  const spots = world.navigation.reachableAround(it, it.radius - 0.05, plaza);
  if (it.kind === 'door' || it.kind === 'window') return spots.length > 0;
  return spots.some((p) => world.lineOfSight(p, { x: it.x, y: it.y, level: it.level }, CLOSED));
}

/** Repair step: things that ended up out of reach become plain scenery. Returns how many were dropped. */
export function pruneInteractables(map: TownMap, world: CompiledWorld): number {
  const plaza: WorldPos = { ...map.plaza, level: 0 };
  const before = map.interactables.length;
  map.interactables = map.interactables.filter((it) => !OPTIONAL.includes(it.kind) || usable(it, world, plaza));
  return before - map.interactables.length;
}

export function validateTown(map: TownMap, world: CompiledWorld = compileWorld(map)): string[] {
  const errors: string[] = [];
  const nav = world.navigation;
  const plaza: WorldPos = { ...map.plaza, level: 0 };
  const reachable = (p: WorldPos) => world.isFree(p, () => true) && nav.connected(p, plaza);
  const need = (ok: boolean, what: string) => {
    if (!ok) errors.push(what);
  };

  for (const kind of REQUIRED) need(map.buildings.filter((b) => b.kind === kind).length === 1, `expected exactly one ${kind}`);
  const homes = map.buildings.filter((b) => b.kind === 'residence').length;
  const [fewest, most] = HOMES[sizeOfSeed(map.seed)];
  need(homes >= fewest && homes <= most, `${homes} residences`);
  map.buildings.forEach((a, i) => {
    for (const b of map.buildings.slice(i + 1)) {
      const apart = a.rect.x + a.rect.w <= b.rect.x || b.rect.x + b.rect.w <= a.rect.x || a.rect.y + a.rect.h <= b.rect.y || b.rect.y + b.rect.h <= a.rect.y;
      need(apart, `${a.id} overlaps ${b.id}`);
    }
  });

  for (const d of map.doors) {
    const sides: Vec2[] = d.side === 'N' ? [{ x: d.x + 0.5, y: d.y - 0.5 }, { x: d.x + 0.5, y: d.y + 0.5 }] : [{ x: d.x - 0.5, y: d.y + 0.5 }, { x: d.x + 0.5, y: d.y + 0.5 }];
    for (const s of sides) need(reachable({ ...s, level: d.level }), `door ${d.id} is blocked at ${s.x},${s.y}`);
  }
  for (const kind of TOWN_INTERACT_KINDS) need(map.interactables.some((it) => it.kind === kind), `nothing to ${kind}`);
  for (const it of map.interactables) {
    need(usable(it, world, plaza), `${it.kind} ${it.id} (${it.refId}) of ${it.buildingId} is out of reach`);
  }
  for (const b of map.buildings) {
    for (const room of b.rooms) {
      let spot = false;
      for (let y = room.y; y < room.y + room.h && !spot; y++) for (let x = room.x; x < room.x + room.w && !spot; x++) spot = reachable({ x: x + 0.5, y: y + 0.5, level: room.level });
      need(spot, `room ${room.id} is unreachable`);
    }
  }
  need(map.spawns.length >= 12, `${map.spawns.length} spawns`);
  for (const p of [...map.spawns, ...map.trial.seats, map.trial.stand]) need(reachable({ ...p, level: 0 }), `spawn or seat ${p.x},${p.y} is blocked`);
  need(map.trial.seats.length === SEATS, `${map.trial.seats.length} seats`);
  need(map.trial.cells.length >= MIN_CELL_SPOTS, `room for ${map.trial.cells.length} prisoners`);

  // The barrier must hold: nobody ever walks to the edge of the map.
  for (let x = 0.5; x < map.width; x += 0.5) for (const y of [1, map.height - 1]) need(!reachable({ x, y, level: 0 }), `the barrier leaks at ${x},${y}`);
  for (let y = 0.5; y < map.height; y += 0.5) for (const x of [1, map.width - 1]) need(!reachable({ x, y, level: 0 }), `the barrier leaks at ${x},${y}`);
  return errors;
}
