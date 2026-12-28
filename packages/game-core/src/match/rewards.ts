import type { GameResult } from '@deadwood/protocol';
import { REWARD_IDS, REWARD_RULES, type RewardId } from '@deadwood/game-data';
import { msg } from './core.js';
import { isIndividual, objectivesOf } from './goals.js';
import type { Match, Player } from './state.js';

export function hasWon(m: Match, p: Player): boolean {
  // Leaving the table forfeits the pot, whoever wins it.
  if (p.left) return false;
  return isIndividual(p) ? p.goal.done : (m.winners?.factions.includes(p.faction) ?? false);
}

export function rewardsOf(m: Match, p: Player): GameResult['players'][number]['rewards'] {
  if (p.left) return { dollars: 0, xp: 0, breakdown: [] };
  const counts = new Map<RewardId, number>(p.deeds);
  const won = hasWon(m, p);
  counts.set('participation', 1);
  if (won) counts.set('victory', 1);
  if (p.alive) counts.set('survival', 1);
  if (won && !isIndividual(p)) counts.set('objective', 1);
  const pocket = Math.min(REWARD_RULES.pocket.max, Math.floor(p.dollars / 2) + (p.items.get('gold') ?? 0) * 20);
  if (pocket > 0) counts.set('pocket', pocket);
  const breakdown = REWARD_IDS.filter((id) => (counts.get(id) ?? 0) > 0).map((id) => {
    const rule = REWARD_RULES[id];
    const count = Math.min(rule.max, counts.get(id) ?? 0);
    return { text: msg(rule.textKey, { count }), dollars: rule.dollars * count, xp: rule.xp * count };
  });
  return {
    dollars: breakdown.reduce((s, b) => s + b.dollars, 0), xp: breakdown.reduce((s, b) => s + b.xp, 0), breakdown,
  };
}

export function buildResult(m: Match): GameResult {
  const winners = m.winners ?? { factions: [], reason: msg('victory.nobody') };
  return {
    matchId: m.opts.id,
    winners: { factions: winners.factions, players: m.players.filter((p) => hasWon(m, p)).map((p) => p.id), reason: winners.reason },
    players: m.players.map((p) => ({
      id: p.id, name: p.name, role: p.role.id, faction: p.faction, survived: p.alive, won: hasWon(m, p),
      objectives: objectivesOf(m, p).map((o) => (o.id === 'role_faction' ? { ...o, done: hasWon(m, p), progress: hasWon(m, p) ? 1 : 0 } : o)),
      rewards: rewardsOf(m, p),
    })),
    timeline: m.timeline,
    replay: { stepMs: 1000, phases: m.phasesLog, tracks: Object.fromEntries(m.tracks) },
    secretSeed: m.opts.secretSeed,
  };
}
