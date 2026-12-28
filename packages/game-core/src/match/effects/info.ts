import { FACINGS, type FactionId } from '@deadwood/shared';
import { audit, buildingName, clockAt, credit, dist, living, msg, notify, record, shiftClock } from '../core.js';
import { lookOf } from '../describe.js';
import { giveEvidence, makeEvidence, templateOf } from '../evidence.js';
import type { GameMsg, Match, Player } from '../state.js';
import { visitsTo } from '../traces.js';
import { distanceToPlace } from '../abilities.js';
import { num, type EffectHandler } from './types.js';

/** "a", "a; b"... as nested messages, so that each client joins them in its own language. */
export function listMsg(items: GameMsg[]): GameMsg {
  const [a, b, c, d] = items;
  if (!a) return msg('list.0');
  if (!b) return msg('list.1', { a });
  if (!c) return msg('list.2', { a, b });
  if (!d) return msg('list.3', { a, b, c });
  return msg('list.4', { a, b, c, d });
}

const BASE_SUSPICION: Record<FactionId, string> = { GANG: 'outlaw', TOWN: 'town', NEUTRAL: 'neutral' };

export const INFO_EFFECTS: Record<string, EffectHandler> = {
  /**
   * Reads *behaviour*, not cards: a base that depends on nerves, plus what the person did tonight, plus any frame-up,
   * plus noise. An outlaw who stayed quiet may pass; an honest burglar of windows may not.
   */
  read_behaviour: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const target = ctx.target.player;
      if (!target) return;
      const shady = target.role.tags.includes('shady');
      const base = num(ctx, shady ? 'shady' : BASE_SUSPICION[target.faction], 0.2);
      const acts = m.deeds.filter((d) => d.playerId === target.id && d.round === m.round).reduce((s, d) => s + d.weight, 0);
      const gold = (target.items.get('gold') ?? 0) > 0 ? 0.2 : 0;
      const noise = (m.rng.abilities.next() - m.rng.abilities.next()) * num(ctx, 'noise', 0.3) * 2;
      const score = base + Math.min(0.4, acts) + gold + target.framed + noise;
      const suspicious = score >= num(ctx, 'suspicious', 0.55);
      const calm = score < num(ctx, 'calm', 0.33);
      const template = suspicious ? 'behaviour_suspicious' : calm ? 'behaviour_calm' : 'behaviour_murky';
      giveEvidence(m, actor, makeEvidence(m, template, actor.pos, { subject: target }));
      if (suspicious && target.faction === 'GANG') credit(actor, 'ability_success');
      audit(m, 'reading', actor.id, target.id, { score: Math.round(score * 100) / 100, template });
      record(m, 1, msg('timeline.reading', { name: actor.name, target: target.name }), [actor.id, target.id], actor.pos);
    },
  },
  investigate_scene: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const body = ctx.target.body;
      if (!body) return;
      const found = body.clues.splice(0, num(ctx, 'clues', 2));
      if (found.length === 0) return notify(m, actor, 'info', msg('notify.scene_empty'), { private: true, icon: 'magnifier' });
      for (const clue of found) giveEvidence(m, actor, clue);
      credit(actor, 'ability_success');
      const victim = m.byId.get(body.playerId);
      record(m, 1, msg('timeline.investigated', { name: actor.name, victim: victim?.name ?? '' }), [actor.id], body.pos);
    },
  },
  authenticate: {
    check: ({ target }) => (target.evidence && templateOf(target.evidence.template).about.length === 0 ? msg('error.nothing_to_check') : null),
    run: (ctx) => {
      const { m, actor } = ctx;
      const e = ctx.target.evidence;
      if (!e) return;
      const right = m.rng.abilities.chance(num(ctx, 'accuracy', 0.8));
      const saysForged = right ? e.forged : !e.forged;
      giveEvidence(m, actor, makeEvidence(m, saysForged ? 'tampered' : 'authentic', actor.pos, {
        params: { origin: msg(`origin.${templateOf(e.template).origin}`), clock: e.clock, source: e.placeName },
      }));
      if (right && e.forged) credit(actor, 'ability_success');
    },
  },
  autopsy: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const body = ctx.target.body;
      const victim = body && m.byId.get(body.playerId);
      if (!body || !victim) return;
      giveEvidence(m, actor, makeEvidence(m, 'autopsy', body.pos, {
        params: {
          victim: victim.name, cause: msg(`cause.${body.cause}`), from: shiftClock(body.clock, -20), to: shiftClock(body.clock, 20),
          a: msg(body.trades[0]), b: msg(body.trades[1]),
        },
      }));
      credit(actor, 'ability_success');
      record(m, 1, msg('timeline.autopsy', { name: actor.name, victim: victim.name }), [actor.id], body.pos);
    },
  },
  stakeout: {
    run: (ctx, usedAt) => {
      const { m, actor } = ctx;
      const id = ctx.target.placeId;
      if (!id) return;
      const r = m.rng.evidence;
      const place = buildingName(m, id);
      let entries = visitsTo(m, id, usedAt).filter((e) => e.playerId !== actor.id);
      const max = num(ctx, 'entries', 4);
      const total = entries.length;
      if (entries.length > max) entries = r.shuffle(entries).slice(0, max).sort((a, b) => a.t - b.t);
      const framed = m.players.find((p) => p.framed > 0 && p !== actor);
      const lines = entries.map((e, i) => {
        let who = m.byId.get(e.playerId) as Player;
        // Bad light, pipe smoke: sometimes the hat belonged to someone else. A frame-up plants the first one.
        if (framed && i === 0) who = framed;
        else if (r.chance(num(ctx, 'mistake', 0.1))) who = r.pick(m.players);
        return msg(e.dir === 'in' ? 'stakeout.in' : 'stakeout.out', { clock: e.clock, look: lookOf(who, r) });
      });
      if (lines.length === 0 && framed) lines.push(msg('stakeout.in', { clock: clockAt(m, m.phaseStartedAt), look: lookOf(framed, r) }));
      giveEvidence(m, actor, lines.length === 0
        ? makeEvidence(m, 'stakeout_none', actor.pos, { params: { place }, placeName: place })
        : makeEvidence(m, 'stakeout', actor.pos, { params: { place, count: Math.max(total, lines.length), list: listMsg(lines) }, placeName: place }));
      if (lines.length > 0) credit(actor, 'ability_success');
    },
  },
  read_tracks: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const radius = num(ctx, 'radius', 6);
      const near = m.footprints.filter((f) => f.playerId !== actor.id && f.level === actor.pos.level && dist(f, actor.pos) <= radius);
      if (near.length === 0) return notify(m, actor, 'info', msg('notify.no_tracks'), { private: true, icon: 'boot' });
      // The longest trail around, not the freshest: whoever paced here matters more than whoever just crossed.
      const count = new Map<number, number>();
      for (const f of near) count.set(f.sole, (count.get(f.sole) ?? 0) + 1);
      const soles = [...count].sort((a, b) => b[1] - a[1]);
      const sole = (soles[0] as [number, number])[0];
      const last = near.filter((f) => f.sole === sole).at(-1) as (typeof near)[number];
      const fresh = 1 - (m.now - last.bornAt) / last.life;
      const subject = m.byId.get(last.playerId) ?? null;
      const rec = makeEvidence(m, 'tracks', actor.pos, {
        subject,
        params: {
          kinds: soles.length, fresh: msg(fresh > 0.7 ? 'fresh.hot' : fresh > 0.3 ? 'fresh.warm' : 'fresh.cold'), dir: msg(`dir.${FACINGS[last.facing]}`),
        },
      });
      // The print keeps the sole it had, even if its owner has been to the blacksmith since.
      rec.params['sole'] = msg(`sole.${sole as 0}`);
      giveEvidence(m, actor, rec);
      credit(actor, 'ability_success');
    },
  },
  measure_boots: {
    run: ({ m, actor, target }) => {
      if (!target.player) return;
      giveEvidence(m, actor, makeEvidence(m, 'boots', target.player.pos, { subject: target.player }));
      credit(actor, 'ability_success');
    },
  },
  house_rumors: {
    check: ({ m, target }) => (m.map.buildings.some((b) => b.id === target.placeId) ? null : msg('error.not_a_building')),
    run: (ctx, usedAt) => {
      const { m, actor } = ctx;
      const id = ctx.target.placeId;
      if (!id) return;
      const r = m.rng.evidence;
      const place = buildingName(m, id);
      // Patrons talk about the whole day, not only about what came after the question.
      const since = Math.min(usedAt, m.dayStartedAt);
      const visitors = [...new Set(visitsTo(m, id, since).map((e) => e.playerId))].filter((x) => x !== actor.id);
      const names = r.shuffle(visitors).slice(0, num(ctx, 'names', 3)).map((x) => m.byId.get(x)?.name ?? '');
      const idle = m.players.filter((p) => p !== actor && !p.publiclyDead && !visitors.includes(p.id));
      if (idle.length > 0 && r.chance(num(ctx, 'mistake', 0.2))) {
        const intruder = r.pick(idle).name;
        if (names.length > 0 && names.length >= num(ctx, 'names', 3)) names[r.int(0, names.length - 1)] = intruder;
        else names.push(intruder);
      }
      if (names.length === 0) return notify(m, actor, 'info', msg('notify.rumors_none', { place }), { private: true, icon: 'mug' });
      giveEvidence(m, actor, makeEvidence(m, 'house_rumors', actor.pos, {
        params: { place, list: listMsg(r.shuffle(names).map((name) => msg('list.name', { name }))) }, placeName: place,
      }));
      credit(actor, 'ability_success');
    },
  },
  count_inside: {
    run: (ctx) => {
      const { m, actor } = ctx;
      const id = ctx.target.placeId;
      if (!id) return;
      const place = buildingName(m, id);
      const count = living(m).filter((p) => p !== actor && distanceToPlace(m, p, id) === 0).length;
      giveEvidence(m, actor, makeEvidence(m, 'doorstep', actor.pos, { params: { place, count }, placeName: place }));
      credit(actor, 'ability_success');
    },
  },
};

/** Morning reports of those who spent the night following somebody. */
export function reportTails(m: Match): void {
  for (const t of m.tails) {
    const spy = m.byId.get(t.spy);
    const target = m.byId.get(t.target);
    if (!spy?.alive || !target) continue;
    const stops = m.placeLog.filter((e) => e.playerId === target.id && e.dir === 'in' && e.t >= t.since);
    const places = [...new Set(stops.map((e) => e.buildingId))].slice(-4).map((id) => msg('list.name', { name: buildingName(m, id) }));
    giveEvidence(m, spy, makeEvidence(m, 'tail', spy.pos, { subject: target, params: { list: places.length > 0 ? listMsg(places) : msg('list.outdoors') } }));
  }
  m.tails = [];
}
