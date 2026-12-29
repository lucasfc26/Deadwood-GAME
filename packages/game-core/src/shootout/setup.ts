import { randomAppearance } from '@deadwood/game-data';
import { BANDITS, SHERIFFS, type Building, type Interactable, type PlayerId, type Rng, type Vec2, type WorldPos } from '@deadwood/shared';
import type { MatchPlayerSeed, World } from '../contracts.js';
import { standingSpot } from '../match/interact.js';
import { dist, type Hostage, type Shooter, type Shootout } from './state.js';

const GROUNDS = 26;
const HOSTAGE_NAMES = ['Dona Eulália', 'Seu Anselmo', 'Mirtes', 'Tibúrcio', 'Professora Odete', 'Velho Quirino', 'Jacira', 'Padeiro Abel'];

/** The sides people chose stand, even when uneven; everybody else goes wherever there are fewer. No team is left empty. */
export function seatTeams(seeds: readonly MatchPlayerSeed[], teams: number, rng: Rng): Map<PlayerId, number> {
  if (teams === 0) return new Map(seeds.map((s, i) => [s.id, i]));
  const sides: PlayerId[][] = Array.from({ length: teams }, () => []);
  const order = rng.shuffle(seeds);
  const chose = (s: MatchPlayerSeed): boolean => s.team != null && s.team < teams;
  for (const s of order) if (chose(s)) sides[s.team!]!.push(s.id);
  for (const s of order) {
    if (chose(s)) continue;
    const least = Math.min(...sides.map((x) => x.length));
    rng.pick(sides.filter((x) => x.length === least)).push(s.id);
  }
  // The room refuses to start like this; a match must still be playable.
  for (const empty of sides.filter((x) => x.length === 0)) {
    const most = sides.reduce((a, b) => (b.length > a.length ? b : a));
    if (most.length > 1) empty.push(most.pop()!);
  }
  return new Map(sides.flatMap((ids, team) => ids.map((id) => [id, team] as const)));
}

/** Spots under the open sky, spread out, all of them connected on foot. */
export function findGrounds(world: World, rng: Rng): Vec2[] {
  const { map } = world;
  const shut = (): boolean => false;
  const centre: WorldPos = world.nearestFree({ ...map.plaza, level: 0 });
  const out: Vec2[] = [];
  let gap = 11;
  for (let tries = 0; tries < 900 && out.length < GROUNDS; tries++) {
    if (tries % 150 === 149) gap *= 0.8;
    const p: WorldPos = { x: rng.range(4, map.width - 4), y: rng.range(4, map.height - 4), level: 0 };
    if (world.isIndoors(p) || !world.isFree(p, shut) || out.some((q) => dist(p, q) < gap)) continue;
    // The edge of the map is scrub: nobody wants to start a duel ten seconds away from it.
    if (dist(p, map.plaza) > Math.min(map.width, map.height) * 0.46 || !world.findPath(centre, p)) continue;
    out.push({ x: p.x, y: p.y });
  }
  return out.length > 0 ? out : map.spawns.map((s) => ({ ...s }));
}

/** Free places around a point, for a team that arrives together. */
export function around(world: World, at: Vec2, count: number): WorldPos[] {
  const out: WorldPos[] = [];
  for (let r = 0; out.length < count && r < 8; r += 0.9) {
    for (let k = 0; k < Math.max(1, Math.floor(r * 5)) && out.length < count; k++) {
      const a = (k / Math.max(1, Math.floor(r * 5))) * Math.PI * 2;
      const p: WorldPos = { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r, level: 0 };
      if (world.isIndoors(p) || !world.isFree(p, () => false) || out.some((q) => dist(p, q) < 0.8)) continue;
      if (!world.lineOfSight({ ...at, level: 0 }, p, () => false)) continue;
      out.push(p);
    }
  }
  while (out.length < count) out.push(world.nearestFree({ ...at, level: 0 }));
  return out;
}

/** As far as possible from each other. */
export function spread(points: readonly Vec2[], count: number, rng: Rng): Vec2[] {
  const out: Vec2[] = [rng.pick(points)];
  while (out.length < count) {
    let best = points[0]!;
    let far = -1;
    for (const p of points) {
      const d = Math.min(...out.map((q) => dist(p, q)));
      if (d > far) {
        far = d;
        best = p;
      }
    }
    out.push(best);
  }
  return out;
}

const centreOf = (b: Building): Vec2 => ({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 });

/** The street side of a building's main door. */
export function doorstep(world: World, b: Building): Vec2 {
  const doors = world.map.doors.filter((d) => d.buildingId === b.id && d.level === 0);
  const door = doors.find((d) => d.kind === 'main') ?? doors[0];
  if (!door) return world.nearestFree({ ...centreOf(b), level: 0 });
  const n = door.side === 'N';
  for (const depth of [1.4, -1.4, 2, -2]) {
    const p: WorldPos = n ? { x: door.x + 0.5, y: door.y + depth, level: 0 } : { x: door.x + depth, y: door.y + 0.5, level: 0 };
    if (!world.isIndoors(p) && world.isFree(p, () => false)) return { x: p.x, y: p.y };
  }
  return world.nearestFree({ ...centreOf(b), level: 0 });
}

const NOT_FURNITURE = new Set(['door', 'window', 'stairs']);
function furniture(world: World, b: Building): Interactable[] {
  return world.map.interactables.filter((i) => i.level === 0 && !NOT_FURNITURE.has(i.kind) && world.buildingAt({ x: i.x, y: i.y, level: 0 }) === b.id);
}

export function findHaven(world: World): Shootout['haven'] {
  const building = world.map.buildings.find((b) => b.kind === 'sheriff_office');
  if (!building) return null;
  const { center } = world.map.trial;
  const near = furniture(world, building).sort((a, b) => dist(a, center) - dist(b, center))[0];
  return near ? { building, near, door: doorstep(world, building) } : null;
}

/** Two different houses, far from the sheriff and from each other; homes before shops. */
export function placeHostages(world: World, haven: Building, rng: Rng): Hostage[] {
  const from: WorldPos = world.nearestFree({ ...doorstep(world, haven), level: 0 });
  const houses = world.map.buildings.flatMap((b) => {
    if (b.id === haven.id) return [];
    for (const near of rng.shuffle(furniture(world, b))) {
      const home = standingSpot(world, near);
      if (world.buildingAt(home) !== b.id || !world.findPath(from, home)) continue;
      return [{ building: b, near, home, score: Math.min(30, dist(centreOf(b), centreOf(haven))) + (b.kind === 'residence' ? 12 : 0) + rng.range(0, 8) }];
    }
    return [];
  }).sort((a, b) => b.score - a.score);
  const first = houses[0];
  if (!first) return [];
  const apart = (h: (typeof houses)[number]): number => h.score + Math.min(24, dist(centreOf(h.building), centreOf(first.building)));
  const second = houses.slice(1).sort((a, b) => apart(b) - apart(a))[0];
  const names = rng.shuffle(HOSTAGE_NAMES);
  return [first, second].flatMap((h, i): Hostage[] => (h ? [{
    id: `hostage_${i + 1}`, name: names[i]!, appearance: randomAppearance(rng), home: h.home, building: h.building, near: h.near, pos: { ...h.home }, facing: 0,
    state: 'held', by: null, trail: [], moving: false, looseSince: 0,
  }] : []));
}

/** First positions of everybody. */
export function deploy(m: Shootout): void {
  const { rng, world } = m;
  if (m.mode === 'rescue') {
    const law = m.players.filter((p) => p.team === SHERIFFS);
    around(world, m.haven!.door, law.length).forEach((pos, i) => { law[i]!.pos = pos; });
    // Bandits split between both houses.
    const gang = m.players.filter((p) => p.team === BANDITS);
    m.hostages.forEach((h, k) => {
      const mine = gang.filter((_, i) => i % m.hostages.length === k);
      around(world, doorstep(world, h.building), mine.length).forEach((pos, i) => { mine[i]!.pos = pos; });
    });
    return;
  }
  const sides = m.teams || m.players.length;
  const anchors = spread(m.grounds, sides, rng.spawns.fork('first'));
  for (let t = 0; t < sides; t++) {
    const mine = m.players.filter((p) => p.team === t);
    around(world, anchors[t]!, mine.length).forEach((pos, i) => { mine[i]!.pos = pos; });
  }
}

/** Where somebody comes back: out of sight and range of whoever is hunting. */
export function comeback(m: Shootout, p: Shooter): WorldPos {
  const foes = m.players.filter((q) => !q.out && q.team !== p.team);
  const options = m.mode === 'bang' ? m.grounds
    : p.team === SHERIFFS ? [m.haven!.door, ...m.grounds.filter((g) => dist(g, m.haven!.door) < 16)]
      : m.hostages.flatMap((h) => [doorstep(m.world, h.building), ...m.grounds.filter((g) => dist(g, h.home) < 14)]);
  const score = (g: Vec2): number => {
    let s = m.rng.spawns.range(0, 5);
    const at: WorldPos = { ...g, level: 0 };
    for (const f of foes) {
      const d = dist(f.pos, g);
      s -= Math.max(0, 22 - d) * 0.8;
      if (d < 20 && f.pos.level === 0 && m.world.lineOfSight(f.pos, at, m.doorOpen)) s -= 25;
    }
    return s;
  };
  const best = options.map((g) => ({ g, s: score(g) })).sort((a, b) => b.s - a.s)[0]?.g ?? m.map.plaza;
  return around(m.world, best, 1)[0]!;
}
