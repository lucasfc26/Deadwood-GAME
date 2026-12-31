import type { InteractCmd } from '@deadwood/protocol';
import type { ContentKey } from '@deadwood/game-data';
import type { InteractKind, Interactable, WorldPos } from '@deadwood/shared';
import { audit, buildingName, clockAt, credit, cue, dist, giveItem, living, msg, notify, isRoaming, oncePerRound, pay, record } from './core.js';
import { dropBody, findBody } from './bodies.js';
import { BUCKET_MS, isCritical, isHeld, siteBlocked, siteOf, workSite } from './crisis.js';
import { disarm, trapCheck, trapItem } from './traps.js';
import { cellLocked } from './jail.js';
import { jobAt, placeOf, progressErrand } from './errands.js';
import { takeRelic } from './effects/deceit.js';
import { fail } from './errors.js';
import { callMeeting } from './phases.js';
import { hideoutOf, overTheSill, seatOn, vaultOver } from './places.js';
import { finishManhunt, freightAt, returnGold, takeSack, vaultIsOpen, wantedActive } from './events.js';
import { giveEvidence, makeEvidence } from './evidence.js';
import { bountyClue } from './goals.js';
import type { DoorOpen, World } from '../contracts.js';
import type { GameMsg, Interacting, ItemId, Match, Player } from './state.js';
import { commit, trackPlaces, visitsTo } from './traces.js';
import { makeRumor } from './rumors.js';

/** Everything in town that can be touched. Each kind either gives information, changes the scene or leaves a trail. */

const at = (i: Interactable): WorldPos => ({ x: i.x, y: i.y, level: i.level });
const tell = (m: Match, p: Player, text: GameMsg, icon: string, tone: 'info' | 'good' | 'bad' | 'mystery' = 'info'): void => notify(m, p, tone, text, { icon });

/**
 * Nothing is used through a wall, nor by an arm through the window. Doors and windows are part of the wall themselves,
 * so distance is enough for them. (`buildingId` is no help here: mailboxes belong to a house but hang outside it.)
 */
export function withinReach(world: World, from: WorldPos, item: Interactable, doorOpen: DoorOpen): boolean {
  if (item.level !== from.level || dist(item, from) > item.radius + 0.35) return false;
  if (item.kind === 'door' || item.kind === 'window') return true;
  return world.buildingAt(from) === world.buildingAt(at(item)) && world.lineOfSight(from, at(item), doorOpen);
}

/** A free place from which the thing can be used: `world.nearestFree(item)` may well be on the wrong side of the wall. */
export function standingSpot(world: World, item: Interactable): WorldPos {
  for (const r of [0.6, 0.9, 1.2, item.radius]) {
    for (let k = 0; k < 16; k++) {
      const spot = { x: item.x + Math.cos((k * Math.PI) / 8) * r, y: item.y + Math.sin((k * Math.PI) / 8) * r, level: item.level };
      if (world.isFree(spot, () => false) && withinReach(world, spot, item, () => false)) return spot;
    }
  }
  return world.nearestFree(at(item));
}

/** No job is done faster than this, whatever its owner's screen says. */
const TASK_MIN_MS = 2500;

const find = (m: Match, id: string): Interactable | undefined => m.interactables.get(id) ?? siteOf(m, id)?.item ?? trapItem(m, id);

export function startInteraction(m: Match, p: Player, cmd: InteractCmd): void {
  if (cmd.option) return settleTask(m, p, cmd);
  const item = find(m, cmd.targetId);
  if (!item) return fail('error.no_such_thing');
  if (p.frozen || m.phase === 'FINISHED') return fail('error.not_now');
  if (p.vault || p.casting || (p.interacting && Number.isFinite(p.interacting.endsAt))) return fail('error.busy');
  const job = p.alive && pressing(m, p, item) ? null : jobAt(p, item);
  // The dead go through walls, and only have their own unfinished business.
  if (!p.alive && ((!job && item.kind !== 'stairs') || !m.settings.rules.ghosts || p.left)) return fail('error.dead');
  if (!p.alive && !isRoaming(m)) return fail('error.not_now');
  if (item.level !== p.pos.level || dist(item, p.pos) > item.radius + 0.35) return fail('error.too_far');
  if (p.alive && !withinReach(m.world, p.pos, item, m.doorOpen)) return fail('error.no_line');
  if (p.trappedUntil > m.now) return fail('error.trapped');
  if (p.detainedUntil > m.now && item.kind !== 'forge' && item.kind !== 'sit') return fail('error.detained');
  const blocked = job ? null : CHECKS[item.kind]?.(m, p, item);
  if (blocked) return fail(blocked);
  if (p.hidden) {
    p.hidden = false;
    p.selfDirty = true;
    if (item.kind === 'hide') return;
  }
  p.interacting = null;
  if (job) {
    p.sitting = false;
    p.interacting = { item, startedAt: m.now, endsAt: Infinity, task: { kind: job.task, title: job.errand.title, readyAt: m.now + TASK_MIN_MS } };
    p.selfDirty = true;
    return;
  }
  p.sitting = false;
  const pending: Interacting = { item, startedAt: m.now, endsAt: isHeld(item.kind) ? Infinity : m.now + item.durationMs, task: null };
  if (pending.endsAt <= m.now) finishInteraction(m, p, pending);
  else {
    p.interacting = pending;
    if (item.kind === 'pray') {
      const seat = seatOn(m, p, item);
      p.rest = seat === 'taken' ? null : seat;
    }
  }
}

/** Some uses of a thing cannot wait for the mission that happens to be at the same spot. */
function pressing(m: Match, p: Player, item: Interactable): boolean {
  switch (item.kind) {
    case 'medicine': return p.poison !== null;
    case 'water': return m.crisis?.kind === 'fire' && p.carrying?.item !== 'bucket';
    case 'hide': return p.hidden || p.carriedBody !== null;
    case 'forge': return p.detainedUntil > m.now;
    case 'archive': return p.items.has('gold');
    default: return false;
  }
}

/** The owner of a job says that it is finished, or gives up. */
function settleTask(m: Match, p: Player, cmd: InteractCmd): void {
  const i = p.interacting;
  if (!i?.task || i.item.id !== cmd.targetId) return fail('error.not_now');
  if (cmd.option === 'done') {
    if (m.now < i.task.readyAt) return fail('error.too_fast');
    p.interacting = null;
    return finishTask(m, p, i.item);
  }
  p.interacting = null;
  p.selfDirty = true;
}
function finishTask(m: Match, p: Player, item: Interactable): void {
  const job = jobAt(p, item);
  if (!job) return;
  audit(m, 'interact', p.id, null, { kind: item.kind, item: item.id, errand: job.errand.def.id });
  progressErrand(m, p, job.errand, () => finishManhunt(m, p));
  // Working on something still turns up whatever is hidden in it.
  if (p.alive && !freightAt(m, p, item) && item.kind !== 'sit') HANDLERS[item.kind](m, p, item, true);
}

export function stepInteraction(m: Match, p: Player): void {
  const i = p.interacting;
  if (!i || m.now < i.endsAt) return;
  p.interacting = null;
  finishInteraction(m, p, i);
}

function finishInteraction(m: Match, p: Player, i: Interacting): void {
  const { item } = i;
  audit(m, 'interact', p.id, null, { kind: item.kind, item: item.id });
  if (freightAt(m, p, item)) return;
  HANDLERS[item.kind](m, p, item, false);
}

// ------------------------------------------------------------------ refusals

const papersGone = (m: Match, _p: Player, i: Interactable): ContentKey | null =>
  i.buildingId && (m.burgled.get(i.buildingId) ?? 0) >= m.round ? 'error.papers_missing' : null;

const CHECKS: Partial<Record<InteractKind, (m: Match, p: Player, i: Interactable) => ContentKey | null>> = {
  door: (m, p, i) => {
    const door = i.refId ? m.doors.get(i.refId) : undefined;
    if (door && cellLocked(m, door)) return 'error.cell_locked';
    if (door?.kind === 'vault' && !m.openDoors.has(door.id) && !vaultIsOpen(m) && !p.role.tags.includes('lockpick')) return 'error.door_locked';
    if (door && m.openDoors.has(door.id) && doorwayBusy(m, door.id)) return 'error.door_blocked';
    return null;
  },
  documents: papersGone,
  archive: papersGone,
  vault: (m, p) => (vaultIsOpen(m) || p.role.tags.includes('lockpick') ? null : 'error.vault_locked'),
  gamble: (_m, p) => (p.dollars < 2 ? 'error.broke' : null),
  ring_bell: (m, p) => {
    if (!isRoaming(m) || m.winners) return 'error.not_now';
    if (!m.exposed && p.bells <= 0) return 'error.no_bells';
    if (isCritical(m)) return 'error.bell_crisis';
    return m.bellReadyAt > m.now ? 'error.bell_rests' : null;
  },
  water: (m, p) => (m.crisis?.kind === 'fire' && p.carriedBody ? 'error.hands_full' : null),
  douse: siteBlocked,
  valve: siteBlocked,
  wire: siteBlocked,
  relight: siteBlocked,
  untrap: (m, p, i) => (trapCheck(m, p, i.id) ? null : 'error.trapped'),
  window: (_m, p) => (p.carriedBody ? 'error.hands_full' : null),
  sit: (m, p, i) => (seatOn(m, p, i) === 'taken' ? 'error.seat_taken' : null),
};

export function doorwayBusy(m: Match, doorId: string): boolean {
  const d = m.doors.get(doorId);
  if (!d) return false;
  const mid = d.side === 'N' ? { x: d.x + 0.5, y: d.y } : { x: d.x, y: d.y + 0.5 };
  return living(m).some((p) => p.pos.level === d.level && dist(p.pos, mid) < 0.62);
}

// ------------------------------------------------------------------ what each thing does

type Handler = (m: Match, p: Player, i: Interactable, errand: boolean) => void;

const chatter = (m: Match, p: Player, i: Interactable, chance: number, fallback: GameMsg, icon: string): void => {
  const rumor = oncePerRound(m, p, `rumor:${i.kind}`) && m.rng.evidence.chance(chance) ? makeRumor(m, p, at(i)) : null;
  if (rumor) giveEvidence(m, p, rumor);
  else tell(m, p, fallback, icon);
};
const flavour = (m: Match, base: 'drink' | 'mailbox' | 'grave' | 'pray' | 'search'): GameMsg => msg(`flavour.${base}.${m.rng.misc.int(1, 3) as 1}`);

const HANDLERS: Record<InteractKind, Handler> = {
  door: (m, p, i) => {
    const door = i.refId ? m.doors.get(i.refId) : undefined;
    if (!door) return;
    const open = m.openDoors.has(door.id);
    if (open && doorwayBusy(m, door.id)) return tell(m, p, msg('error.door_blocked'), 'door');
    if (open) m.openDoors.delete(door.id);
    else m.openDoors.add(door.id);
    m.losCache.clear();
    if (door.kind === 'vault' && !open && !vaultIsOpen(m)) commit(m, p, { act: 'act.burgle', weight: 0.3, radius: 12 }, p.pos, { hearing: 5 });
    cue(m, open ? 'door_close' : 'door_open', at(i), 11, { ref: door.id });
    for (const q of m.players) q.losAt = 0;
  },

  /** Another way in: quick, but undignified and noticeable. */
  window: (m, p, i) => {
    const w = m.map.windows.find((x) => x.id === i.refId) ?? m.map.windows.find((x) => x.level === i.level && Math.abs(x.x - i.x) < 1.2 && Math.abs(x.y - i.y) < 1.2);
    if (!w) return;
    if (w.level === 1) {
      const count = living(m).filter((q) => q !== p && q.pos.level === 0 && !m.world.isIndoors(q.pos) && !q.hidden && dist(q.pos, p.pos) < 15 * m.sightFactor).length;
      return tell(m, p, msg('notify.lookout', { count }), 'window');
    }
    const landing = overTheSill(m.world, w, p.pos, m.doorOpen);
    if (!landing) return tell(m, p, msg('error.window_blocked'), 'window');
    p.vault = vaultOver(w, p.pos, landing, m.now);
    commit(m, p, { act: 'act.window', weight: 0.15, radius: 12 }, p.pos);
    if (m.phase === 'NIGHT') {
      m.news.windows.push({ placeName: buildingName(m, w.buildingId), clock: clockAt(m) });
      if (m.rng.evidence.chance(0.3)) cue(m, 'glass', p.pos, 12);
      if (m.rng.evidence.chance(0.35)) m.clues.push({ evidence: makeEvidence(m, 'scene_cloth', p.pos, { subject: p }), pos: landing, authors: [p.id], round: m.round });
    }
  },

  stairs: (m, p, i) => {
    const s = m.map.stairs.find((x) => x.id === i.refId) ?? nearestStairs(m, i);
    if (!s) return;
    p.pos = p.pos.level === 0 ? m.world.nearestFree({ ...s.top, level: 1 }) : m.world.nearestFree({ ...s.bottom, level: 0 });
    if (p.carriedBody) p.carriedBody.pos = { ...p.pos };
    m.losCache.clear();
    if (p.alive) trackPlaces(m, p);
  },

  search: (m, p, i, errand) => {
    if (discoverStash(m, p, i)) return;
    const proof = i.buildingId ? m.breakIns.get(i.buildingId) : undefined;
    if (proof && proof.subject !== p.id && i.buildingId) {
      m.breakIns.delete(i.buildingId);
      return giveEvidence(m, p, proof);
    }
    if (errand) return;
    if (!oncePerRound(m, p, i.id)) return tell(m, p, msg('notify.already_searched'), 'search');
    const roll = m.rng.misc.next();
    if (roll < 0.22) {
      const dollars = m.rng.misc.int(1, 3);
      pay(p, dollars);
      return tell(m, p, msg('notify.found_dollars', { dollars }), 'coins', 'good');
    }
    if (roll < 0.27) return grant(m, p, m.rng.misc.pick(['lantern', 'antidote'] as const));
    if (roll < 0.45) {
      const rumor = makeRumor(m, p, at(i));
      if (rumor) return giveEvidence(m, p, rumor);
    }
    tell(m, p, flavour(m, 'search'), 'search');
  },

  sit: (m, p, i) => {
    const seat = seatOn(m, p, i);
    p.rest = seat === 'taken' ? null : seat;
    p.sitting = true;
    p.sitSince = m.now;
  },

  read_notice: (m, p, i) => {
    if (!oncePerRound(m, p, i.id)) return tell(m, p, msg('notify.nothing_new'), 'paper');
    const c = { town: 0, gang: 0, neutral: 0 };
    for (const q of m.players) c[q.faction === 'TOWN' ? 'town' : q.faction === 'GANG' ? 'gang' : 'neutral']++;
    // The deal is public (it follows from the settings); who holds which card is not.
    tell(m, p, msg(m.rng.misc.chance(0.5) ? 'notice.census' : 'notice.gossip', { ...c, round: m.round, mayor: m.map.lore.mayor }), 'paper');
  },

  drink: (m, p, i, errand) => (errand ? undefined : chatter(m, p, i, 0.45, flavour(m, 'drink'), 'mug')),

  play_piano: (m, p, i) => {
    cue(m, 'piano', at(i), 22);
    // The music covers minor noises nearby. Ask yourself why the pianist is in such a good mood.
    m.pianoUntil = { until: m.now + 25000, pos: at(i) };
    tell(m, p, msg('notify.piano'), 'piano');
  },

  gamble: (m, p, i) => {
    const plays = (p.used.get(`bets:${m.round}`) ?? 0) + 1;
    if (plays > 4) return tell(m, p, msg('notify.table_closed'), 'cards');
    p.used.set(`bets:${m.round}`, plays);
    const roll = m.rng.misc.next();
    const gain = roll < 0.07 ? 10 : roll < 0.45 ? 3 : -2;
    pay(p, gain);
    cue(m, 'coins', at(i), 7);
    tell(m, p, gain > 0 ? msg(gain > 3 ? 'notify.jackpot' : 'notify.bet_won', { dollars: gain }) : msg('notify.bet_lost', { dollars: -gain }), 'cards', gain > 0 ? 'good' : 'bad');
  },

  /** The parish knows when the bells tolled for whom: a time of death for those who ask. */
  pray: (m, p, i, errand) => {
    const dead = m.bodies.filter((b) => m.byId.get(b.playerId)?.publiclyDead).at(-1);
    if (!errand && dead && oncePerRound(m, p, i.id)) {
      return giveEvidence(m, p, makeEvidence(m, 'epitaph', p.pos, {
        params: { victim: m.byId.get(dead.playerId)?.name ?? '', cause: msg(`cause.${dead.cause}`), clock: dead.clock },
      }));
    }
    if (!errand) tell(m, p, flavour(m, 'pray'), 'cross');
  },

  ring_bell: (m, p, i) => {
    // The minute it takes to answer may have changed everything.
    if (CHECKS.ring_bell?.(m, p, i)) return;
    if (!m.exposed) p.bells--;
    cue(m, 'bell', at(i), 90, { floor: 0.35 });
    record(m, 3, msg('timeline.bell', { name: p.name }), [p.id], p.pos);
    callMeeting(m, { kind: 'bell', by: p.id });
  },

  /** One file a round, for whoever arrives first: three names, usually one of them guilty of something. */
  archive: (m, p, i, errand) => {
    if (returnGold(m, p)) return;
    if (m.usedShared.get(i.id) === m.round) return errand ? undefined : tell(m, p, msg('notify.file_out'), 'archive');
    if (errand) return;
    m.usedShared.set(i.id, m.round);
    const r = m.rng.evidence;
    const people = m.players.filter((q) => q !== p && !q.publiclyDead);
    const guilty = people.filter((q) => q.faction === 'GANG');
    const clean = people.filter((q) => q.faction !== 'GANG');
    const picks = guilty.length > 0 && clean.length >= 2 && r.chance(0.75)
      ? [r.pick(guilty), ...r.shuffle(clean).slice(0, 2)] : r.shuffle(people).slice(0, 3);
    if (picks.length < 3) return tell(m, p, msg('notify.nothing_new'), 'archive');
    const [a, b, c] = r.shuffle(picks) as [Player, Player, Player];
    giveEvidence(m, p, makeEvidence(m, 'archive', p.pos, { params: { a: a.name, b: b.name, c: c.name } }));
  },

  wanted_board: (m, p, i, errand) => {
    if (returnGold(m, p) || errand) return;
    if (p.goal.targetId && p.role.win.type === 'capture_target' && oncePerRound(m, p, i.id)) {
      if (bountyClue(m, p, m.rng.evidence.int(0, 2))) return;
    }
    tell(m, p, msg(wantedActive(m) ? 'notice.wanted_active' : 'notice.wanted_none'), 'poster');
  },

  vault: (m, p, i) => {
    if (vaultIsOpen(m)) return takeSack(m, p, i);
    if (m.usedShared.get(i.id) === m.round) return tell(m, p, msg('notify.vault_empty'), 'safe');
    m.usedShared.set(i.id, m.round);
    pay(p, 10);
    const placeName = placeOf(m, i);
    m.news.burgled.push({ placeName, clock: clockAt(m) });
    if (i.buildingId) m.breakIns.set(i.buildingId, makeEvidence(m, 'break_in', p.pos, { subject: p, placeName }));
    commit(m, p, { act: 'act.burgle', weight: 0.35, radius: 12 }, p.pos, { hearing: 6 });
    record(m, 2, msg('timeline.burgled', { name: p.name, place: placeName }), [p.id], p.pos);
    tell(m, p, msg('notify.vault_cracked', { dollars: 10 }), 'safe', 'good');
  },

  /** Ledgers, registers and patient files: one visitor of this house, with the hour. */
  documents: (m, p, i, errand) => {
    if (returnGold(m, p) || !i.buildingId) return;
    if (!oncePerRound(m, p, `papers:${i.buildingId}`)) return errand ? undefined : tell(m, p, msg('notify.nothing_new'), 'paper');
    const visits = visitsTo(m, i.buildingId, 0).filter((e) => e.dir === 'in' && e.playerId !== p.id && e.round >= m.round - 1);
    if (visits.length === 0) return tell(m, p, msg('notify.ledger_empty'), 'paper');
    const v = m.rng.evidence.pick(visits);
    const who = m.byId.get(v.playerId);
    if (who) giveEvidence(m, p, makeEvidence(m, 'ledger', p.pos, { subject: who, params: { clock: v.clock } }));
  },

  medicine: (m, p, i) => {
    if (!p.poison) return tell(m, p, msg('notify.tonic'), 'bottle');
    if (m.medicineStock <= 0 || (i.buildingId && (m.burgled.get(i.buildingId) ?? 0) >= m.round)) return tell(m, p, msg('notify.no_medicine'), 'bottle', 'bad');
    m.medicineStock--;
    p.poison = null;
    p.selfDirty = true;
    record(m, 2, msg('timeline.took_medicine', { name: p.name }), [p.id], p.pos);
    tell(m, p, msg('notify.cured'), 'bottle', 'good');
  },

  /** New soles, new tracks. Also the place where handcuffs meet a chisel. */
  forge: (m, p, i, errand) => {
    if (p.detainedUntil > m.now) {
      p.detainedUntil = 0;
      p.selfDirty = true;
      cue(m, 'struggle', at(i), 12);
      return tell(m, p, msg('notify.cuffs_cut'), 'hammer', 'good');
    }
    if (errand) return;
    if (!oncePerRound(m, p, 'forge')) return tell(m, p, msg('notify.soles_done'), 'boot');
    const options = [...new Set(m.players.map((q) => q.sole))].filter((s) => s !== p.sole);
    if (options.length === 0) return tell(m, p, msg('notify.soles_done'), 'boot');
    p.sole = m.rng.misc.pick(options);
    p.selfDirty = true;
    tell(m, p, msg('notify.new_soles', { sole: msg(`sole.${p.sole as 0}`) }), 'boot', 'good');
  },

  grave: (m, p, i, errand) => {
    const buried = m.bodies.filter((b) => b.stage !== 'scene');
    // The bereaved bring flowers; collectors bring a shovel. One grave a round, and digging draws eyes.
    const loot = p.role.win.type === 'collect_relics' ? buried.find((b) => !b.relicTaken) : undefined;
    if (loot && oncePerRound(m, p, 'dig')) {
      commit(m, p, { act: 'act.loot', weight: 0.25, radius: 9 }, p.pos);
      return takeRelic(m, p, loot);
    }
    if (errand || buried.length === 0 || !oncePerRound(m, p, `grave:${m.round}`)) return errand ? undefined : tell(m, p, flavour(m, 'grave'), 'coffin');
    const b = m.rng.evidence.pick(buried);
    giveEvidence(m, p, makeEvidence(m, 'epitaph', at(i), {
      params: { victim: m.byId.get(b.playerId)?.name ?? '', cause: msg(`cause.${b.cause}`), clock: b.clock },
    }));
  },

  mailbox: (m, p, i, errand) => (errand ? undefined : chatter(m, p, i, 0.4, flavour(m, 'mailbox'), 'letter')),

  /** The ticket clerk reads the telegraph: tomorrow's sky and, most of the time, tomorrow's trouble. */
  ticket: (m, p, _i, errand) => {
    if (errand) return;
    const f = m.forecast;
    const weather = msg(`weather.${f.weather}`);
    if (f.event && m.rng.misc.chance(0.8)) tell(m, p, msg('notify.forecast_event', { weather, event: msg(f.event.nameKey) }), 'ticket', 'mystery');
    else tell(m, p, msg('notify.forecast', { weather }), 'ticket', 'mystery');
  },

  hide: (m, p, i) => {
    const body = dropBody(m, p);
    if (body) {
      body.stashedIn = i.id;
      body.pos = at(i);
      credit(p, 'ability_success');
      record(m, 2, msg('timeline.hid_body', { name: p.name, victim: m.byId.get(body.playerId)?.name ?? '', place: placeOf(m, i) }), [p.id, body.playerId], p.pos);
      return tell(m, p, msg('notify.body_hidden'), 'crate', 'good');
    }
    if (discoverStash(m, p, i)) return;
    p.hidden = true;
    p.rest = hideoutOf(m, p, i);
    p.selfDirty = true;
    tell(m, p, msg('notify.hidden'), 'eye');
  },

  /** A bucketful when something burns; otherwise, a sip. */
  water: (m, p, i, errand) => {
    if (m.crisis?.kind !== 'fire') return errand ? undefined : tell(m, p, msg('flavour.water'), 'drop');
    p.carrying = { item: 'bucket', until: m.now + BUCKET_MS };
    cue(m, 'splash', at(i), 8);
    tell(m, p, msg('notify.bucket_full'), 'bucket', 'good');
  },
  douse: (m, p, i) => workSite(m, p, i),
  relight: (m, p, i) => workSite(m, p, i),
  // Held, never finished: crisis.ts watches who is at it.
  valve: () => undefined,
  wire: () => undefined,
  untrap: (m, p, i) => disarm(m, p, i.id),

  work: (m, p, i, errand) => {
    if (errand) return;
    const shifts = (p.used.get(`work:${m.round}`) ?? 0) + 1;
    if (shifts > 3 || !oncePerRound(m, p, i.id)) return tell(m, p, msg('notify.work_done'), 'hammer');
    p.used.set(`work:${m.round}`, shifts);
    pay(p, 1);
    tell(m, p, msg('notify.worked', { dollars: 1 }), 'hammer', 'good');
  },
};

function grant(m: Match, p: Player, item: ItemId): void {
  giveItem(p, item);
  tell(m, p, msg('notify.found_item', { item: msg(`item.${item}`) }), 'parcel', 'good');
}

/** A body crammed into a wardrobe comes out as soon as somebody opens it. */
function discoverStash(m: Match, p: Player, i: Interactable): boolean {
  const body = m.bodies.find((b) => b.stage === 'scene' && b.stashedIn !== null && (b.stashedIn === i.id || dist(b.pos, i) < 2) && b.pos.level === i.level);
  if (!body) return false;
  body.stashedIn = null;
  body.pos = m.world.nearestFree({ ...p.pos });
  findBody(m, p, body);
  return true;
}

function nearestStairs(m: Match, i: Interactable): Match['map']['stairs'][number] | undefined {
  let best: Match['map']['stairs'][number] | undefined;
  let bestD = 3;
  for (const s of m.map.stairs) {
    const d = dist(i.level === 0 ? s.bottom : s.top, i);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** People who sit still for a while overhear the town. */
export function eavesdrop(m: Match): void {
  for (const p of living(m)) {
    if (!p.sitting || p.frozen || m.now - p.sitSince < 9000 || p.used.get('sit') === m.round) continue;
    p.used.set('sit', m.round);
    if (!m.rng.evidence.chance(0.6)) continue;
    const rumor = makeRumor(m, p, p.pos);
    if (rumor) giveEvidence(m, p, rumor);
  }
}
