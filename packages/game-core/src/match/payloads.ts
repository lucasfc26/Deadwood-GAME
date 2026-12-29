import type { GameStart, PhaseInfo, PublicPlayer, SelfState } from '@deadwood/protocol';
import { SABOTAGE_IDS } from '@deadwood/shared';
import { abilityStates } from './abilities.js';
import { clockSpan } from './core.js';
import { crisisState, freezesAt, isFreezing, sabotageBlocked, sabotageReadyAt } from './crisis.js';
import { missionProgress } from './errands.js';
import { viewOf } from './evidence.js';
import { objectivesOf } from './goals.js';
import type { Match, Player } from './state.js';
import { trialStateFor } from './trial.js';

/** Everything that leaves the engine about players and phases, except snapshots. */

export function phaseInfo(m: Match): PhaseInfo {
  return {
    phase: m.phase, round: Math.max(1, m.round), startedAt: m.phaseStartedAt, endsAt: m.phaseEndsAt, serverNow: m.now, weather: m.weather,
    events: m.events.filter((e) => e.started).map((e) => ({ id: e.def.id, endsAt: Math.round(e.endsAt) })),
    darkBuildings: [...m.darkBuildings], clock: clockSpan(m), missions: missionProgress(m), bellReadyAt: m.bellReadyAt, crisis: crisisState(m),
  };
}

export function publicPlayers(m: Match): PublicPlayer[] {
  return m.players.map((p) => ({
    id: p.id, name: p.name, appearance: p.appearance, color: p.color, connected: p.connected,
    // A secret death stays secret: this list is what the town believes.
    alive: !p.publiclyDead, role: p.publicRole ? p.role.id : null, ...(p.cell ? { cell: { ...p.cell } } : {}),
  }));
}

export function selfState(m: Match, p: Player): SelfState {
  const statuses: SelfState['statuses'] = [];
  if (p.detainedUntil > m.now) statuses.push({ id: 'detained', until: p.detainedUntil });
  if (p.trappedUntil > m.now) statuses.push({ id: 'trapped', until: p.trappedUntil });
  if (p.alive && isFreezing(m, p) && !m.world.isIndoors(p.pos)) statuses.push({ id: 'freezing', until: freezesAt(m, p) });
  if (p.poison) statuses.push({ id: 'poisoned', until: p.poison.diesAt });
  const shield = p.protections.find((x) => x.visible && x.charges > 0);
  if (shield) statuses.push({ id: 'protected', until: shield.until });
  if (p.blessing) statuses.push({ id: 'blessed', until: p.blessing.until });
  if (p.hidden) statuses.push({ id: 'hidden', until: m.phaseEndsAt });
  return {
    role: p.role.id, faction: p.faction, alive: p.alive,
    allies: p.faction === 'GANG' && m.settings.rules.gangKnowsAllies
      ? m.players.filter((q) => q !== p && q.faction === 'GANG').map((q) => ({ id: q.id, role: q.role.id })) : [],
    objectives: objectivesOf(m, p), abilities: abilityStates(m, p), statuses,
    inventory: [
      { id: 'boots', itemKey: `item.sole.${p.sole}`, count: 1 },
      { id: 'dollars', itemKey: 'item.dollars', count: p.dollars },
      ...(p.role.tags.includes('lockpick') ? [{ id: 'lockpick', itemKey: 'item.lockpick', count: 1 }] : []),
      ...[...p.items].map(([id, count]) => ({ id, itemKey: `item.${id}`, count })),
    ],
    task: p.interacting?.task ? { itemId: p.interacting.item.id, ...p.interacting.task } : null,
    bells: m.exposed ? null : p.bells,
    ...(p.faction === 'GANG' ? {
      sabotage: SABOTAGE_IDS.filter((id) => m.settings.sabotage.enabled.includes(id)).map((id) => ({ id, readyAt: sabotageReadyAt(m, p, id), blocked: sabotageBlocked(m, p, id) })),
    } : {}),
  };
}

export function startPayload(m: Match, p: Player): GameStart {
  return {
    matchId: m.opts.id, townSeed: m.opts.townSeed, settings: m.settings, players: publicPlayers(m), you: p.id,
    phase: phaseInfo(m), self: selfState(m, p),
    evidence: [...p.evidence].flatMap((id) => {
      const e = m.evidence.get(id);
      return e ? [viewOf(e)] : [];
    }),
    chat: m.chatLog.filter((c) => c.to.has(p.id)).map((c) => c.msg),
    trial: trialStateFor(m, p),
  };
}
