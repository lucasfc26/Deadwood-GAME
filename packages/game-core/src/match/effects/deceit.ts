import { pushChat } from '../chat.js';
import { audit, buildingName, clockAt, credit, dist, giveItem, msg, notify, pay, record, send } from '../core.js';
import { dropBody } from '../bodies.js';
import { templateOf, giveEvidence, heldBy, makeEvidence, subjectParams, viewOf } from '../evidence.js';
import { advance } from '../goals.js';
import type { Body, ItemId, Match, Player } from '../state.js';
import { num, type EffectHandler } from './types.js';

const STEALABLE: readonly ItemId[] = ['vest', 'antidote', 'lantern', 'gold'];

/** Manipulations: they change what others will believe rather than what happened. */
export const DECEIT_EFFECTS: Record<string, EffectHandler> = {
  tamper_evidence: {
    check: ({ target }) => {
      const e = target.evidence;
      if (!e) return msg('error.pick_target');
      if (e.sharedBy) return msg('error.evidence_public');
      return templateOf(e.template).about.length === 0 ? msg('error.cannot_tamper') : null;
    },
    run: (ctx) => {
      const { m, actor } = ctx;
      const old = ctx.target.evidence;
      if (!old || old.sharedBy) return;
      const allies = m.settings.rules.gangKnowsAllies;
      const scapegoats = m.players.filter((p) => p !== actor && !p.publiclyDead && p.id !== old.subject && !(allies && p.faction === actor.faction));
      const wanted = ctx.target.player;
      const subject = wanted && wanted.id !== old.subject && !wanted.publiclyDead ? wanted : scapegoats.length > 0 ? m.rng.evidence.pick(scapegoats) : null;
      if (!subject) return notify(m, actor, 'bad', msg('error.cannot_tamper'), { private: true });
      // Copies already in other hands keep the original text: the forger rewrites a sheet, not memories.
      const forged = { ...old, params: { ...old.params, ...subjectParams(old.template, subject, m.rng.evidence) }, subject: subject.id, forged: true, forgedBy: actor.id, holders: [actor.id] };
      if (old.holders.some((h) => h !== actor.id)) {
        const copy = makeEvidence(m, old.template, old.pos, { placeName: old.placeName, reliability: old.reliability, forgedBy: actor.id });
        Object.assign(copy, { ...forged, id: copy.id });
        actor.evidence.delete(old.id);
        old.holders = old.holders.filter((h) => h !== actor.id);
        actor.evidence.add(copy.id);
        send(m, [actor.id], 'evidence:lost', { id: old.id });
        send(m, [actor.id], 'evidence:found', viewOf(copy));
      } else {
        m.evidence.set(old.id, forged);
        send(m, [actor.id], 'evidence:found', viewOf(forged));
      }
      credit(actor, 'ability_success');
      audit(m, 'tamper', actor.id, subject.id, { evidence: old.id, before: old.subject });
      record(m, 2, msg('timeline.tampered', { name: actor.name, target: subject.name }), [actor.id, subject.id], actor.pos);
      notify(m, actor, 'good', msg('notify.tampered', { name: subject.name }), { private: true, icon: 'quill' });
      actor.selfDirty = true;
    },
  },
  frame: {
    conspicuous: { act: 'act.frame', weight: 0.15, radius: 4, chance: 0.4, targetBlind: true },
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target) return;
      target.framed = { suspicion: num(ctx, 'suspicion', 0.5), until: m.now + num(ctx, 'ms', 90000) };
      credit(actor, 'ability_success');
      record(m, 2, msg('timeline.framed', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
      notify(m, actor, 'good', msg('notify.framed', { name: target.name }), { private: true, icon: 'mask' });
    },
  },
  steal: {
    conspicuous: { act: 'act.steal', weight: 0.25, radius: 5, chance: 0.6, targetBlind: true },
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target?.alive) return;
      const papers = heldBy(m, target).filter((e) => !e.sharedBy);
      let stolenId: string | null = null;
      const item = STEALABLE.find((i) => (target.items.get(i) ?? 0) > 0);
      if (papers.length > 0) {
        const e = m.rng.abilities.pick(papers);
        target.evidence.delete(e.id);
        stolenId = e.id;
        giveEvidence(m, actor, e);
        audit(m, 'stole_evidence', actor.id, target.id, { evidence: e.id });
      } else if (item) {
        giveItem(target, item, -1);
        giveItem(actor, item);
      } else {
        const cash = Math.min(target.dollars, m.rng.abilities.int(2, 6));
        pay(target, -cash);
        pay(actor, cash);
      }
      credit(actor, 'ability_success');
      m.thefts.push({ victim: target.id, noticeAt: m.now + num(ctx, 'noticeMs', 20000), evidenceId: stolenId });
      record(m, 2, msg('timeline.stole', { name: actor.name, target: target.name }), [actor.id, target.id], target.pos);
      notify(m, actor, 'good', msg(papers.length > 0 ? 'notify.stole_paper' : 'notify.stole_thing', { name: target.name }), { private: true, icon: 'hand' });
    },
  },
  burgle: {
    conspicuous: { act: 'act.burgle', weight: 0.35, radius: 12 },
    check: ({ m, target }) => (m.map.buildings.some((b) => b.id === target.placeId) ? null : msg('error.not_a_building')),
    run: (ctx) => {
      const { m, actor } = ctx;
      const id = ctx.target.placeId;
      if (!id) return;
      m.burgled.set(id, m.round + 1);
      pay(actor, num(ctx, 'dollars', 10));
      credit(actor, 'ability_success');
      const placeName = buildingName(m, id);
      m.news.burgled.push({ placeName, clock: clockAt(m) });
      m.breakIns.set(id, makeEvidence(m, 'break_in', actor.pos, { subject: actor, placeName }));
      record(m, 2, msg('timeline.burgled', { name: actor.name, place: placeName }), [actor.id], actor.pos);
      notify(m, actor, 'good', msg('notify.burgled', { place: placeName, dollars: num(ctx, 'dollars', 10) }), { private: true, icon: 'sack' });
    },
  },
  carry_body: {
    conspicuous: { act: 'act.carry_body', weight: 0.35 },
    check: ({ actor, target }) => (actor.carriedBody || target.body?.carriedBy ? msg('error.hands_full') : null),
    run: (ctx) => {
      const { m, actor } = ctx;
      const body = ctx.target.body;
      if (!body || body.carriedBy || actor.carriedBody) return;
      if (!body.moved) body.clues.push(makeEvidence(m, 'scene_drag', body.pos));
      body.moved = true;
      body.carriedBy = actor.id;
      actor.carriedBody = body;
      actor.carrying = { item: 'body', until: m.now + num(ctx, 'ms', 30000) };
      const victim = m.byId.get(body.playerId);
      record(m, 2, msg('timeline.moved_body', { name: actor.name, victim: victim?.name ?? '' }), [actor.id, body.playerId], body.pos);
      notify(m, actor, 'info', msg('notify.carrying_body', { seconds: Math.round(num(ctx, 'ms', 30000) / 1000) }), { private: true, icon: 'crate' });
    },
  },
  drop_body: {
    check: ({ actor }) => (actor.carriedBody ? null : msg('error.not_carrying')),
    run: ({ m, actor }) => {
      if (!dropBody(m, actor)) return;
      credit(actor, 'ability_success');
      notify(m, actor, 'info', msg('notify.dropped_body'), { private: true, icon: 'drop' });
    },
  },
  clean_scene: {
    conspicuous: { act: 'act.clean', weight: 0.2, radius: 9 },
    run: (ctx) => {
      const { m, actor } = ctx;
      const r = num(ctx, 'radius', 5);
      const here = (o: { x: number; y: number; level: number }): boolean => o.level === actor.pos.level && dist(o, actor.pos) <= r;
      const prints = m.footprints.length;
      m.footprints = m.footprints.filter((f) => !here(f));
      const clues = m.clues.length;
      m.clues = m.clues.filter((c) => !here(c.pos));
      let bodies = 0;
      for (const b of m.bodies) {
        if (b.stage !== 'scene' || !here(b.pos) || b.clues.length === 0) continue;
        b.clues = [];
        bodies++;
      }
      const removed = prints - m.footprints.length + (clues - m.clues.length) + bodies;
      if (removed > 0) credit(actor, 'ability_success');
      record(m, 1, msg('timeline.cleaned', { name: actor.name }), [actor.id], actor.pos);
      notify(m, actor, removed > 0 ? 'good' : 'info', msg(removed > 0 ? 'notify.cleaned' : 'notify.nothing_to_clean'), { private: true, icon: 'broom' });
    },
  },
  spread_rumor: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const { player: listener, second: subject } = ctx.target;
      if (!listener || !subject) return;
      const template = m.rng.evidence.pick(['whisper_1', 'whisper_2', 'whisper_3'] as const);
      giveEvidence(m, listener, makeEvidence(m, template, listener.pos, { subject, forgedBy: actor.id }));
      credit(actor, 'ability_success');
      record(m, 1, msg('timeline.whispered', { name: actor.name, target: listener.name, about: subject.name }), [actor.id, listener.id], actor.pos);
      notify(m, actor, 'good', msg('notify.whispered', { name: listener.name, about: subject.name }), { private: true, icon: 'whisper' });
    },
  },
  take_relic: {
    conspicuous: { act: 'act.loot', weight: 0.25, radius: 9 },
    check: ({ target }) => (target.body?.relicTaken ? msg('error.nothing_left') : null),
    run: ({ m, actor, target }) => {
      if (target.body && !target.body.relicTaken) takeRelic(m, actor, target.body);
    },
  },
  tail: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target) return;
      actor.tailing = { target: target.id, radius: num(ctx, 'radius', 14), until: m.now + num(ctx, 'ms', 40000), since: m.now - m.start };
      credit(actor, 'ability_success');
      record(m, 1, msg('timeline.tailed', { name: actor.name, target: target.name }), [actor.id, target.id], actor.pos);
      notify(m, actor, 'good', msg('notify.tailing', { name: target.name }), { private: true, icon: 'spyglass' });
    },
  },
  deliver_letter: {
    run: ({ m, actor, target }) => {
      const to = target.player;
      const body = target.text;
      if (!to || !body) return;
      audit(m, 'letter', actor.id, to.id, { text: body });
      record(m, 1, msg('timeline.letter', { name: actor.name, target: to.name }), [actor.id, to.id], actor.pos);
      notify(m, actor, 'info', msg('notify.letter_sent', { name: to.name }), { private: true, icon: 'letter' });
      if (to.alive) deliverLetter(m, to, body);
    },
  },
};

/** Also reached by digging at the cemetery (interact.ts), for those whose goal is collecting. */
export function takeRelic(m: Match, actor: Player, body: Body): void {
  body.relicTaken = true;
  giveItem(actor, 'relic');
  credit(actor, 'ability_success');
  const victim = m.byId.get(body.playerId);
  record(m, 2, msg('timeline.relic', { name: actor.name, victim: victim?.name ?? '' }), [actor.id, body.playerId], body.pos);
  notify(m, actor, 'good', msg('notify.relic', { name: victim?.name ?? '' }), { private: true, icon: 'shovel' });
  advance(m, actor, 1);
}

function deliverLetter(m: Match, to: Player, body: string): void {
  notify(m, to, 'mystery', msg('notify.letter_received'), { private: true, icon: 'letter' });
  pushChat(m, 'near', null, [to.id], body);
}
