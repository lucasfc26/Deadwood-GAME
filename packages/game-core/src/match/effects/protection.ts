import { audit, credit, msg, notify, record } from '../core.js';
import { flag, num, text, type EffectHandler } from './types.js';

export const PROTECTION_EFFECTS: Record<string, EffectHandler> = {
  protect: {
    check: (ctx) => {
      const target = ctx.target.player;
      if (!target) return null;
      if (target === ctx.actor && num(ctx, 'selfUses', Infinity) <= ctx.actor.selfProtected) return msg('error.self_protect_used');
      if (flag(ctx, 'noRepeat') && ctx.actor.lastPatient === target.id) return msg('error.same_patient');
      return null;
    },
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player ?? actor;
      const self = ctx.target.player === null;
      if (!self) {
        actor.lastPatient = target.id;
        if (target === actor) actor.selfProtected++;
      }
      const works = m.rng.abilities.chance(num(ctx, 'chance', 1));
      audit(m, 'protect', actor.id, target.id, { works });
      // A gambler is not told whether the bet paid off: finding out is the game.
      if (works) target.protections.push({ kind: self ? 'self' : 'medical', sourceId: actor.id, charges: num(ctx, 'charges', 1), visible: text(ctx, 'status') === 'protected' });
      if (!target.alive) return;
      if (self) notify(m, actor, 'info', msg(num(ctx, 'chance', 1) < 1 ? 'notify.bet_placed' : 'notify.vest_on'), { private: true, icon: ctx.ability.icon });
      else notify(m, actor, 'good', msg('notify.protecting', { name: target.name }), { private: true, icon: ctx.ability.icon });
      target.selfDirty = true;
    },
  },
  cure: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target) return;
      if (target.poison) {
        target.poison = null;
        target.selfDirty = true;
        credit(actor, 'ability_success');
        record(m, 2, msg('timeline.cured', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
        notify(m, actor, 'good', msg('notify.cure_worked', { name: target.name }), { private: true, icon: 'bottle' });
        if (target !== actor) notify(m, target, 'good', msg('notify.cured'), { private: true, icon: 'bottle' });
      } else notify(m, actor, 'info', msg('notify.cure_useless', { name: target.name }), { private: true, icon: 'bottle' });
    },
  },
  bless: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target) return;
      target.blessedBy = actor.id;
      target.blessingTriggered = false;
      // It also washes away what was done earlier the same night.
      target.framed = 0;
      for (const p of m.players) if (p.tailing?.target === target.id) p.tailing = null;
      m.tails = m.tails.filter((t) => t.target !== target.id);
      target.selfDirty = true;
      notify(m, actor, 'good', msg('notify.blessing_given', { name: target.name }), { private: true, icon: 'cross' });
      if (target !== actor) notify(m, target, 'good', msg('notify.blessing_received'), { private: true, icon: 'cross' });
    },
  },
};
