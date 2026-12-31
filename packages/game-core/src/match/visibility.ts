import type { ActorView, BodyView, FootprintView, Snapshot, TrapView } from '@deadwood/protocol';
import { SIM, type AnimId, type InteractKind, type WorldPos } from '@deadwood/shared';
import { dist, round2 } from './core.js';
import { isResting } from './places.js';
import type { Body, Match, Player } from './state.js';

/**
 * Per-viewer filtering: the security core. Whatever a living player may not perceive is simply absent from what is
 * sent to them. Every other module that needs "did X notice Y?" asks here too, so witnesses and screens agree.
 */

export type Seen = 'clear' | 'silhouette';

const isNight = (m: Match): boolean => m.phase === 'NIGHT';
/** Dusk and daybreak take this long. */
const TWILIGHT_MS = 8000;
/** 0 in full daylight, 1 in the dead of night. */
function darkness(m: Match): number {
  const f = Math.min(1, (m.now - m.phaseStartedAt) / TWILIGHT_MS);
  return isNight(m) ? f : m.phase === 'DAY' && m.round > 1 ? 1 - f : 0;
}
/** The trial is held face to face: no fog, no wall and no furniture hides a participant. */
export const isTrial = (m: Match): boolean => m.phase === 'DISCUSSION' || m.phase === 'VOTING' || m.phase === 'RESOLUTION';

const LEAST_SIGHT = 3;
/** Snow blinds everybody; without lamps, only those who planned it know their way. */
function crisisSight(m: Match, p: Player): number {
  const c = m.crisis;
  if (c?.kind === 'storm' && m.now >= c.strikesAt) return 0.6;
  return c?.kind === 'lights' && p.faction !== 'GANG' ? 0.5 : 1;
}

export function sightOf(m: Match, p: Player): number {
  if (!p.alive && m.settings.rules.ghosts) return SIM.DAY_SIGHT;
  const night = SIM.NIGHT_SIGHT + ((p.items.get('lantern') ?? 0) > 0 ? 2 : 0);
  const base = SIM.DAY_SIGHT + (night - SIM.DAY_SIGHT) * darkness(m);
  return Math.max(LEAST_SIGHT, base * m.sightFactor * crisisSight(m, p));
}

/** Bright enough to notice small things on the ground. */
export const visibleSpot = (m: Match, pos: WorldPos): boolean => !isNight(m) || m.world.lightAt(pos, m.darkBuildings) > 0.25;

/** Down among the houses one sees past a barrel or a cart; only from above do they cast a blind spot. */
const overThings = (m: Match, a: WorldPos, b: WorldPos): boolean => m.glances !== null && a.level === b.level && m.world.wallsBetween(a, b, m.doorOpen) === 0;

/** Line of sight between two players, memoised for the tick because it is asked in both directions. */
function sees(m: Match, a: Player, b: Player): boolean {
  const key = a.seat < b.seat ? a.seat * 16 + b.seat : b.seat * 16 + a.seat;
  let v = m.losCache.get(key);
  if (v === undefined) {
    v = m.world.lineOfSight(a.pos, b.pos, m.doorOpen) || overThings(m, a.pos, b.pos);
    m.losCache.set(key, v);
  }
  return v;
}

/** How a living viewer perceives another living player right now. */
export function perceive(m: Match, viewer: Player, other: Player): Seen | null {
  if (viewer === other || !other.alive) return null;
  if (isTrial(m)) return 'clear';
  const d = dist(viewer.pos, other.pos);
  if (viewer.pos.level !== other.pos.level) return null;
  if (viewer.tailing?.target === other.id && d <= viewer.tailing.radius) return 'clear';
  if (other.hidden && d > 1.3) return null;
  const sight = sightOf(m, viewer);
  if (!isNight(m)) return d <= sight && sees(m, viewer, other) ? 'clear' : null;
  const shape = Math.max(sight, SIM.NIGHT_SILHOUETTE * m.sightFactor * crisisSight(m, viewer));
  if (d > shape || !sees(m, viewer, other)) return null;
  if (d <= sight) return 'clear';
  // Lamplight gives faces back: fully lit people are recognised as far as shapes are.
  return d <= sight + (shape - sight) * m.world.lightAt(other.pos, m.darkBuildings) ? 'clear' : 'silhouette';
}

/**
 * What a screen shows. In first and third person nobody vanishes in plain view: whoever the rules above do not let one
 * recognise, for being too far, is still there, clear in daylight and as a mere shape in the dark or in bad weather.
 */
export function shown(m: Match, viewer: Player, other: Player): Seen | null {
  const near = perceive(m, viewer, other);
  if (near || !m.glances || viewer === other || !other.alive || other.hidden) return near;
  if (!m.glances.sees(viewer.id, other.id, viewer.pos, other.pos, m.now)) return null;
  if (dist(viewer.pos, other.pos) <= sightOf(m, viewer)) return 'clear';
  return darkness(m) === 0 && m.sightFactor * crisisSight(m, viewer) >= 1 ? 'clear' : 'silhouette';
}

/** Opaque id of a shape: stable for one viewer during one night, meaningless to anybody else and ever after. */
export function shapeId(m: Match, viewer: Player, other: Player): string {
  const key = `${viewer.id}|${other.id}`;
  let id = m.shapeIds.get(key);
  if (!id) {
    id = `shape_${Math.floor(m.rng.misc.next() * 0x7fffffff).toString(36)}${Math.floor(m.rng.misc.next() * 1296).toString(36)}`;
    m.shapeIds.set(key, id);
  }
  return id;
}

/** Finds who a client means, but only among those it can see: guessing ids of unseen people must teach nothing. */
export function resolveSeen(m: Match, viewer: Player, id: string): { player: Player; seen: Seen } | null {
  for (const p of m.players) {
    if (p === viewer || !p.alive) continue;
    const seen = shown(m, viewer, p);
    if (seen === 'clear' && p.id === id) return { player: p, seen };
    if (seen === 'silhouette' && m.shapeIds.get(`${viewer.id}|${p.id}`) === id) return { player: p, seen };
  }
  return null;
}

const INTERACT_ANIM: Partial<Record<InteractKind, AnimId>> = {
  door: 'open_door', window: 'open_door', stairs: 'walk', sit: 'sit', documents: 'inspect', archive: 'inspect', wanted_board: 'inspect',
  read_notice: 'inspect', grave: 'inspect', ticket: 'talk', mailbox: 'open_door', untrap: 'inspect',
};
export function animOf(m: Match, p: Player): AnimId {
  if (!p.alive) return p.interacting ? 'interact' : 'idle';
  if (p.vault) return 'vault';
  if (p.gesture && p.gesture.until > m.now) return p.gesture.anim;
  if (p.casting) return p.casting.ability.def.anim;
  if (p.interacting?.item.kind === 'pray') return isResting(p) ? 'sit' : 'inspect';
  if (p.interacting) return INTERACT_ANIM[p.interacting.item.kind] ?? 'interact';
  if (p.carriedBody) return 'carry';
  if (p.moving) return 'walk';
  return p.sitting ? 'sit' : 'idle';
}

export function bodyVisible(m: Match, viewer: Player, body: Body): 'known' | 'unknown' | null {
  if (body.stage === 'gone' || body.stashedIn || body.carriedBy || body.pos.level !== viewer.pos.level) return null;
  const d = dist(viewer.pos, body.pos);
  const far = m.glances !== null && darkness(m) === 0 && m.sightFactor * crisisSight(m, viewer) >= 1;
  const sight = sightOf(m, viewer);
  const lit = !isNight(m) || m.world.lightAt(body.pos, m.darkBuildings) > 0.3;
  if (!far && d > (lit && isNight(m) ? Math.max(sight, SIM.NIGHT_SILHOUETTE * m.sightFactor) : sight)) return null;
  if (!m.world.lineOfSight(viewer.pos, body.pos, m.doorOpen) && !overThings(m, viewer.pos, body.pos)) return null;
  return d <= 3.2 || (lit && d <= sight * 0.6) || body.finders.has(viewer.id) ? 'known' : 'unknown';
}

const inHand = (m: Match, p: Player): string | undefined => (!p.alive ? undefined : p.carriedBody ? 'body' : p.carrying && p.carrying.until > m.now ? p.carrying.item : undefined);
function actorView(m: Match, p: Player, id: string, seen: ActorView['seen']): ActorView {
  const carrying = inHand(m, p);
  // Others see the body, which rests on the seat or in the hideout.
  const rest = isResting(p) ? p.rest : null;
  const at = rest ?? { x: p.pos.x, y: p.pos.y, facing: p.facing };
  return {
    id, x: round2(at.x), y: round2(at.y), level: p.pos.level, facing: at.facing, anim: animOf(m, p), seen,
    ...(carrying ? { carrying } : {}), ...(rest ? { rest: rest.kind } : {}), ...(p.vault ? { vault: p.vault } : {}),
  };
}

export function buildSnapshot(m: Match, v: Player): Snapshot {
  const ghost = !v.alive && m.settings.rules.ghosts;
  const actors: ActorView[] = [];
  for (const p of m.players) {
    if (p === v || p.left) continue;
    if (ghost) actors.push(actorView(m, p, p.id, p.alive ? 'clear' : 'ghost'));
    else if (p.alive) {
      const seen = shown(m, v, p);
      if (seen === 'clear') actors.push(actorView(m, p, p.id, 'clear'));
      else if (seen === 'silhouette') actors.push(actorView(m, p, shapeId(m, v, p), 'silhouette'));
    }
  }
  // Never in seat order: the position of a silhouette in the list would tell whose it is.
  actors.sort((a, b) => (a.id < b.id ? -1 : 1));
  const bodies: BodyView[] = [];
  for (const b of m.bodies) {
    if (ghost) {
      if (b.stage !== 'gone' && !b.carriedBy) bodies.push({ id: b.id, playerId: b.playerId, x: round2(b.pos.x), y: round2(b.pos.y), level: b.pos.level });
      continue;
    }
    const known = bodyVisible(m, v, b);
    if (known) bodies.push({ id: b.id, playerId: known === 'known' ? b.playerId : null, x: round2(b.pos.x), y: round2(b.pos.y), level: b.pos.level });
  }
  const sight = sightOf(m, v);
  // Doors and tracks change slowly; spreading the work over ticks keeps twelve viewers cheap.
  if ((m.tickNo + v.seat) % 4 === 0 || v.losAt === 0) {
    v.losAt = m.tickNo + 1;
    v.doorsSeen = ghost ? [...m.openDoors] : visibleDoors(m, v, m.glances ? Infinity : sight);
  }
  // What has no end of its own (a job, a valve) shows elsewhere; Infinity would not survive the trip either.
  const busyUntil = Math.max(v.casting?.endsAt ?? 0, v.interacting && Number.isFinite(v.interacting.endsAt) ? v.interacting.endsAt : 0);
  const holding = inHand(m, v);
  const snap: Snapshot = {
    tick: m.tickNo, t: m.now, ack: v.input.seq,
    you: { x: round2(v.pos.x), y: round2(v.pos.y), level: v.pos.level, facing: v.facing, anim: animOf(m, v), frozen: v.frozen || v.vault !== null || v.trappedUntil > m.now || (!v.alive && !ghost), busyUntil, ...(v.rest && isResting(v) ? { rest: { ...v.rest, x: round2(v.rest.x), y: round2(v.rest.y) } } : {}), ...(holding ? { carrying: holding } : {}), ...(v.vault ? { vault: v.vault } : {}) },
    actors, bodies, openDoors: v.doorsSeen, sight: round2(sight),
  };
  const traps = visibleTraps(m, v, ghost, sight);
  if (traps.length > 0) snap.traps = traps;
  if ((m.tickNo + v.seat) % 10 === 0) snap.footprints = visibleFootprints(m, v, ghost ? 12 : Math.min(sight, 12));
  return snap;
}

/** How close one must be to notice a snare in the dust. */
const TRAP_NOTICED = 2;
export const ownTrap = (m: Match, p: Player, by: string): boolean =>
  by === p.id || (p.faction === 'GANG' && m.settings.rules.gangKnowsAllies);
function visibleTraps(m: Match, v: Player, ghost: boolean, sight: number): TrapView[] {
  return m.traps.flatMap((t) => {
    const yours = ownTrap(m, v, t.by);
    const near = t.pos.level === v.pos.level && dist(t.pos, v.pos) <= (t.victim ? sight : TRAP_NOTICED);
    const seen = ghost || yours || (near && m.world.lineOfSight(v.pos, t.pos, m.doorOpen));
    return seen ? [{ id: t.id, x: round2(t.pos.x), y: round2(t.pos.y), level: t.pos.level, yours, sprung: t.victim !== null }] : [];
  });
}

function visibleDoors(m: Match, v: Player, sight: number): string[] {
  const out: string[] = [];
  for (const id of m.openDoors) {
    const door = m.doors.get(id);
    if (!door || door.level !== v.pos.level) continue;
    const mid = door.side === 'N' ? { x: door.x + 0.5, y: door.y } : { x: door.x, y: door.y + 0.5 };
    const d = dist(v.pos, mid);
    if (d > sight + 1) continue;
    // Adjacent doors are always reported: prediction collides with them even when seen edge-on.
    if (d > 2.5) {
      const o = door.side === 'N' ? { x: 0, y: 0.35 } : { x: 0.35, y: 0 };
      const from = v.pos;
      const level = door.level;
      if (
        !m.world.lineOfSight(from, { x: mid.x + o.x, y: mid.y + o.y, level }, m.doorOpen) &&
        !m.world.lineOfSight(from, { x: mid.x - o.x, y: mid.y - o.y, level }, m.doorOpen)
      ) continue;
    }
    out.push(id);
  }
  return out;
}

function visibleFootprints(m: Match, v: Player, radius: number): FootprintView[] {
  // Trackers read marks that everybody else would call sand.
  const threshold = v.role.tags.includes('tracker') || !v.alive ? 0.04 : 0.45;
  const out: FootprintView[] = [];
  for (let i = m.footprints.length - 1; i >= 0 && out.length < 60; i--) {
    const f = m.footprints[i]!;
    if (f.level !== v.pos.level) continue;
    const dx = f.x - v.pos.x;
    const dy = f.y - v.pos.y;
    if (dx * dx + dy * dy > radius * radius) continue;
    const fresh = 1 - (m.now - f.bornAt) / f.life;
    if (fresh < threshold) continue;
    if (v.alive && !m.world.lineOfSight(v.pos, { x: f.x, y: f.y, level: f.level }, m.doorOpen)) continue;
    out.push({ id: f.id, x: round2(f.x), y: round2(f.y), level: f.level, facing: f.facing, fresh: round2(fresh), sole: f.sole });
  }
  return out;
}
