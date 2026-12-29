import { audit, clockAt, cue, credit, giveItem, msg, notify, placeNameAt, record } from '../core.js';
import { cancelActivity, dropBody, kill } from '../bodies.js';
import { dropClue, makeEvidence } from '../evidence.js';
import { completeGoal } from '../goals.js';
import type { DeathCause, Match, Player } from '../state.js';
import { perceive } from '../visibility.js';
import { flag, num, text, type EffectHandler } from './types.js';

/** Uses up the first thing standing between the victim and the grave. */
function absorb(target: Player, now: number): { sourceId: string; kind: 'medical' | 'self' | 'vest' } | null {
  const p = target.protections.find((x) => x.charges > 0 && x.until > now);
  if (p) {
    p.charges--;
    return p;
  }
  if ((target.items.get('vest') ?? 0) > 0) {
    giveItem(target, 'vest', -1);
    return { sourceId: target.id, kind: 'vest' };
  }
  return null;
}

export function detain(m: Match, target: Player, ms: number): void {
  cancelActivity(target);
  dropBody(m, target);
  target.detainedUntil = Math.max(target.detainedUntil, m.now + ms);
  target.selfDirty = true;
}

export const ATTACK_EFFECTS: Record<string, EffectHandler> = {
  attack: {
    conspicuous: { act: 'act.attack', weight: 0.4 },
    check: (ctx) => (flag(ctx, 'onlyObjective') && ctx.target.player?.id !== ctx.actor.goal.targetId ? msg('error.not_your_contract') : null),
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target?.alive) return;
      const cause = text(ctx, 'weapon') as DeathCause;
      const known = perceive(m, actor, target) === 'clear';
      const guard = absorb(target, m.now);
      if (guard) {
        audit(m, 'attack_blocked', actor.id, target.id, { by: guard.kind, source: guard.sourceId });
        record(m, 3, msg('timeline.attack_blocked', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
        notify(m, actor, 'bad', msg('notify.attack_failed'), { private: true, icon: 'shield' });
        notify(m, target, 'bad', msg(`notify.attack_survived_${guard.kind}`), { private: true, icon: 'shield' });
        target.gesture = { anim: 'hit', until: m.now + 700 };
        const saver = m.byId.get(guard.sourceId);
        if (saver) credit(saver, 'ability_success');
        if (saver && saver !== target) notify(m, saver, 'good', msg('notify.patient_attacked', { name: target.name }), { private: true, icon: 'medkit' });
        dropClue(m, makeEvidence(m, cause === 'gun' ? 'scene_casing' : 'scene_cloth', cause === 'gun' ? actor.pos : target.pos, { subject: cause === 'gun' ? null : actor }), [actor.id]);
        return;
      }
      record(m, 3, msg(`timeline.kill_${cause as 'knife'}`, { name: actor.name, target: target.name, place: placeNameAt(m, target.pos) }), [actor.id, target.id], target.pos);
      kill(m, target, cause, actor, { attackerPos: actor.pos });
      credit(actor, 'ability_success');
      notify(m, actor, 'good', known ? msg('notify.kill_done', { name: target.name }) : msg('notify.kill_done_shape'), { private: true, icon: ctx.ability.icon });
    },
  },
  poison: {
    outlivesActor: true,
    conspicuous: { act: 'act.poison', weight: 0.25, radius: 3.5, chance: 0.5, targetBlind: true },
    queued: (ctx) => {
      const { m, actor } = ctx;
      if (m.rng.evidence.chance(0.6)) dropClue(m, makeEvidence(m, 'scene_vial', actor.pos), [actor.id], 1.2);
    },
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target?.alive || target.poison) return;
      const ms = num(ctx, 'ms', 50000);
      target.poison = { by: actor.id, diesAt: m.now + ms };
      target.selfDirty = true;
      credit(actor, 'ability_success');
      record(m, 3, msg('timeline.poisoned', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
      notify(m, target, 'bad', msg('notify.poisoned', { seconds: Math.round(ms / 1000) }), { private: true, icon: 'vial' });
      notify(m, actor, 'good', msg('notify.poison_worked', { name: target.name }), { private: true, icon: 'vial' });
    },
  },
  detain: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target?.alive) return;
      const ms = num(ctx, 'ms', 30000) * (target.role.tags.includes('lockpick') ? num(ctx, 'lockpickFactor', 1) : 1);
      detain(m, target, ms);
      if (target.faction === 'GANG') credit(actor, 'ability_success');
      record(m, 2, msg('timeline.detained', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
      notify(m, target, 'bad', msg('notify.detained', { seconds: Math.round(ms / 1000) }), { icon: 'handcuffs' });
      // The nominal time: a shorter one would unmask whoever knows how to pick locks.
      notify(m, actor, 'good', msg('notify.detaining', { name: target.name, seconds: Math.round(num(ctx, 'ms', 30000) / 1000) }), { private: true, icon: 'handcuffs' });
    },
  },
  capture: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target?.alive) return;
      const right = target.id === actor.goal.targetId;
      cue(m, 'struggle', target.pos, 6);
      detain(m, target, num(ctx, 'ms', 20000));
      notify(m, target, 'bad', msg(right ? 'notify.captured' : 'notify.captured_wrong', { seconds: Math.round(num(ctx, 'ms', 20000) / 1000) }), { icon: 'lasso' });
      if (right) {
        record(m, 3, msg('timeline.captured', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
        credit(actor, 'ability_success');
        completeGoal(m, actor);
      } else notify(m, actor, 'bad', msg('notify.capture_wrong', { name: target.name }), { private: true, icon: 'lasso' });
      audit(m, 'capture', actor.id, target.id, { right, clock: clockAt(m) });
    },
  },
};
