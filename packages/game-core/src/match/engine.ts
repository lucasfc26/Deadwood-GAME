import { COSMETICS_BY_ID, ROLES_BY_ID } from '@deadwood/game-data';
import type { Ack, GameResult, GameStart, MoveInput, PhaseInfo, Snapshot } from '@deadwood/protocol';
import { ANIMS, Rng, SIM, type AnimId, type PlayerId, type WorldPos } from '@deadwood/shared';
import type { AuditEntry, MatchCommand, MatchEngine, MatchOptions, Outbound, World } from '../contracts.js';
import { stepCasting, stepQueue, useAbility } from './abilities.js';
import { dropBody, discoverBodies } from './bodies.js';
import { say } from './chat.js';
import { stepCrisis, sabotage } from './crisis.js';
import { stepTraps, TRAPS_EACH } from './traps.js';
import { audit, isRoaming, msg, notify, record, round2, send } from './core.js';
import { RuleError, fail } from './errors.js';
import { stepEvents } from './events.js';
import { collectClues, shareEvidence } from './evidence.js';
import { initGoals, refreshTargets } from './goals.js';
import { eavesdrop, startInteraction, stepInteraction } from './interact.js';
import { stepMovement } from './movement.js';
import { phaseInfo, selfState, startPayload } from './payloads.js';
import { broadcastPhase, broadcastPlayers, callMeeting, flushThefts, noNews, startPreparation, stepPhase, stepTimers, stepVictory } from './phases.js';
import { assignRoles, ensureHeirloom, runtimeOf } from './roster.js';
import type { Match, Player } from './state.js';
import { fadeFootprints } from './traces.js';
import { accuse, broadcastTrial, castVote, endDefense, removeFromTrial, reportable } from './trial.js';
import { glancesFor } from '../world/glances.js';
import { buildSnapshot, isTrial, perceive } from './visibility.js';

const SEAT_COLORS = ['#c0392b', '#2e86c1', '#28a06a', '#d4a017', '#8e44ad', '#d9772b', '#17a2a2', '#c2528b', '#7f8c3a', '#5d6d9e', '#a0522d', '#4b4b4b'];
const MAX_CATCH_UP = 5;
const NONCE_MEMORY = 200;
const RATE = { burst: 14, perSecond: 6 };
const CHAT_RATE = { burst: 5, perSecond: 0.7 };

export class DeadwoodMatch implements MatchEngine {
  /** Exposed for tests and tooling inside the package; never leaves the server. */
  readonly state: Match;

  constructor(opts: MatchOptions, readonly world: World) {
    const m = createState(opts, world);
    this.state = m;
    seatPlayers(m);
    initGoals(m);
    startPreparation(m);
    ensureHeirloom(m);
    audit(m, 'start', null, null, { players: m.players.length, mode: m.settings.mode, roles: Object.fromEntries(m.players.map((p) => [p.id, p.role.id])) });
    sample(m);
  }

  get id(): string {
    return this.state.opts.id;
  }
  whereIs(playerId: PlayerId): WorldPos | null {
    return this.state.byId.get(playerId)?.pos ?? null;
  }
  get finished(): boolean {
    return this.state.finished;
  }

  input(playerId: PlayerId, input: MoveInput): void {
    const p = this.state.byId.get(playerId);
    if (!p || input.seq <= p.input.seq || !Number.isFinite(input.dx) || !Number.isFinite(input.dy)) return;
    p.input = { seq: input.seq, dx: input.dx, dy: input.dy };
  }

  command(playerId: PlayerId, cmd: MatchCommand): Ack {
    const m = this.state;
    const p = m.byId.get(playerId);
    if (!p) return { ok: false, error: msg('error.not_in_match') };
    const { nonce } = cmd.data;
    const cached = p.nonces.get(nonce);
    if (cached) return cached;
    if (!take(p.bucket, m.now, RATE) || (cmd.type === 'chat' && !take(p.chatBucket, m.now, CHAT_RATE))) {
      // Not remembered: the same command may be retried once there is room.
      return { ok: false, error: msg('error.rate_limited') };
    }
    const ack = this.run(p, cmd);
    p.nonces.set(nonce, ack);
    if (p.nonces.size > NONCE_MEMORY) p.nonces.delete(p.nonces.keys().next().value as string);
    flushSelf(m);
    return ack;
  }

  private run(p: Player, cmd: MatchCommand): Ack {
    const m = this.state;
    try {
      if (m.finished && cmd.type !== 'chat') fail('error.match_over');
      if (p.left) fail('error.left');
      switch (cmd.type) {
        case 'interact':
          startInteraction(m, p, cmd.data);
          break;
        case 'ability':
          useAbility(m, p, cmd.data);
          break;
        case 'report': {
          const victim = reportable(m, p, cmd.data.bodyId);
          if (m.winners) fail('error.not_now');
          record(m, 3, msg('timeline.reported', { name: p.name, victim: victim.name }), [p.id, victim.id], p.pos);
          callMeeting(m, { kind: 'body', by: p.id });
          break;
        }
        case 'sabotage':
          if (m.winners) fail('error.not_now');
          sabotage(m, p, cmd.data.kind);
          break;
        case 'accuse':
          accuse(m, p, cmd.data.targetId);
          break;
        case 'rest':
          endDefense(m, p);
          break;
        case 'vote':
          castVote(m, p, cmd.data.targetId);
          break;
        case 'chat':
          say(m, p, cmd.data);
          break;
        case 'share_evidence': {
          const rec = m.evidence.get(cmd.data.evidenceId);
          if (!p.alive) fail('error.dead');
          if (!isTrial(m)) fail('error.share_later');
          if (!rec || !p.evidence.has(rec.id)) return { ok: false, error: msg('error.evidence_not_yours') };
          if (rec.sharedBy) fail('error.already_shared');
          shareEvidence(m, p, rec);
          break;
        }
        case 'reload':
          fail('error.not_now');
          break;
        case 'emote':
          emote(m, p, cmd.data.cosmeticId);
          break;
      }
      return { ok: true };
    } catch (e) {
      if (e instanceof RuleError) return { ok: false, error: e.msg };
      throw e;
    }
  }

  setConnected(playerId: PlayerId, connected: boolean): void {
    const m = this.state;
    const p = m.byId.get(playerId);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    p.disconnectedAt = connected ? null : m.now;
    // The character stays where it is, standing still.
    p.input = { ...p.input, dx: 0, dy: 0 };
    // A fresh client counts its inputs from zero again.
    if (connected) p.input.seq = -1;
    audit(m, connected ? 'connected' : 'disconnected', p.id, null);
    broadcastPlayers(m);
  }

  tick(now: number): void {
    const m = this.state;
    if (m.finished) return;
    // After a stall the clock jumps ahead, so that deadlines already shown to players stay true.
    const behind = Math.floor((now - m.now) / SIM.TICK_MS);
    if (behind > MAX_CATCH_UP) m.now += (behind - MAX_CATCH_UP) * SIM.TICK_MS;
    for (let i = 0; i < Math.min(behind, MAX_CATCH_UP) && !m.finished; i++) step(m);
  }

  drain(): Outbound[] {
    const out = this.state.out;
    this.state.out = [];
    return out;
  }

  snapshot(playerId: PlayerId): Snapshot | null {
    const p = this.state.byId.get(playerId);
    return p && !this.state.finished ? buildSnapshot(this.state, p) : null;
  }

  startPayload(playerId: PlayerId): GameStart {
    const p = this.state.byId.get(playerId);
    if (!p) throw new Error(`Player ${playerId} is not in match ${this.id}`);
    return startPayload(this.state, p);
  }

  phase(): PhaseInfo {
    return phaseInfo(this.state);
  }
  result(): GameResult | null {
    return this.state.result;
  }
  drainAudit(): AuditEntry[] {
    const a = this.state.audit;
    this.state.audit = [];
    return a;
  }
}

function step(m: Match): void {
  m.now += SIM.TICK_MS;
  m.tickNo++;
  m.losCache.clear();
  for (const p of m.players) {
    if (!p.connected && !p.left && p.disconnectedAt !== null && m.now - p.disconnectedAt >= m.settings.rules.reconnectSeconds * 1000) leaveTown(m, p);
  }
  if (m.events.length > 0 && isRoaming(m) && stepEvents(m)) m.phaseDirty = true;
  for (const p of m.players) {
    stepMovement(m, p);
    if (!p.alive) continue;
    stepCasting(m, p);
    stepInteraction(m, p);
  }
  if (isRoaming(m) && !m.winners) {
    stepTraps(m);
    stepQueue(m);
    stepCrisis(m);
  }
  // A kill or a door may have changed what is visible since the start of the tick.
  m.losCache.clear();
  if (m.tickNo % 5 === 0) {
    discoverBodies(m);
    collectClues(m);
  }
  if (m.tickNo % 20 === 0) everySecond(m);
  if (m.now >= m.nextSampleAt) sample(m);
  stepVictory(m);
  stepPhase(m);
  if (m.phaseDirty) broadcastPhase(m);
  flushSelf(m);
}

function everySecond(m: Match): void {
  fadeFootprints(m);
  eavesdrop(m);
  flushThefts(m);
  if (isRoaming(m)) stepTimers(m);
  for (const p of m.players) {
    if (p.detainedUntil > 0 && p.detainedUntil <= m.now) {
      p.detainedUntil = 0;
      p.selfDirty = true;
    }
    if (p.carrying && p.carrying.until <= m.now) {
      if (dropBody(m, p)) notify(m, p, 'info', msg('notify.dropped_body'), { private: true, icon: 'drop' });
      p.carrying = null;
    }
  }
}

function flushSelf(m: Match): void {
  for (const p of m.players) {
    if (!p.selfDirty) continue;
    p.selfDirty = false;
    send(m, [p.id], 'game:self', selfState(m, p));
  }
}

function sample(m: Match): void {
  for (const p of m.players) m.tracks.get(p.id)?.push(Math.round(p.pos.x * 10), Math.round(p.pos.y * 10), p.pos.level, p.alive ? 1 : 0);
  m.nextSampleAt += 1000;
  // After a clock jump the missing seconds repeat the last position, keeping samples aligned with the timeline.
  while (m.nextSampleAt <= m.now) {
    for (const t of m.tracks.values()) t.push(...t.slice(-4));
    m.nextSampleAt += 1000;
  }
}

/** Never came back: the character takes the next stagecoach. No body, no evidence, no share of the victory. */
function leaveTown(m: Match, p: Player): void {
  dropBody(m, p);
  p.casting = null;
  p.interacting = null;
  p.trappedUntil = 0;
  p.alive = false;
  p.left = true;
  p.publiclyDead = true;
  p.publicRole ||= m.settings.rules.revealRoleOnDeath;
  p.frozen = false;
  p.selfDirty = true;
  removeFromTrial(m, p);
  audit(m, 'left', p.id, null);
  record(m, 2, msg('timeline.left', { name: p.name }), [p.id], p.pos);
  notify(m, m.players.filter((q) => q !== p), 'event', msg('notify.left_town', { name: p.name }), { icon: 'horse' });
  ensureHeirloom(m);
  refreshTargets(m);
  // Their unfinished work leaves with them.
  m.phaseDirty = true;
  broadcastPlayers(m);
  if (m.trial) broadcastTrial(m);
}

function emote(m: Match, p: Player, cosmeticId: string): void {
  const def = COSMETICS_BY_ID.get(cosmeticId);
  const anim = ANIMS.find((a) => a === def?.shape);
  if (!def || def.slot !== 'gesture' || !anim) return fail('error.no_gesture');
  if (!p.alive) return fail('error.dead');
  if (p.casting || p.interacting || p.hidden) return fail('error.busy');
  p.gesture = { anim: anim satisfies AnimId, until: m.now + 1800 };
  for (const q of m.players) {
    const seen = q === p || (!q.alive && m.settings.rules.ghosts) || perceive(m, q, p) === 'clear';
    if (!seen) continue;
    send(m, [q.id], 'game:cue', {
      kind: 'emote', x: round2(p.pos.x), y: round2(p.pos.y), level: p.pos.level, loudness: 0.5, muffled: false, actorId: p.id, ref: cosmeticId,
    });
  }
}

function take(b: { tokens: number; at: number }, now: number, rate: { burst: number; perSecond: number }): boolean {
  b.tokens = Math.min(rate.burst, b.tokens + ((now - b.at) / 1000) * rate.perSecond);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens--;
  return true;
}

function createState(opts: MatchOptions, world: World): Match {
  const root = new Rng(opts.secretSeed);
  const openDoors = new Set<string>();
  const { map } = world;
  return {
    opts, settings: opts.settings, map, world,
    rng: {
      events: root.fork('events'), evidence: root.fork('evidence'), news: root.fork('news'), errands: root.fork('errands'),
      abilities: root.fork('abilities'), misc: root.fork('misc'), ids: root.fork('ids'),
    },
    now: opts.now, start: opts.now, tickNo: 0,
    phase: 'LOBBY', round: 0, phaseStartedAt: opts.now, phaseEndsAt: opts.now, weather: 'clear', forecast: { weather: 'clear', event: null },
    players: [], byId: new Map(),
    interactables: new Map(map.interactables.map((i) => [i.id, i])), doors: new Map(map.doors.map((d) => [d.id, d])),
    openDoors, doorOpen: (id) => openDoors.has(id),
    bodies: [], evidence: new Map(), clues: [], placeLog: [], deeds: [], footprints: [], footprintSeq: 0, queue: [],
    burgled: new Map(), usedShared: new Map(), breakIns: new Map(), thefts: [], medicineStock: 2, pianoUntil: null, bellReadyAt: 0,
    paused: null, crisis: null, fuse: null, sabotageReadyAt: 0, traps: [], exposed: false, ruined: false, phaseDirty: false,
    trial: null, events: [], eventHistory: [], darkBuildings: new Set(), sightFactor: 1, footprintDecay: 1, news: noNews(0),
    shapeIds: new Map(), losCache: new Map(), glances: glancesFor(opts.settings.camera.view, world, (id) => openDoors.has(id)),
    chatLog: [], out: [], audit: [], timeline: [], phasesLog: [], tracks: new Map(), nextSampleAt: opts.now, printSalt: root.fork('prints').int(1, 0x7fffffff),
    finished: false, result: null, winners: null, curtainAt: 0,
  };
}

function seatPlayers(m: Match): void {
  const root = new Rng(m.opts.secretSeed);
  const seeds = m.opts.players;
  const roles = assignRoles(m.settings, seeds.map((p) => p.id), root.fork('roles'));
  const spawns = root.fork('spawns').shuffle(m.map.spawns);
  // Each sole pattern is worn by at least two people, so a print narrows the list but never closes it.
  const dress = root.fork('soles');
  const patterns = dress.shuffle([0, 1, 2, 3, 4, 5]).slice(0, Math.max(1, Math.min(6, Math.floor(seeds.length / 2))));
  const soles = dress.shuffle(seeds.map((_, i) => patterns[i % patterns.length] as number));
  seeds.forEach((s, seat) => {
    const role = ROLES_BY_ID[roles.get(s.id) as keyof typeof ROLES_BY_ID];
    const spot = spawns[seat % spawns.length] ?? m.map.plaza;
    const pos = m.world.nearestFree({ x: spot.x, y: spot.y, level: 0 });
    const p: Player = {
      id: s.id, name: s.name, appearance: s.appearance, color: SEAT_COLORS[seat % SEAT_COLORS.length] as string, seat, role, faction: role.faction,
      abilities: role.abilities.map(runtimeOf), alive: true, publiclyDead: false, publicRole: false, left: false, diedAt: null, cell: null,
      connected: true, disconnectedAt: null, pos, facing: 0, input: { seq: -1, dx: 0, dy: 0 }, moving: false, frozen: false,
      gesture: null, sitting: false, hidden: false, rest: null, vault: null, casting: null, interacting: null, carrying: null, carriedBody: null,
      sole: soles[seat] ?? 0, dollars: 5, items: new Map(), evidence: new Set(), goal: { targetId: null, progress: 0, goal: 1, done: false },
      errands: [], extraErrand: null, bells: m.settings.meetings.bells, trapsLeft: TRAPS_EACH, trapReadyAt: 0, trappedUntil: 0, chill: 0,
      protections: [], lastPatient: null, selfProtected: 0, blessing: null, framed: null,
      detainedUntil: 0, poison: null, tailing: null, building: m.world.buildingAt(pos), lastStep: { x: pos.x, y: pos.y },
      used: new Map(), deeds: new Map(), selfDirty: true, witnessed: 0, nonces: new Map(), bucket: { tokens: RATE.burst, at: m.now },
      chatBucket: { tokens: CHAT_RATE.burst, at: m.now }, losAt: 0, doorsSeen: [], sitSince: 0,
    };
    m.players.push(p);
    m.byId.set(p.id, p);
    m.tracks.set(p.id, []);
  });
}
