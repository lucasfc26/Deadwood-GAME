import { TOWN_EVENTS, type TownEventDef } from '@deadwood/game-data';
import type { EffectSpec, Interactable, PlayerId, TownEventId } from '@deadwood/shared';
import { audit, credit, cue, giveItem, living, msg, notify, pay, record } from './core.js';
import { assignManhunt, clearManhunt, placeOf } from './errands.js';
import { dropClue, giveEvidence, makeEvidence } from './evidence.js';
import type { ActiveEvent, Match, Player } from './state.js';
import { blurFootprints } from './traces.js';

/** Random town events: data says when and how strongly, this registry says what each effect means. */

interface EventEffect {
  start(m: Match, e: ActiveEvent, fx: EffectSpec): void;
  stop(m: Match, e: ActiveEvent, fx: EffectSpec): void;
}
const n = (fx: EffectSpec, key: string, fallback: number): number => {
  const v = fx.params?.[key];
  return typeof v === 'number' ? v : fallback;
};
const bank = (m: Match) => m.map.buildings.find((b) => b.kind === 'bank');

const EFFECTS: Record<string, EventEffect> = {
  sight: {
    start: (m, _e, fx) => void (m.sightFactor = n(fx, 'factor', 0.6)),
    stop: (m) => void (m.sightFactor = 1),
  },
  footprints: {
    start: (m, _e, fx) => {
      m.footprintDecay = n(fx, 'decay', 4);
      blurFootprints(m, m.footprintDecay);
    },
    stop: (m) => void (m.footprintDecay = 1),
  },
  darken: {
    start: (m, _e, fx) => {
      const lit = [...new Set(m.map.lights.map((l) => l.buildingId).filter((id): id is string => id !== null))];
      const count = Math.max(n(fx, 'min', 1), Math.round(lit.length * n(fx, 'fraction', 0.4)));
      m.darkBuildings = new Set(m.rng.events.shuffle(lit).slice(0, count));
    },
    stop: (m) => m.darkBuildings.clear(),
  },
  open_vault: {
    start: (m, e, fx) => {
      const b = bank(m);
      if (!b) return;
      e.data.sacks = n(fx, 'sacks', 3);
      e.data.dollars = n(fx, 'dollars', 20);
      e.data.reward = n(fx, 'reward', 10);
      for (const d of m.map.doors) if (d.buildingId === b.id && d.kind === 'vault') m.openDoors.add(d.id);
      const pos = m.world.nearestFree({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2, level: 0 });
      cue(m, 'gunshot', pos, 60, { floor: 0.15 });
      cue(m, 'glass', pos, 25);
      // The robbers had help from someone in town; the evidence usually points the right way.
      const outlaws = living(m).filter((p) => p.faction === 'GANG');
      const helper = outlaws.length > 0 && m.rng.events.chance(0.7) ? m.rng.events.pick(outlaws) : m.rng.events.pick(living(m));
      for (const t of ['break_in', 'scene_cloth'] as const) dropClue(m, makeEvidence(m, t, pos, { subject: helper, placeName: b.name }), [], 3);
    },
    stop: (m) => {
      for (const d of m.map.doors) if (d.kind === 'vault') m.openDoors.delete(d.id);
    },
  },
  freight: {
    start: (m, e, fx) => {
      e.data.parcels = n(fx, 'parcels', 3);
      const station = m.map.buildings.find((b) => b.kind === 'station')?.rect ?? m.map.areas.find((a) => a.kind === 'station');
      if (station) cue(m, 'train', { x: station.x + station.w / 2, y: station.y + station.h / 2, level: 0 }, 80, { floor: 0.3 });
    },
    stop: () => undefined,
  },
  manhunt: {
    start: (m, e, fx) => {
      const outlaws = living(m).filter((p) => p.faction === 'GANG');
      e.data.subject = (outlaws.length > 0 && m.rng.events.chance(0.75) ? m.rng.events.pick(outlaws) : m.rng.events.pick(living(m))).id;
      assignManhunt(m, e.def.id, n(fx, 'dollars', 20));
    },
    stop: (m) => clearManhunt(m),
  },
};
export const KNOWN_EVENT_EFFECTS: readonly string[] = Object.keys(EFFECTS);

export const isActive = (m: Match, id: TownEventId): boolean => m.events.some((e) => e.def.id === id && e.started);
const active = (m: Match, id: TownEventId): ActiveEvent | undefined => m.events.find((e) => e.def.id === id && e.started);

function eligible(m: Match, def: TownEventDef, phase: 'DAY' | 'NIGHT', round: number): boolean {
  const c = def.conditions;
  const past = m.eventHistory.filter((h) => h.id === def.id);
  return (
    m.settings.events.enabled.includes(def.id) && def.phases.includes(phase) && round >= c.minRound && past.length < c.maxPerMatch &&
    past.every((h) => round - h.round > c.cooldownRounds) && living(m).length >= (c.minAlive ?? 0) &&
    (!c.place || m.map.buildings.some((b) => b.kind === c.place) || m.map.areas.some((a) => a.kind === c.place))
  );
}

/** Rolls the event of a phase ahead of time, so that the ticket clerk can hint at it. */
export function forecastEvent(m: Match, phase: 'DAY' | 'NIGHT', round: number): TownEventDef | null {
  for (const def of m.rng.events.shuffle(TOWN_EVENTS)) {
    if (eligible(m, def, phase, round) && m.rng.events.chance(def.probability * m.settings.events.frequency)) return def;
  }
  return null;
}

export function scheduleEvent(m: Match, def: TownEventDef | null): void {
  if (!def || !eligible(m, def, m.phase as 'DAY' | 'NIGHT', m.round)) return;
  const span = m.phaseEndsAt - m.phaseStartedAt;
  const startsAt = m.phaseStartedAt + span * m.rng.events.range(0.08, 0.3);
  const endsAt = Math.min(m.phaseEndsAt, startsAt + span * m.rng.events.range(def.duration.min, def.duration.max));
  m.eventHistory.push({ id: def.id, round: m.round });
  m.events.push({ def, startsAt, endsAt, started: false, data: { sacks: 0, parcels: 0, pool: [], subject: null, reward: 0, dollars: 0 } });
}

/** Returns true when the set of running events changed. */
export function stepEvents(m: Match): boolean {
  let changed = false;
  for (const e of m.events) {
    if (!e.started && m.now >= e.startsAt) {
      e.started = true;
      changed = true;
      if (e.def.weather) {
        // Under a snowstorm nobody notices; it shows once that has passed.
        if (m.crisis?.kind === 'storm') m.crisis.weather = e.def.weather;
        else m.weather = e.def.weather;
      }
      for (const fx of e.def.effects) EFFECTS[fx.type]?.start(m, e, fx);
      notify(m, m.players, 'event', msg(e.def.descKey), { icon: e.def.icon });
      record(m, 2, msg('timeline.event', { event: msg(e.def.nameKey) }), [], m.map.plaza);
      audit(m, 'event_start', null, null, { event: e.def.id });
    }
  }
  const over = m.events.filter((e) => e.started && m.now >= e.endsAt);
  if (over.length > 0) {
    m.events = m.events.filter((e) => !over.includes(e));
    for (const e of over) endEvent(m, e);
    changed = true;
  }
  return changed;
}
function endEvent(m: Match, e: ActiveEvent): void {
  for (const fx of e.def.effects) EFFECTS[fx.type]?.stop(m, e, fx);
  notify(m, m.players, 'event', msg('notify.event_over', { event: msg(e.def.nameKey) }), { icon: e.def.icon });
  audit(m, 'event_end', null, null, { event: e.def.id });
}
/** They wait outside while the town is in court. */
export function shiftEvents(m: Match, ms: number): void {
  for (const e of m.events) {
    e.startsAt += ms;
    e.endsAt += ms;
  }
}
/** Events never outlive the phase that hosted them. */
export function closeEvents(m: Match): void {
  for (const e of m.events) if (e.started) endEvent(m, e);
  m.events = [];
}

// ------------------------------------------------------------------ what players can do about them

export const vaultIsOpen = (m: Match): boolean => isActive(m, 'bank_heist');
export const wantedActive = (m: Match): boolean => isActive(m, 'wanted');

export function takeSack(m: Match, p: Player, item: Interactable): void {
  const e = active(m, 'bank_heist');
  if (!e || e.data.sacks <= 0) return notify(m, p, 'info', msg('notify.vault_empty'), { icon: 'safe' });
  if ((p.items.get('gold') ?? 0) > 0) return notify(m, p, 'info', msg('notify.one_sack'), { icon: 'safe' });
  e.data.sacks--;
  giveItem(p, 'gold');
  p.carrying = { item: 'sack', until: m.now + 45000 };
  record(m, 2, msg('timeline.took_gold', { name: p.name, place: placeOf(m, item) }), [p.id], p.pos);
  notify(m, p, 'mystery', msg('notify.took_gold'), { icon: 'sack' });
}
/** Any desk at the sheriff's office accepts returned gold and hands out a receipt. */
export function returnGold(m: Match, p: Player): boolean {
  if ((p.items.get('gold') ?? 0) <= 0) return false;
  const here = m.map.buildings.find((b) => b.id === m.world.buildingAt(p.pos));
  if (here?.kind !== 'sheriff_office') return false;
  giveItem(p, 'gold', -1);
  p.carrying = null;
  pay(p, 10);
  giveEvidence(m, p, makeEvidence(m, 'gold_receipt', p.pos, { subject: p }));
  record(m, 2, msg('timeline.returned_gold', { name: p.name }), [p.id], p.pos);
  notify(m, p, 'good', msg('notify.returned_gold', { dollars: 10 }), { icon: 'medal' });
  return true;
}

const CARGO = ['vest', 'antidote', 'lantern', 'dollars'] as const;
/** While the train is in, whatever is handled at the station may turn out to be freight. */
export function freightAt(m: Match, p: Player, item: Interactable): boolean {
  const e = active(m, 'train_arrival');
  if (!e || e.data.parcels <= 0 || e.data.pool.includes(p.id) || item.kind === 'door' || item.kind === 'window' || item.kind === 'stairs') return false;
  const area = m.world.areaAt({ x: item.x, y: item.y, level: item.level });
  if (area?.kind !== 'station') return false;
  e.data.pool.push(p.id);
  e.data.parcels--;
  const cargo = m.rng.events.pick(CARGO);
  if (cargo === 'dollars') pay(p, 8);
  else giveItem(p, cargo);
  notify(m, p, 'good', cargo === 'dollars' ? msg('notify.freight_dollars', { dollars: 8 }) : msg('notify.found_item', { item: msg(`item.${cargo}`) }), { icon: 'parcel' });
  return true;
}

export function finishManhunt(m: Match, winner: Player): void {
  const e = active(m, 'wanted');
  const subject = e?.data.subject ? m.byId.get(e.data.subject as PlayerId) : undefined;
  clearManhunt(m);
  if (subject) giveEvidence(m, winner, makeEvidence(m, 'poster', winner.pos, { subject }));
  credit(winner, 'ability_success');
  record(m, 2, msg('timeline.manhunt', { name: winner.name }), [winner.id], winner.pos);
  notify(m, m.players.filter((p) => p !== winner && p.alive), 'event', msg('notify.manhunt_lost'), { icon: 'poster' });
}
