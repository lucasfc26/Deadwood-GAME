import type { CrisisState } from '@deadwood/protocol';
import type { ContentKey } from '@deadwood/game-data';
import type { CrisisKind, InteractKind, Interactable, SabotageId, Vec2, WorldPos } from '@deadwood/shared';
import { audit, buildingName, clockAt, cue, dist, isRoaming, living, msg, newId, notify, pay, placeNameAt, record, round2 } from './core.js';
import { distanceToPlace } from './abilities.js';
import { kill } from './bodies.js';
import { fail } from './errors.js';
import { dropClue, makeEvidence } from './evidence.js';
import type { Crisis, CrisisSiteRec, GameMsg, Match, Player } from './state.js';
import { setTrap, trapBlocked } from './traps.js';

/**
 * What the gang does to the town as a whole. A crisis has a clock and places where it can be dealt with; a fire or a leak
 * that nobody deals with is the end of the town. Data (which ones, how often, how long) comes from the settings.
 */

/** From lighting the fuse to the first smoke: time to walk away. */
const FUSE_MS = 5000;
const ARSON_REACH = 5;
/** Between the first gust and the storm itself. */
const STORM_WARNING_MS = 18000;
/** Seconds in the open before the cold wins. It leaves twice as fast indoors. */
const FREEZING_AFTER = 5;
const FROZEN_AFTER = 14;
/** The valves of a leak must all be held at once for this long. */
const HOLD_MS = 1500;
/** Fewer people than this and one pair of hands per valve is enough, one valve after the other. */
const TEAM_FROM = 5;
export const BUCKET_MS = 45000;
const HELP_DOLLARS = 2;
/** The town cannot be told to meet while it is burning. */
const CRITICAL: ReadonlySet<CrisisKind> = new Set(['fire', 'storm', 'leak']);

export const isCritical = (m: Match): boolean => m.crisis !== null && CRITICAL.has(m.crisis.kind);

// ------------------------------------------------------------------ starting one

function burnable(m: Match, p: Player): string | null {
  if (p.pos.level !== 0) return null;
  let best: string | null = null;
  let near = ARSON_REACH;
  for (const b of m.map.buildings) {
    // The court must stand: without it there would be nowhere to meet.
    if (b.kind === 'sheriff_office' || b.kind === 'cemetery') continue;
    const d = distanceToPlace(m, p, b.id);
    if (d < near) {
      near = d;
      best = b.id;
    }
  }
  return best;
}

export function sabotageBlocked(m: Match, p: Player, id: SabotageId): GameMsg | null {
  if (!p.alive) return msg('error.dead');
  if (!isRoaming(m)) return msg('error.not_now');
  if (p.detainedUntil > m.now || p.trappedUntil > m.now) return msg('error.detained');
  if (id === 'trap') return trapBlocked(m, p);
  if (m.crisis || m.fuse) return msg('error.crisis_already');
  if (id === 'lights' && m.phase !== 'NIGHT') return msg('error.only_night');
  if (id === 'fire' && !burnable(m, p)) return msg('error.nothing_to_burn');
  return null;
}
export const sabotageReadyAt = (m: Match, p: Player, id: SabotageId): number => (id === 'trap' ? p.trapReadyAt : m.sabotageReadyAt);

export function sabotage(m: Match, p: Player, id: SabotageId): void {
  if (p.faction !== 'GANG' || !m.settings.sabotage.enabled.includes(id)) return fail('error.no_ability');
  if (p.frozen) return fail('error.not_now');
  const blocked = sabotageBlocked(m, p, id);
  if (blocked) return fail(blocked.key, blocked.params);
  const ready = sabotageReadyAt(m, p, id);
  if (ready > m.now) return fail('error.cooldown', { seconds: Math.ceil((ready - m.now) / 1000) });
  audit(m, 'sabotage', p.id, null, { kind: id });
  if (id === 'trap') return setTrap(m, p);
  if (id !== 'fire') return begin(m, id, p, []);
  const buildingId = burnable(m, p) as string;
  m.fuse = { buildingId, by: p.id, at: m.now + FUSE_MS };
  p.gesture = { anim: 'suspicious', until: m.now + 1200 };
  p.selfDirty = true;
  const place = buildingName(m, buildingId);
  // Whoever sneaks around with lamp oil spills some.
  dropClue(m, makeEvidence(m, 'scene_fuel', p.pos, { subject: p, placeName: place }), [p.id], 1);
  record(m, 3, msg('timeline.arson', { name: p.name, place }), [p.id], p.pos);
  notify(m, p, 'good', msg('notify.fuse_lit', { place, seconds: FUSE_MS / 1000 }), { private: true, icon: 'fire' });
}

const site = (m: Match, kind: InteractKind, at: Vec2, need: number, durationMs: number, radius: number): CrisisSiteRec => {
  const pos: WorldPos = { x: round2(at.x), y: round2(at.y), level: 0 };
  return { item: { id: newId(m, 's'), kind, ...pos, radius, buildingId: null, refId: null, durationMs }, placeName: placeNameAt(m, pos), done: 0, need };
};

/** Just outside the front door, where people can throw water at the house. */
function doorstep(m: Match, buildingId: string): Vec2 {
  const door = m.map.doors.find((d) => d.buildingId === buildingId && d.kind === 'main') ?? m.map.doors.find((d) => d.buildingId === buildingId);
  const b = m.map.buildings.find((x) => x.id === buildingId);
  if (!door) return b ? { x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h + 1 } : m.map.plaza;
  const sides = door.side === 'N' ? [-1.1, 1.1].map((k) => ({ x: door.x + 0.5, y: door.y + k })) : [-1.1, 1.1].map((k) => ({ x: door.x + k, y: door.y + 0.5 }));
  return m.world.nearestFree({ ...(sides.find((s) => m.world.buildingAt({ ...s, level: 0 }) !== buildingId) as Vec2), level: 0 });
}
const fireSite = (m: Match, buildingId: string, need: number): CrisisSiteRec => ({ ...site(m, 'douse', doorstep(m, buildingId), need, 600, 2.4), placeName: buildingName(m, buildingId) });

const far = (from: Vec2, list: readonly Vec2[]): Vec2 | undefined => [...list].sort((a, b) => dist(b, from) - dist(a, from))[0];

function sitesOf(m: Match, kind: CrisisKind, buildings: string[]): CrisisSiteRec[] {
  const people = living(m).length;
  if (kind === 'fire') return [fireSite(m, buildings[0] as string, Math.min(7, Math.max(2, Math.round(people * 0.6))))];
  if (kind === 'leak') {
    const springs = m.map.interactables.filter((i) => i.kind === 'water');
    const tank = m.map.props.find((p) => p.kind === 'water_tower');
    const valve = springs.find((i) => i.refId === tank?.id) ?? springs[0] ?? m.map.plaza;
    // The live wire is at the telegraph, wherever the station is; another water point if they are neighbours.
    const station = m.map.buildings.find((b) => b.kind === 'station');
    const telegraph = station ? doorstep(m, station.id) : m.map.plaza;
    const wire = dist(telegraph, valve) > 8 ? telegraph : m.world.nearestFree({ ...(far(valve, m.map.spawns) ?? m.map.plaza), level: 0 });
    return [site(m, 'valve', valve, 1, 0, 2), site(m, 'wire', wire, 1, 0, 2)];
  }
  if (kind === 'lights') {
    const lamps = m.rng.events.shuffle(m.map.lights.filter((l) => l.buildingId === null && l.level === 0));
    const picked: Vec2[] = [];
    // One corner of the town after the other, never three lamps in a row.
    for (const apart of [16, 8, 0]) for (const l of lamps) if (picked.length < 3 && picked.every((q) => q !== l && dist(q, l) >= apart)) picked.push(l);
    return picked.map((l) => site(m, 'relight', l, 1, 2000, 1.9));
  }
  return [];
}

function begin(m: Match, kind: CrisisKind, by: Player, buildings: string[]): void {
  const span = m.settings.sabotage.seconds * 1000;
  const c: Crisis = {
    id: newId(m, 'x'), kind, by: by.id, clock: clockAt(m), startedAt: m.now, strikesAt: m.now + (kind === 'storm' ? STORM_WARNING_MS : 0),
    endsAt: m.now + (kind === 'storm' ? STORM_WARNING_MS + span * 0.5 : span), buildings, sites: sitesOf(m, kind, buildings),
    heldSince: null, helpers: new Set(), weather: m.weather, spread: false,
  };
  m.crisis = c;
  if (kind === 'storm') m.weather = 'snow';
  const place = c.sites[0]?.placeName ?? m.map.lore.townName;
  cue(m, kind === 'leak' ? 'splash' : kind === 'storm' ? 'thunder' : kind === 'lights' ? 'glass' : 'smoke', c.sites[0] ? at(c.sites[0].item) : { ...m.map.plaza, level: 0 }, 90, { floor: 0.4 });
  notify(m, m.players, 'event', msg(`crisis.${kind}.start`, { place }), { icon: ICON[kind] });
  record(m, 3, msg(`timeline.crisis_${kind}`, { name: by.name, place }), [by.id], c.sites[0]?.item ?? m.map.plaza);
  audit(m, 'crisis_start', by.id, null, { kind });
  m.phaseDirty = true;
}
const ICON: Record<CrisisKind, string> = { fire: 'fire', storm: 'snow', leak: 'drop', lights: 'lamp_off' };
const at = (i: Interactable): WorldPos => ({ x: i.x, y: i.y, level: i.level });

// ------------------------------------------------------------------ dealing with it

export const siteOf = (m: Match, id: string): CrisisSiteRec | undefined => m.crisis?.sites.find((s) => s.item.id === id);

/** Valves and wires are held for as long as it takes. */
export const isHeld = (kind: InteractKind): boolean => kind === 'valve' || kind === 'wire';

export function siteBlocked(m: Match, p: Player, item: Interactable): ContentKey | null {
  const s = siteOf(m, item.id);
  if (!s || s.done >= s.need) return 'error.crisis_solved';
  return item.kind === 'douse' && p.carrying?.item !== 'bucket' ? 'error.no_bucket' : null;
}

function help(m: Match, p: Player): void {
  if (!m.crisis || m.crisis.helpers.has(p.id)) return;
  m.crisis.helpers.add(p.id);
  pay(p, HELP_DOLLARS);
}

export function workSite(m: Match, p: Player, item: Interactable): void {
  const c = m.crisis;
  const s = siteOf(m, item.id);
  if (!c || !s || s.done >= s.need) return;
  if (item.kind === 'douse') {
    p.carrying = null;
    cue(m, 'splash', at(item), 12);
  }
  s.done++;
  help(m, p);
  m.phaseDirty = true;
  if (c.sites.every((x) => x.done >= x.need)) endCrisis(m, 'solved');
}

const holders = (m: Match, item: Interactable): Player[] => living(m).filter((p) => p.interacting?.item.id === item.id);

function stepLeak(m: Match, c: Crisis): void {
  const held = c.sites.map((s) => holders(m, s.item));
  const team = living(m).length >= TEAM_FROM;
  if (!team) {
    c.sites.forEach((s, i) => {
      const by = held[i]?.find((p) => m.now - (p.interacting?.startedAt ?? m.now) >= HOLD_MS * 2);
      if (!by || s.done >= s.need) return;
      by.interacting = null;
      workSite(m, by, s.item);
    });
    return;
  }
  if (!held.every((h) => h.length > 0)) {
    c.heldSince = null;
    return;
  }
  c.heldSince ??= m.now;
  if (m.now - c.heldSince < HOLD_MS) return;
  for (const p of held.flat()) help(m, p);
  for (const s of c.sites) s.done = s.need;
  endCrisis(m, 'solved');
}

function spreadFire(m: Match, c: Crisis): void {
  c.spread = true;
  const first = m.map.buildings.find((b) => b.id === c.buildings[0]);
  if (!first) return;
  const middle = (b: typeof first): Vec2 => ({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2 });
  const next = m.map.buildings.filter((b) => b !== first && b.kind !== 'sheriff_office' && b.kind !== 'cemetery').sort((a, b) => dist(middle(a), middle(first)) - dist(middle(b), middle(first)))[0];
  if (!next) return;
  c.buildings.push(next.id);
  c.sites.push(fireSite(m, next.id, 2));
  notify(m, m.players, 'event', msg('crisis.fire.spread', { place: next.name }), { icon: ICON.fire });
  m.phaseDirty = true;
}

/** Once a second: whoever is caught in the open. */
function freeze(m: Match, c: Crisis): void {
  for (const p of living(m)) {
    if (m.world.isIndoors(p.pos)) p.chill = Math.max(0, p.chill - 2);
    else p.chill++;
    if (p.chill === 1 || p.chill === FREEZING_AFTER || p.chill === 0) p.selfDirty = true;
    if (p.chill === FREEZING_AFTER) notify(m, p, 'bad', msg('notify.freezing', { seconds: FROZEN_AFTER - FREEZING_AFTER }), { private: true, icon: ICON.storm });
    if (p.chill < FROZEN_AFTER) continue;
    record(m, 3, msg('timeline.kill_storm', { name: m.byId.get(c.by)?.name ?? '', target: p.name }), [p.id, c.by], p.pos);
    kill(m, p, 'storm', null);
  }
}
export const isFreezing = (m: Match, p: Player): boolean => m.crisis?.kind === 'storm' && p.chill > 0;
export const freezesAt = (m: Match, p: Player): number => m.now + (FROZEN_AFTER - p.chill) * 1000;

/** Every tick. */
export function stepCrisis(m: Match): void {
  if (m.fuse && m.now >= m.fuse.at) {
    const { buildingId, by } = m.fuse;
    m.fuse = null;
    const arsonist = m.byId.get(by);
    if (arsonist && !m.crisis) begin(m, 'fire', arsonist, [buildingId]);
  }
  const c = m.crisis;
  if (!c) return;
  if (c.kind === 'leak') stepLeak(m, c);
  if (m.crisis !== c) return;
  if (c.kind === 'fire' && !c.spread && m.now - c.startedAt > (c.endsAt - c.startedAt) * 0.45) spreadFire(m, c);
  if (c.kind === 'storm' && m.now >= c.strikesAt && m.tickNo % 20 === 0) freeze(m, c);
  if (m.now < c.endsAt) return;
  if (c.kind === 'storm') endCrisis(m, 'over');
  else if (c.kind === 'lights') endCrisis(m, 'over');
  else ruin(m, c);
}

function ruin(m: Match, c: Crisis): void {
  cue(m, c.kind === 'leak' ? 'explosion' : 'smoke', c.sites[0] ? at(c.sites[0].item) : { ...m.map.plaza, level: 0 }, 200, { floor: 0.9 });
  m.ruined = true;
  // The crisis stays on screen while the curtain falls.
  m.winners = { factions: ['GANG'], reason: msg(c.kind === 'leak' ? 'victory.explosion' : 'victory.fire') };
  m.curtainAt = m.now + 4000;
  c.endsAt = Infinity;
  audit(m, 'ruined', c.by, null, { kind: c.kind });
}

/** 'meeting': the whole town came running, and dealt with it on the way. */
export function endCrisis(m: Match, how: 'solved' | 'over' | 'meeting'): void {
  m.fuse = null;
  const c = m.crisis;
  if (!c) return;
  m.crisis = null;
  for (const p of m.players) {
    p.chill = 0;
    if (p.carrying?.item === 'bucket') p.carrying = null;
    if (p.interacting && c.sites.some((s) => s.item.id === p.interacting?.item.id)) p.interacting = null;
    p.selfDirty = true;
  }
  if (c.kind === 'storm') m.weather = c.weather;
  m.sabotageReadyAt = m.now + m.settings.sabotage.cooldown * 1000;
  const helpers = [...c.helpers].map((id) => m.byId.get(id)?.name ?? '');
  m.news.crises.push({ kind: c.kind, clock: c.clock, placeName: c.sites[0]?.placeName ?? m.map.lore.townName, helpers });
  if (how !== 'meeting') notify(m, m.players, 'event', msg(how === 'solved' ? `crisis.${c.kind as 'fire'}.solved` : `crisis.${c.kind as 'storm'}.over`), { icon: ICON[c.kind] });
  audit(m, 'crisis_end', null, null, { kind: c.kind, how, helpers: [...c.helpers] });
  m.phaseDirty = true;
}

export function crisisState(m: Match): CrisisState | null {
  const c = m.crisis;
  if (!c) return null;
  return {
    id: c.id, kind: c.kind, startedAt: c.startedAt, endsAt: Number.isFinite(c.endsAt) ? c.endsAt : m.now, strikesAt: c.strikesAt, buildings: [...c.buildings],
    sites: c.sites.map((s) => ({ item: s.item, placeName: s.placeName, done: s.done, need: s.need, held: isHeld(s.item.kind) ? holders(m, s.item).length : 0 })),
  };
}
