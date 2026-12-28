import type { AbilityCmd, AbilityState } from '@deadwood/protocol';
import type { AbilityDef } from '@deadwood/shared';
import type { ContentKey } from '@deadwood/game-data';
import { EFFECTS, type EffectContext } from './effects/index.js';
import { audit, cue, dist, msg, notify } from './core.js';
import { RuleError, fail } from './errors.js';
import type { AbilityRuntime, GameMsg, Match, Player, ResolvedTarget } from './state.js';
import { commit } from './traces.js';
import { bodyVisible, resolveSeen } from './visibility.js';

/**
 * Generic life cycle of an ability: validate -> wind-up (visible to others) -> resolve now or queue for dawn.
 * What it *does* is entirely up to the effect handlers named by its data.
 */

const CANCEL_COOLDOWN = 2500;
/** Latency allowance when the cast starts, and how far a target may drift before it is lost. */
const START_SLACK = 0.3;
const DRIFT = 1.35;

const minRoundOf = (def: AbilityDef): number => Math.max(1, ...def.effects.map((e) => Number(e.params?.['minRound'] ?? 1)));

export function blockedReason(m: Match, p: Player, rt: AbilityRuntime): GameMsg | null {
  const def = rt.def;
  if (!p.alive) return msg('error.dead');
  if ((m.phase !== 'DAY' && m.phase !== 'NIGHT') || !def.phases.includes(m.phase)) {
    return msg(def.phases.length === 1 ? (def.phases[0] === 'NIGHT' ? 'error.only_night' : 'error.only_day') : 'error.not_now');
  }
  if (m.round < minRoundOf(def)) return msg('error.too_early', { round: minRoundOf(def) });
  if (def.usesPerMatch !== null && rt.usedMatch >= def.usesPerMatch) return msg('error.no_uses_match');
  if (def.usesPerPhase !== null && rt.usedPhase >= def.usesPerPhase) return msg('error.no_uses_phase');
  if (p.detainedUntil > m.now) return msg('error.detained');
  return null;
}

export function abilityStates(m: Match, p: Player): AbilityState[] {
  return p.abilities.map((rt) => ({
    abilityId: rt.def.id,
    readyAt: rt.readyAt > m.now ? rt.readyAt : 0,
    usesLeftPhase: rt.def.usesPerPhase === null ? null : Math.max(0, rt.def.usesPerPhase - rt.usedPhase),
    usesLeftMatch: rt.def.usesPerMatch === null ? null : Math.max(0, rt.def.usesPerMatch - rt.usedMatch),
    blocked: blockedReason(m, p, rt),
  }));
}

/** Distance from a person to a building or open area; 0 inside it. */
export function distanceToPlace(m: Match, p: Player, placeId: string): number {
  const r = m.map.buildings.find((b) => b.id === placeId)?.rect ?? m.map.areas.find((a) => a.id === placeId);
  if (!r) return Infinity;
  return Math.hypot(Math.max(r.x - p.pos.x, 0, p.pos.x - (r.x + r.w)), Math.max(r.y - p.pos.y, 0, p.pos.y - (r.y + r.h)));
}

function resolvePlayer(m: Match, p: Player, def: AbilityDef, id: string | undefined): Player {
  if (!id) return fail('error.pick_target');
  if (id === p.id) return def.targetRules.allowSelf ? p : fail('error.not_yourself');
  if (def.targetRules.range === null) {
    const target = m.byId.get(id);
    if (!target) return fail('error.pick_target');
    // Someone secretly dead is accepted on purpose (and nothing happens): a refusal would announce the death.
    if (target.publiclyDead) return fail('error.target_dead');
    return checkAlly(m, p, def, target);
  }
  const found = resolveSeen(m, p, id);
  if (!found) return fail('error.target_not_seen');
  return checkAlly(m, p, def, found.player);
}
function checkAlly(m: Match, p: Player, def: AbilityDef, target: Player): Player {
  // When the gang does not know itself the refusal would unmask an ally, so friendly fire is allowed.
  const allies = p.faction === 'GANG' && target.faction === 'GANG' && m.settings.rules.gangKnowsAllies;
  return allies && !def.targetRules.allowAllies ? fail('error.target_ally') : target;
}

function resolveTarget(m: Match, p: Player, def: AbilityDef, raw: AbilityCmd['target']): ResolvedTarget {
  const t: ResolvedTarget = { raw, player: null, second: null, body: null, evidence: null, placeId: null, text: null };
  switch (def.target) {
    case 'none':
      break;
    case 'player':
    case 'player_text':
      t.player = resolvePlayer(m, p, def, raw.playerId);
      if (def.target === 'player_text') t.text = raw.text?.trim() || fail('error.empty_text');
      break;
    case 'two_players': {
      t.player = resolvePlayer(m, p, def, raw.playerId);
      const second = raw.secondPlayerId ? m.byId.get(raw.secondPlayerId) : undefined;
      if (!second || second.publiclyDead) fail('error.pick_second');
      else if (second === t.player || second === p) fail('error.pick_second');
      else t.second = second;
      break;
    }
    case 'body': {
      const body = m.bodies.find((b) => b.id === raw.bodyId);
      if (!body || !bodyVisible(m, p, body)) return fail('error.body_not_seen');
      t.body = body;
      break;
    }
    case 'evidence': {
      const ev = raw.evidenceId ? m.evidence.get(raw.evidenceId) : undefined;
      if (!ev || !p.evidence.has(ev.id)) return fail('error.evidence_not_yours');
      t.evidence = ev;
      // Optional: whom a forged piece should point to.
      if (raw.playerId) t.player = m.byId.get(raw.playerId) ?? null;
      break;
    }
    case 'place': {
      const area = m.map.areas.find((a) => a.id === raw.placeId);
      const id = area?.buildingId ?? raw.placeId;
      if (!id || (!area && !m.map.buildings.some((b) => b.id === id))) return fail('error.pick_place');
      t.placeId = id;
      break;
    }
  }
  return t;
}

function inReach(m: Match, p: Player, def: AbilityDef, t: ResolvedTarget, reach: number): GameMsg | null {
  const { range, requiresLineOfSight } = def.targetRules;
  if (range === null || (t.player === p && !t.body)) return null;
  if (def.target === 'place') return distanceToPlace(m, p, t.placeId as string) <= reach ? null : msg('error.too_far');
  const pos = t.body?.pos ?? t.player?.pos;
  if (!pos) return null;
  if (pos.level !== p.pos.level || dist(pos, p.pos) > reach) return msg('error.too_far');
  return requiresLineOfSight && !m.world.lineOfSight(p.pos, pos, m.doorOpen) ? msg('error.no_line') : null;
}

export function useAbility(m: Match, p: Player, cmd: AbilityCmd): void {
  const rt = p.abilities.find((a) => a.def.id === cmd.abilityId);
  if (!rt) return fail('error.no_ability');
  if (p.frozen) return fail('error.not_now');
  const blocked = blockedReason(m, p, rt);
  if (blocked) throw new RuleError(blocked);
  if (rt.readyAt > m.now) return fail('error.cooldown', { seconds: Math.ceil((rt.readyAt - m.now) / 1000) });
  if (p.casting || p.interacting) return fail('error.busy');
  const def = rt.def;
  const target = resolveTarget(m, p, def, cmd.target);
  const reach = inReach(m, p, def, target, (def.targetRules.range ?? 0) + START_SLACK);
  if (reach) throw new RuleError(reach);
  for (const e of def.effects) {
    const problem = handlerOf(e.type).check?.({ m, actor: p, ability: def, effect: e, target });
    if (problem) throw new RuleError(problem);
  }
  p.hidden = false;
  p.sitting = false;
  if (def.castMs <= 0) return finishCast(m, p, rt, target);
  p.casting = { ability: rt, target, startedAt: m.now, endsAt: m.now + def.castMs };
  audit(m, 'cast', p.id, target.player?.id ?? null, { ability: def.id });
}

export function stepCasting(m: Match, p: Player): void {
  const c = p.casting;
  if (!c) return;
  const def = c.ability.def;
  const t = c.target;
  const lost =
    p.detainedUntil > m.now ||
    (def.targetRules.range !== null && t.player !== null && t.player !== p && !t.player.alive) ||
    (t.body !== null && (t.body.stage === 'gone' || t.body.carriedBy !== null)) ||
    inReach(m, p, def, t, (def.targetRules.range ?? 0) * DRIFT + START_SLACK) !== null;
  if (lost) {
    p.casting = null;
    c.ability.readyAt = m.now + CANCEL_COOLDOWN;
    p.selfDirty = true;
    notify(m, p, 'info', msg('notify.cast_cancelled', { ability: msg(`ability.${def.id}.name` as ContentKey) }), { private: true });
    return;
  }
  if (m.now >= c.endsAt) {
    p.casting = null;
    finishCast(m, p, c.ability, t);
  }
}

function finishCast(m: Match, p: Player, rt: AbilityRuntime, target: ResolvedTarget): void {
  const def = rt.def;
  rt.usedPhase++;
  rt.usedMatch++;
  rt.readyAt = def.cooldownMs > 0 ? m.now + def.cooldownMs : 0;
  p.selfDirty = true;
  audit(m, 'ability', p.id, target.player?.id ?? null, {
    ability: def.id, body: target.body?.id, evidence: target.evidence?.id, place: target.placeId, second: target.second?.id,
  });
  // Perceived before it resolves: afterwards a victim is no longer there to be a witness.
  for (const e of def.effects) {
    const c = handlerOf(e.type).conspicuous;
    if (c) commit(m, p, c, p.pos, { hearing: def.noise, target: target.player });
  }
  if (def.noise > 0) {
    const masked = m.pianoUntil !== null && m.pianoUntil.until > m.now && def.noise <= 10 && dist(m.pianoUntil.pos, p.pos) < 9;
    if (!masked) cue(m, def.noise > 20 ? 'gunshot' : 'struggle', p.pos, def.noise, def.noise > 20 ? { floor: 0.12 } : {});
    if (def.noise > 20) m.night.shots.push({ placeName: m.world.areaAt(p.pos)?.name ?? m.map.lore.townName });
    else if (def.noise >= 5 && !masked) m.night.struggles.push({ placeName: m.world.areaAt(p.pos)?.name ?? m.map.lore.townName });
  }
  for (const effect of def.effects) {
    const h = handlerOf(effect.type);
    const ctx: EffectContext = { m, actor: p, ability: def, effect, target };
    if (blessedAgainst(m, ctx)) continue;
    if (def.resolution === 'dawn') {
      h.queued?.(ctx);
      m.queue.push({ actor: p, ability: def, effect, target, t: m.now - m.start, order: m.queue.length });
    } else h.run(ctx, m.now - m.start);
  }
  if (def.resolution === 'dawn') notify(m, p, 'info', msg('notify.wait_dawn'), { private: true, icon: def.icon });
}

/** A blessing stops anything flagged as manipulation, whoever the author is, and the priest will feel it. */
function blessedAgainst(m: Match, ctx: EffectContext): boolean {
  if (ctx.effect.params?.['manipulation'] !== true) return false;
  const victim = [ctx.target.second, ctx.target.player].find((x) => x?.blessedBy);
  if (!victim) return false;
  victim.blessingTriggered = true;
  notify(m, ctx.actor, 'mystery', msg('notify.blessed_against'), { private: true, icon: 'cross' });
  logBlock(m, ctx, victim);
  return true;
}
function logBlock(m: Match, ctx: EffectContext, victim: Player): void {
  audit(m, 'blessing_block', ctx.actor.id, victim.id, { ability: ctx.ability.id });
}

/** Everything that waited for the morning, in priority order (ties: whoever acted first). */
export function resolveQueue(m: Match): void {
  const queue = m.queue.sort((a, b) => a.ability.priority - b.ability.priority || a.order - b.order);
  m.queue = [];
  for (const q of queue) {
    // The dead take their discoveries with them; poison, on the other hand, needs nobody to keep working.
    const h = handlerOf(q.effect.type);
    if (!q.actor.alive && !h.outlivesActor) continue;
    if (q.actor.left) continue;
    h.run({ m, actor: q.actor, ability: q.ability, effect: q.effect, target: q.target }, q.t);
  }
}

function handlerOf(type: string): (typeof EFFECTS)[string] & object {
  const h = EFFECTS[type];
  if (!h) throw new Error(`Unknown effect type "${type}"`);
  return h;
}
