import { FLOORS, TERRAINS, type Building, type InteractKind, type PlaceKind, type RoleId, type TownMap, type Vec2 } from '@deadwood/shared';
import { DEFAULT_APPEARANCE, ROLES_BY_ID, defaultSettings, randomAppearance } from '@deadwood/game-data';
import { Rng, type MatchSettings } from '@deadwood/shared';
import type { World } from '../../contracts.js';
import { createWorld } from '../../world/index.js';
import { DeadwoodMatch } from '../engine.js';
import { callMeeting } from '../phases.js';
import { GATHERING_MS } from '../trial.js';
import { ensureHeirloom, runtimeOf } from '../roster.js';
import type { Match, Player } from '../state.js';

/**
 * A tiny hand-made town with every kind of place, so that rule tests know exactly where everything is and do not
 * depend on the generator. All buildings are 7x5 boxes with a south door in the middle.
 */
const W = 60;
const H = 46;
const SPECS: [PlaceKind, number, number, InteractKind[]][] = [
  ['saloon', 4, 4, ['drink', 'gamble', 'play_piano', 'work', 'sit']],
  ['sheriff_office', 14, 4, ['archive', 'wanted_board', 'documents', 'search']],
  ['bank', 24, 4, ['documents', 'vault', 'work', 'search']],
  ['hotel', 34, 4, ['documents', 'work', 'search', 'hide']],
  ['clinic', 44, 4, ['medicine', 'documents', 'work', 'search']],
  ['church', 4, 32, ['pray', 'ring_bell', 'sit', 'work']],
  ['warehouse', 14, 32, ['work', 'search', 'documents', 'hide']],
  ['blacksmith', 24, 32, ['forge', 'work', 'search']],
  ['station', 34, 32, ['ticket', 'mailbox', 'work', 'search']],
  ['residence', 44, 32, ['mailbox', 'search', 'hide', 'sit']],
];

export function fixtureMap(): TownMap {
  const map: TownMap = {
    seed: 'fixture', width: W, height: H, terrain: new Uint8Array(W * H).fill(TERRAINS.indexOf('sand')),
    floors: [new Uint8Array(W * H), new Uint8Array(W * H)], buildings: [], walls: [], doors: [], windows: [], props: [], interactables: [], lights: [],
    stairs: [], areas: [], spawns: ring(14, 5), plaza: { x: 28, y: 22 },
    trial: { center: { x: 28, y: 22 }, seats: ring(12, 3.2), stand: { x: 28, y: 20 }, cells: [0, 1, 2, 3, 4, 5].map((i) => ({ x: 15 + i, y: 8.2 })) },
    lore: { townName: 'Vila Teste', founded: 1870, story: { key: 'lore.story.1', params: {} }, mayor: 'Prefeita Zulmira', newspaper: 'O Boato' },
  };
  SPECS.forEach(([kind, x, y, items], n) => {
    const rect = { x, y, w: 7, h: 5 };
    const id = `b_${kind}`;
    const b: Building = { id, kind, name: `Casa ${n} (${kind})`, rect, storeys: kind === 'hotel' ? 2 : 1, front: 'S', rooms: [], variant: 0 };
    map.buildings.push(b);
    map.areas.push({ ...rect, id: `a_${kind}`, kind, name: b.name, level: null, buildingId: id });
    for (const level of kind === 'hotel' ? ([0, 1] as const) : ([0] as const)) {
      for (let i = 0; i < rect.w; i++) {
        for (const yy of [y, y + rect.h]) {
          const e = { x: x + i, y: yy, level, side: 'N' as const, buildingId: id };
          if (yy > y && i === 3 && level === 0) {
            map.doors.push({ ...e, id: `d_${kind}`, kind: 'main', style: 'wood' });
            map.interactables.push({ id: `i_door_${kind}`, kind: 'door', x: x + 3.5, y: yy, level, radius: 1.5, buildingId: id, refId: `d_${kind}`, durationMs: 0 });
          } else if (yy > y && i === 5) {
            map.windows.push({ ...e, id: `w_${kind}_${level}` });
            map.interactables.push({ id: `i_window_${kind}_${level}`, kind: 'window', x: x + 5.5, y: yy, level, radius: 1.3, buildingId: id, refId: `w_${kind}_${level}`, durationMs: 600 });
          } else map.walls.push({ ...e, exterior: true });
        }
      }
      for (let j = 0; j < rect.h; j++) for (const xx of [x, x + rect.w]) map.walls.push({ x: xx, y: y + j, level, side: 'W', buildingId: id, exterior: true });
      for (let j = 0; j < rect.h; j++) for (let i = 0; i < rect.w; i++) map.floors[level][(y + j) * W + x + i] = FLOORS.indexOf('planks');
    }
    items.forEach((k, i) => map.interactables.push({
      id: `i_${k}_${kind}`, kind: k, x: x + 1 + i * 1.2, y: y + 0.7, level: 0, radius: 1.5, buildingId: id, refId: null, durationMs: k === 'sit' || k === 'hide' ? 0 : 1000,
    }));
    map.lights.push({ id: `l_${kind}`, x: x + 3.5, y: y + 2.5, level: 0, z: 2, radius: 5, color: 0xffcc88, flicker: 0.2, buildingId: id });
  });
  const hotel = SPECS[3]!;
  map.stairs.push({ id: 's_hotel', buildingId: 'b_hotel', bottom: { x: hotel[1] + 6, y: hotel[2] + 2.5 }, top: { x: hotel[1] + 6, y: hotel[2] + 2.5 } });
  for (const level of [0, 1] as const) {
    map.interactables.push({ id: `i_stairs_${level}`, kind: 'stairs', x: hotel[1] + 6, y: hotel[2] + 2.5, level, radius: 1.2, buildingId: 'b_hotel', refId: 's_hotel', durationMs: 0 });
  }
  map.areas.push({ id: 'a_cemetery', kind: 'cemetery', name: 'Cemitério', level: 0, buildingId: null, x: 50, y: 18, w: 8, h: 8 });
  map.areas.push({ id: 'a_plaza', kind: 'plaza', name: 'Praça', level: 0, buildingId: null, x: 20, y: 14, w: 16, h: 16 });
  map.areas.push({ id: 'a_street', kind: 'street', name: 'Rua Única', level: null, buildingId: null, x: 0, y: 0, w: W, h: H });
  map.interactables.push({ id: 'i_grave', kind: 'grave', x: 54, y: 20, level: 0, radius: 1.5, buildingId: null, refId: null, durationMs: 1000 });
  map.interactables.push({ id: 'i_notice', kind: 'read_notice', x: 28, y: 16, level: 0, radius: 1.5, buildingId: null, refId: null, durationMs: 0 });
  map.interactables.push({ id: 'i_well', kind: 'water', x: 24, y: 22, level: 0, radius: 1.5, buildingId: null, refId: null, durationMs: 500 });
  for (const [i, x] of [6, 52].entries()) map.lights.push({ id: `l_street_${i}`, x, y: 28, level: 0, z: 3, radius: 4, color: 0xffcc88, flicker: 0.1, buildingId: null });
  map.lights.push({ id: 'l_plaza', x: 28, y: 22, level: 0, z: 3, radius: 6, color: 0xffcc88, flicker: 0.3, buildingId: null });
  return map;
}
function ring(n: number, r: number): Vec2[] {
  return Array.from({ length: n }, (_, i) => ({ x: 28 + Math.cos((i / n) * Math.PI * 2) * r, y: 22 + Math.sin((i / n) * Math.PI * 2) * r }));
}

let shared: World | null = null;
/** The world is immutable, so every test can share one. */
export const fixtureWorld = (): World => (shared ??= createWorld(fixtureMap()));

export const FAST = { preparation: 5, day: 40, night: 40, discussion: 10, defense: 5, voting: 10, resolution: 5 };

export interface TestMatch {
  engine: DeadwoodMatch;
  m: Match;
  /** By seat. */
  p: Player[];
  /** Runs the clock forward. */
  run(ms: number): void;
  /** Until the given phase begins (at most ten minutes). */
  until(phase: Match['phase']): void;
}

export const T0 = 1_800_000_000_000;

/** A match whose roles are exactly the given ones, seat by seat. Events are off and everyone knows their place. */
export function matchWith(roles: RoleId[], opts: { seed?: string; settings?: (s: MatchSettings) => void; world?: World } = {}): TestMatch {
  const settings = defaultSettings('story');
  settings.durations = { ...FAST };
  settings.events.frequency = 0;
  opts.settings?.(settings);
  const rng = new Rng(`looks-${opts.seed ?? 'test'}`);
  const engine = new DeadwoodMatch({
    id: 'm1', townSeed: 'public-town', secretSeed: opts.seed ?? 'SECRET-SEED', settings, now: T0,
    players: roles.map((_, i) => ({ id: `player-${i}`, name: `Nome${i}`, appearance: i % 2 === 0 ? { ...DEFAULT_APPEARANCE } : randomAppearance(rng) })),
  }, opts.world ?? fixtureWorld());
  const m = engine.state;
  m.players.forEach((p, i) => recast(m, p, roles[i] as RoleId));
  ensureHeirloom(m);
  engine.drain();
  let now = T0;
  const run = (ms: number): void => {
    const end = now + ms;
    while (now < end && !m.finished) {
      now = Math.min(end, now + 250);
      engine.tick(now);
    }
  };
  return {
    engine, m, p: m.players, run,
    until: (phase) => {
      for (let i = 0; i < 2400 && m.phase !== phase && !m.finished; i++) run(250);
      if (m.phase !== phase) throw new Error(`Never reached ${phase} (stuck at ${m.phase})`);
    },
  };
}

/** Replaces the dealt role; goals keep whatever the test sets afterwards. */
export function recast(m: Match, p: Player, id: RoleId): void {
  const role = ROLES_BY_ID[id];
  p.role = role;
  p.faction = role.faction;
  p.abilities = role.abilities.map(runtimeOf);
  p.goal = { targetId: null, progress: 0, goal: id === 'con_artist' || id === 'grave_robber' ? 2 : id === 'survivor' ? 3 : 1, done: false };
  void m;
}

/** Puts somebody somewhere, by decree. */
export function place(p: Player, x: number, y: number, level: 0 | 1 = 0): void {
  p.pos = { x, y, level };
  p.lastStep = { x, y };
}
/** Spreads everybody along the bottom of the map, far apart and out of each other's night sight. */
export function scatter(m: Match): void {
  m.players.forEach((p, i) => place(p, 2 + (i % 4) * 16, i < 4 ? 28.5 : i < 8 ? 42 : 14));
}
let n = 0;
export const nonce = (): string => `nonce-${++n}`;
export const use = (t: TestMatch, p: Player, abilityId: string, target: Record<string, string> = {}) =>
  t.engine.command(p.id, { type: 'ability', data: { nonce: nonce(), abilityId, target } });
export const touch = (t: TestMatch, p: Player, targetId: string) => t.engine.command(p.id, { type: 'interact', data: { nonce: nonce(), targetId } });
export const vote = (t: TestMatch, p: Player, targetId: string | null) => t.engine.command(p.id, { type: 'vote', data: { nonce: nonce(), targetId } });
export const accuse = (t: TestMatch, p: Player, targetId: string) => t.engine.command(p.id, { type: 'accuse', data: { nonce: nonce(), targetId } });
export const say = (t: TestMatch, p: Player, channel: 'near' | 'trial' | 'gang' | 'dead', text: string) =>
  t.engine.command(p.id, { type: 'chat', data: { nonce: nonce(), channel, text } });
/** Finishes the job of a mission that `touch` has started. */
export function finishJob(t: TestMatch, p: Player, targetId: string) {
  t.run(2600);
  return t.engine.command(p.id, { type: 'interact', data: { nonce: nonce(), targetId, option: 'done' } });
}
/** The town meets, and has read the paper. */
export function meet(t: TestMatch, read = true): void {
  if (t.m.phase === 'PREPARATION') t.until('DAY');
  callMeeting(t.m, { kind: 'bell', by: t.p[0]!.id });
  if (read) t.run(GATHERING_MS + 100);
}
/** As if everybody had waited long enough. */
export const rested = (t: TestMatch): void => t.p.forEach((p) => p.abilities.forEach((a) => (a.readyAt = 0)));
/** Past dusk, when it is as dark as it gets. */
export function midnight(t: TestMatch): void {
  t.until('NIGHT');
  t.run(9000);
}
