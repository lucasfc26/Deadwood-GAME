import type { ContentKey } from '@deadwood/game-data';
import type { PlayerId, RoleDef, WorldPos } from '@deadwood/shared';
import { ROLES } from '@deadwood/game-data';
import { audit, clockAt, cue, dist, living, msg, newId, notify, placeNameAt, record, shiftClock } from './core.js';
import { dropClue, giveEvidence, makeEvidence } from './evidence.js';
import type { Body, DeathCause, EvidenceRec, Match, Player } from './state.js';
import { ensureHeirloom } from './roster.js';
import { onDeathForGoals } from './goals.js';
import { bodyVisible } from './visibility.js';

export function cancelActivity(p: Player): void {
  p.casting = null;
  if (p.vault) p.pos = { ...p.vault.to };
  p.vault = null;
  if (p.interacting) p.selfDirty = true;
  p.interacting = null;
  p.sitting = false;
  p.hidden = false;
}

export function dropBody(m: Match, p: Player): Body | null {
  const body = p.carriedBody;
  if (!body) return null;
  body.carriedBy = null;
  body.pos = m.world.nearestFree({ ...p.pos });
  body.placeName = placeNameAt(m, body.pos);
  p.carriedBody = null;
  p.carrying = null;
  return body;
}

/** What an untrained eye can tell about the hour of a death: this many town minutes to either side. */
const GUESS_MIN = 40;

/** Puts somebody out of the match and updates everything that depends on who is alive. */
export function fell(m: Match, victim: Player, cause: DeathCause | 'prison', by: Player | null): void {
  cancelActivity(victim);
  dropBody(m, victim);
  victim.alive = false;
  victim.poison = null;
  victim.detainedUntil = 0;
  victim.trappedUntil = 0;
  victim.input = { ...victim.input, dx: 0, dy: 0 };
  victim.diedAt = { t: m.now - m.start, round: m.round, cause, by: by?.id ?? null };
  victim.selfDirty = true;
  audit(m, 'death', by?.id ?? null, victim.id, { cause, x: victim.pos.x, y: victim.pos.y });
  onDeathForGoals(m, victim, by);
  ensureHeirloom(m);
}

/** The only way to die. Leaves a body to be found. */
export function kill(m: Match, victim: Player, cause: DeathCause, by: Player | null, scene: { attackerPos?: WorldPos } = {}): Body {
  fell(m, victim, cause, by);
  const body: Body = {
    id: newId(m, 'b'), playerId: victim.id, pos: m.world.nearestFree({ ...victim.pos }), cause, round: m.round, t: m.now - m.start,
    clock: clockAt(m), placeName: placeNameAt(m, victim.pos), stage: 'scene', found: false, finders: new Set(), carriedBy: null, moved: false,
    stashedIn: null, clues: [], relicTaken: false, trades: tradesFor(m, victim.role),
  };
  m.bodies.push(body);
  m.news.deaths.push(body);
  if (by) leaveScene(m, body, by, cause, scene.attackerPos ?? by.pos);
  notify(m, victim, 'bad', msg(`notify.you_died_${cause}`), { private: true, icon: 'skull' });
  if (m.settings.rules.ghosts && victim.faction === 'TOWN' && victim.errands.some((e) => !e.done)) notify(m, victim, 'info', msg('notify.ghost_work'), { private: true, icon: 'parcel' });
  return body;
}

/** One true trade and one plausible lie, shuffled. */
function tradesFor(m: Match, real: RoleDef): [ContentKey, ContentKey] {
  const r = m.rng.evidence;
  const other = r.pick(ROLES.filter((x) => x.id !== real.id && x.faction !== real.faction));
  const pair: [ContentKey, ContentKey] = [`role.${real.id}.name`, `role.${other.id}.name`];
  return r.chance(0.5) ? pair : [pair[1], pair[0]];
}

/** Each weapon tells a different, partial story. Some of it lies around, some only a professional will read. */
function leaveScene(m: Match, body: Body, killer: Player, cause: DeathCause, killerPos: WorldPos): void {
  const r = m.rng.evidence;
  const make = (template: 'scene_cloth' | 'scene_sole' | 'scene_look', pos: WorldPos): EvidenceRec =>
    makeEvidence(m, template, pos, { subject: killer });
  if (cause === 'knife') {
    if (r.chance(0.45)) dropClue(m, make('scene_cloth', body.pos), [killer.id], 1.2);
    if (r.chance(0.35)) dropClue(m, makeEvidence(m, 'scene_blood', killerPos), [killer.id], 1.5);
    body.clues.push(...r.shuffle([make('scene_sole', body.pos), make('scene_look', body.pos), make('scene_cloth', body.pos)]).slice(0, 2));
  } else if (cause === 'gun') {
    dropClue(m, makeEvidence(m, 'scene_casing', killerPos), [killer.id], 0.5);
    body.clues.push(make(r.chance(0.5) ? 'scene_sole' : 'scene_look', killerPos));
  } else if (cause === 'poison') {
    body.clues.push(make(r.chance(0.5) ? 'scene_look' : 'scene_cloth', body.pos));
  }
}

export function discoverBodies(m: Match): void {
  for (const body of m.bodies) {
    if (body.stage !== 'scene' || body.carriedBy || body.stashedIn) continue;
    for (const p of living(m)) {
      if (body.finders.has(p.id) || p.frozen || m.byId.get(body.playerId)?.diedAt?.by === p.id) continue;
      if (dist(p.pos, body.pos) > 3.2 || bodyVisible(m, p, body) !== 'known') continue;
      findBody(m, p, body);
    }
  }
}
export function findBody(m: Match, p: Player, body: Body): void {
  if (body.finders.has(p.id)) return;
  const victim = m.byId.get(body.playerId);
  if (!victim) return;
  const first = body.finders.size === 0;
  body.finders.add(p.id);
  // An accomplice who stumbles on it keeps quiet, so the town still counts the victim as missing.
  if (p.faction !== 'GANG') body.found = true;
  notify(m, p, 'bad', msg('notify.body_found', { name: victim.name }), { private: true, icon: 'skull' });
  giveEvidence(m, p, makeEvidence(m, body.cause === 'poison' ? 'body_poison' : 'body', body.pos, {
    params: { victim: victim.name, cause: msg(`cause.${body.cause}`), ...deathWindow(body, GUESS_MIN) },
  }));
  if (!first) return;
  record(m, 2, msg('timeline.body_found', { name: p.name, victim: victim.name, place: body.placeName }), [p.id, victim.id], body.pos);
  if (p.faction !== 'GANG') cue(m, 'scream', body.pos, 16);
}

/** Around the hour of a death, without the exact minute being the middle of it. */
export function deathWindow(body: Body, minutes: number): { from: string; to: string } {
  const skew = ((body.t / 1000) % 7) / 7 - 0.5;
  return { from: shiftClock(body.clock, -minutes + skew * minutes), to: shiftClock(body.clock, minutes + skew * minutes) };
}

/** After a meeting the dead lie at the cemetery until the next one, then they are buried for good. */
export function advanceFunerals(m: Match): void {
  for (const b of m.bodies) {
    if (b.stage === 'wake') b.stage = 'gone';
    else if (b.stage === 'scene' && m.byId.get(b.playerId)?.publiclyDead) layAtCemetery(m, b);
  }
}
function layAtCemetery(m: Match, b: Body): void {
  const area = m.map.areas.find((a) => a.kind === 'cemetery') ?? m.map.buildings.find((x) => x.kind === 'cemetery')?.rect;
  b.stage = 'wake';
  b.found = true;
  b.stashedIn = null;
  if (b.carriedBy) {
    const carrier = m.byId.get(b.carriedBy);
    if (carrier) dropBody(m, carrier);
  }
  if (!area) return;
  const r = m.rng.misc;
  b.pos = m.world.nearestFree({ x: area.x + area.w * r.range(0.3, 0.7), y: area.y + area.h * r.range(0.3, 0.7), level: 0 });
  b.placeName = placeNameAt(m, b.pos);
}

export const bodyOf = (m: Match, id: PlayerId): Body | undefined => m.bodies.find((b) => b.playerId === id);
