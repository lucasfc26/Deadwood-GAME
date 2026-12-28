import type { WorldPos } from '@deadwood/shared';
import { living } from './core.js';
import { makeEvidence } from './evidence.js';
import type { EvidenceRec, Match, Player } from './state.js';

/**
 * Hearsay built from what really happened, then bent. About two thirds point to something true, which is enough to be
 * worth collecting and not enough to be trusted.
 */
export function makeRumor(m: Match, listener: Player, pos: WorldPos): EvidenceRec | null {
  const r = m.rng.evidence;
  const people = living(m).filter((p) => p !== listener);
  if (people.length === 0) return null;
  const true_ = r.chance(0.66);
  const visits = m.placeLog.filter((e) => e.dir === 'in' && e.round >= m.round - 1 && e.playerId !== listener.id && m.byId.get(e.playerId)?.alive);
  if (visits.length > 0 && r.chance(0.7)) {
    const v = r.pick(visits);
    const who = true_ ? m.byId.get(v.playerId) : r.pick(people);
    const place = m.map.buildings.find((b) => b.id === v.buildingId)?.name ?? '';
    if (who) return makeEvidence(m, r.chance(0.6) ? 'rumor_visit' : 'rumor_shape', pos, { subject: who, params: { place, clock: v.clock } });
  }
  const guilty = people.filter((p) => m.deeds.some((d) => d.playerId === p.id && d.weight >= 0.2));
  return makeEvidence(m, 'rumor_shady', pos, { subject: true_ && guilty.length > 0 ? r.pick(guilty) : r.pick(people) });
}
