import { TERRAINS, type Terrain, type WorldPos } from '@deadwood/shared';
import { clockAt, dist, living, msg, placeNameAt } from './core.js';
import type { Conspicuous } from './effects/types.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import type { Match, PlaceLogEntry, Player } from './state.js';
import { perceive } from './visibility.js';

/** Everything people leave behind without meaning to: tracks, comings and goings, and witnesses. */

const STRIDE = 0.85;
const MAX_FOOTPRINTS = 1200;
/** How long a print lasts on each ground, in ms. Absent = leaves none. */
const TRACK_LIFE: Partial<Record<Terrain, number>> = { sand: 80000, dirt: 65000, mud: 140000, grass: 28000, gravel: 14000, road: 45000 };
const WEATHER_LIFE = { clear: 1, windy: 0.6, dusty: 0.5, rain: 0.55, snow: 0.2 } as const;

export function leaveFootprint(m: Match, p: Player): void {
  if (dist(p.pos, p.lastStep) < STRIDE) return;
  p.lastStep = { x: p.pos.x, y: p.pos.y };
  if (p.pos.level !== 0 || m.world.isIndoors(p.pos)) return;
  const terrain = TERRAINS[m.map.terrain[Math.floor(p.pos.y) * m.map.width + Math.floor(p.pos.x)] ?? 0] ?? 'sand';
  const base = TRACK_LIFE[terrain];
  if (!base) return;
  const life = (base * (terrain === 'mud' && m.weather === 'rain' ? 1.3 : WEATHER_LIFE[m.weather])) / m.footprintDecay;
  m.footprints.push({
    id: (Math.imul(++m.footprintSeq, 0x9e3779b1) ^ m.printSalt) >>> 0, x: p.pos.x, y: p.pos.y, level: 0, facing: p.facing, sole: p.sole, bornAt: m.now, life, playerId: p.id,
  });
}
export function fadeFootprints(m: Match): void {
  m.footprints = m.footprints.filter((f) => m.now - f.bornAt < f.life).slice(-MAX_FOOTPRINTS);
}
/** A storm does not only shorten new tracks: it ages the ones already there. */
export function blurFootprints(m: Match, factor: number): void {
  for (const f of m.footprints) f.life /= factor;
}

export function trackPlaces(m: Match, p: Player): void {
  const building = m.world.buildingAt(p.pos);
  if (building === p.building) return;
  if (p.building) logPlace(m, p, p.building, 'out');
  if (building) logPlace(m, p, building, 'in');
  p.building = building;
}
function logPlace(m: Match, p: Player, buildingId: string, dir: 'in' | 'out'): void {
  // Being herded to the trial is nobody's alibi.
  if (p.frozen || !p.alive) return;
  m.placeLog.push({ buildingId, playerId: p.id, dir, t: m.now - m.start, round: m.round, phase: m.phase, clock: clockAt(m) });
}
/** Entries of a building since a moment, without the same person twice in a row at the door. */
export function visitsTo(m: Match, buildingId: string | null, since: number): PlaceLogEntry[] {
  return m.placeLog.filter((e) => (buildingId === null || e.buildingId === buildingId) && e.t >= since);
}

/**
 * A deed raises suspicion in readings of behaviour, and whoever perceives it becomes a witness. What they learn
 * depends on how well they saw it: a name, a shape, or only a noise.
 */
export function commit(m: Match, actor: Player, what: Conspicuous, pos: WorldPos, opts: { hearing?: number; target?: Player | null } = {}): void {
  const { act, weight, radius = Infinity, chance = 1, targetBlind = false } = what;
  const hearing = opts.hearing ?? 0;
  m.deeds.push({ playerId: actor.id, weight, round: m.round, t: m.now - m.start });
  for (const w of living(m)) {
    if (w === actor || w.frozen || w.witnessed >= 4) continue;
    if (actor.faction === 'GANG' && w.faction === 'GANG' && m.settings.rules.gangKnowsAllies) continue;
    if (targetBlind && w === opts.target) continue;
    const seen = dist(w.pos, pos) <= radius && m.rng.evidence.chance(chance) ? perceive(m, w, actor) : null;
    if (seen) {
      w.witnessed++;
      const clear = seen === 'clear';
      const rec = makeEvidence(m, clear ? 'witness_clear' : 'witness_shape', pos, { subject: actor, params: { act: msg(act) } });
      giveEvidence(m, w, rec);
    } else if (hearing > 0) {
      const d = dist(w.pos, pos) + (w.pos.level === pos.level ? 0 : 4) + 2 * m.world.wallsBetween(w.pos, pos, m.doorOpen);
      if (d > hearing) continue;
      w.witnessed++;
      giveEvidence(m, w, makeEvidence(m, 'witness_noise', pos, { params: { place: placeNameAt(m, pos) } }));
    }
  }
}
