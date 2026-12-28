import type { FactionId } from '@deadwood/shared';
import { living, msg } from './core.js';
import type { GameMsg, Match } from './state.js';

/**
 * Faction victories. Individual neutral goals are settled by goals.ts and add to whatever is decided here, so shared
 * wins are normal (a survivor may toast with either side).
 */
export function checkVictory(m: Match): { factions: FactionId[]; reason: GameMsg } | null {
  const alive = living(m);
  if (m.players.every((p) => p.left || !p.connected) && m.players.some((p) => p.left)) return { factions: [], reason: msg('victory.abandoned') };
  if (alive.length === 0) return { factions: [], reason: msg('victory.nobody') };
  const gang = alive.filter((p) => p.faction === 'GANG').length;
  const town = alive.filter((p) => p.faction === 'TOWN').length;
  if (gang === 0) return town > 0 ? { factions: ['TOWN'], reason: msg('victory.town') } : { factions: [], reason: msg('victory.neutrals') };
  if (gang >= alive.length - gang) return { factions: ['GANG'], reason: msg('victory.gang') };
  return null;
}

/** Out of rounds: whoever kept the larger share of its people prevails, and a tie favours the law. */
export function decideByRounds(m: Match): { factions: FactionId[]; reason: GameMsg } {
  const share = (f: FactionId): number => {
    const all = m.players.filter((p) => p.faction === f);
    return all.filter((p) => p.alive).length / Math.max(1, all.length);
  };
  return share('GANG') > share('TOWN')
    ? { factions: ['GANG'], reason: msg('victory.rounds_gang') }
    : { factions: ['TOWN'], reason: msg('victory.rounds_town') };
}
