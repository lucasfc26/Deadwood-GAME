import { COSMETICS_BY_ID, REWARD_IDS, REWARD_RULES, type RewardId } from '@deadwood/game-data';
import type { Ack, AimInput, GameResult, GameStart, MoveInput, PhaseInfo, Snapshot } from '@deadwood/protocol';
import {
  ANIMS, BANDITS, GUN, Rng, SHERIFFS, SIM, facingFromVector, isShootout, teamsOf, vaultAt, type FactionId, type Msg, type Phase, type PlayerId, type WorldPos,
} from '@deadwood/shared';
import type { AuditEntry, MatchCommand, MatchEngine, MatchOptions, Outbound, World } from '../contracts.js';
import { RuleError, fail } from '../match/errors.js';
import { withinReach } from '../match/interact.js';
import { glancesFor } from '../world/glances.js';
import { walk } from '../world/stairs.js';
import { ANTICS, stepRest } from './antics.js';
import { aimGun, reload, stepReload } from './guns.js';
import { paceOf, stepHostage, stepUntying, touchHostage } from './rescue.js';
import { comeback, deploy, findGrounds, findHaven, placeHostages, seatTeams } from './setup.js';
import { board, dist, everyone, fit, friends, msg, note, notify, record, scores, send, type Shooter, type Shootout } from './state.js';
import { isFrozen, phaseInfo, publicPlayers, selfState, snapshot, startPayload } from './views.js';

const SEAT_COLORS = ['#c0392b', '#2e86c1', '#28a06a', '#d4a017', '#8e44ad', '#d9772b', '#17a2a2', '#c2528b', '#7f8c3a', '#5d6d9e', '#a0522d', '#4b4b4b'];
const MAX_CATCH_UP = 5;
const NONCE_MEMORY = 200;
const RATE = { burst: 14, perSecond: 6 };
const CHAT_RATE = { burst: 5, perSecond: 0.7 };
const COUNTDOWN_MS = 7000;
const HEARING = 12;
/** Shorter fights than this pay in proportion: losing on purpose over and over must not beat playing. */
const FULL_PAY_MS = 4 * 60_000;
const OPEN = (): boolean => true;
const clean = (s: string): string => s.replace(/[\p{Cc}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);

/**
 * Bang Bang and Rescue. No secrets here beyond where people are: the server still decides every shot, and tells each
 * player only what they can see.
 */
export class ShootoutMatch implements MatchEngine {
  /** Exposed for tests; never leaves the server. */
  readonly state: Shootout;

  constructor(opts: MatchOptions, readonly world: World) {
    this.state = create(opts, world);
    deploy(this.state);
    note(this.state, 'start', null, null, { mode: this.state.mode, teams: this.state.teams, settings: { ...opts.settings.shootout } });
    sample(this.state);
  }

  get id(): string {
    return this.state.opts.id;
  }
  get finished(): boolean {
    return this.state.finished;
  }
  whereIs(id: PlayerId): WorldPos | null {
    return this.state.byId.get(id)?.pos ?? null;
  }
  input(id: PlayerId, input: MoveInput): void {
    const p = this.state.byId.get(id);
    if (!p || input.seq <= p.input.seq || !Number.isFinite(input.dx) || !Number.isFinite(input.dy)) return;
    p.input = { seq: input.seq, dx: input.dx, dy: input.dy };
  }
  aim(id: PlayerId, input: AimInput): void {
    const p = this.state.byId.get(id);
    if (p && !p.left && !this.state.finished) aimGun(this.state, p, input);
  }

  command(id: PlayerId, cmd: MatchCommand): Ack {
    const m = this.state;
    const p = m.byId.get(id);
    if (!p) return { ok: false, error: msg('error.not_in_match') };
    const cached = p.nonces.get(cmd.data.nonce);
    if (cached) return cached;
    if (!take(p.bucket, m.now, RATE) || (cmd.type === 'chat' && !take(p.chatBucket, m.now, CHAT_RATE))) return { ok: false, error: msg('error.rate_limited') };
    let ack: Ack = { ok: true };
    try {
      run(m, p, cmd);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      ack = { ok: false, error: e.msg };
    }
    p.nonces.set(cmd.data.nonce, ack);
    if (p.nonces.size > NONCE_MEMORY) p.nonces.delete(p.nonces.keys().next().value as string);
    return ack;
  }

  setConnected(id: PlayerId, connected: boolean): void {
    const m = this.state;
    const p = m.byId.get(id);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    p.disconnectedAt = connected ? null : m.now;
    p.aimingSince = null;
    p.input = { seq: connected ? -1 : p.input.seq, dx: 0, dy: 0 };
    note(m, connected ? 'connected' : 'disconnected', p, null);
    send(m, everyone(m), 'game:players', publicPlayers(m));
  }

  tick(now: number): void {
    const m = this.state;
    if (m.finished) return;
    const behind = Math.floor((now - m.now) / SIM.TICK_MS);
    if (behind > MAX_CATCH_UP) m.now += (behind - MAX_CATCH_UP) * SIM.TICK_MS;
    for (let i = 0; i < Math.min(behind, MAX_CATCH_UP) && !m.finished; i++) step(m);
  }
  drain(): Outbound[] {
    const out = this.state.out;
    this.state.out = [];
    return out;
  }
  snapshot(id: PlayerId): Snapshot | null {
    const p = this.state.byId.get(id);
    return p && !this.state.finished ? snapshot(this.state, p) : null;
  }
  startPayload(id: PlayerId): GameStart {
    const p = this.state.byId.get(id);
    if (!p) throw new Error(`Player ${id} is not in match ${this.id}`);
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

// ------------------------------------------------------------------ commands

function run(m: Shootout, p: Shooter, cmd: MatchCommand): void {
  if (m.finished && cmd.type !== 'chat') fail('error.match_over');
  if (p.left) fail('error.left');
  switch (cmd.type) {
    case 'chat': return say(m, p, cmd.data.channel, clean(cmd.data.text));
    case 'reload':
      if (!reload(m, p)) fail('error.not_now');
      return;
    case 'interact': return touch(m, p, cmd.data.targetId);
    case 'emote': return emote(m, p, cmd.data.cosmeticId);
    default: fail('error.not_now');
  }
}

function touch(m: Shootout, p: Shooter, id: string): void {
  if (m.phase !== 'DAY') return fail('error.not_now');
  if (!fit(p)) return fail('error.dead');
  if (p.untying || p.vault) return fail('error.busy');
  const hostage = m.hostages.find((h) => h.id === id);
  if (hostage) return touchHostage(m, p, hostage);
  const item = m.map.interactables.find((i) => i.id === id);
  if (!item) return fail('error.no_such_thing');
  const antic = ANTICS[item.kind];
  if (antic) {
    if (item.level !== p.pos.level || !withinReach(m.world, p.pos, item, m.doorOpen)) return fail('error.too_far');
    return antic(m, p, item);
  }
  if (item.kind !== 'door' || !item.refId) return fail('error.no_such_thing');
  if (!withinReach(m.world, p.pos, item, m.doorOpen)) return fail('error.too_far');
  const door = m.map.doors.find((d) => d.id === item.refId);
  if (!door || door.kind === 'vault') return fail('error.door_locked');
  const open = m.openDoors.has(door.id);
  if (open) {
    const mid = door.side === 'N' ? { x: door.x + 0.5, y: door.y } : { x: door.x, y: door.y + 0.5 };
    if ([...m.players.filter((q) => !q.out), ...m.hostages].some((q) => q.pos.level === door.level && dist(q.pos, mid) < 0.62)) return fail('error.door_blocked');
    m.openDoors.delete(door.id);
  } else m.openDoors.add(door.id);
  for (const q of m.players) {
    const d = dist(q.pos, item);
    if (d > HEARING) continue;
    const walls = m.world.wallsBetween(q.pos, p.pos, m.doorOpen);
    send(m, [q.id], 'game:cue', { kind: open ? 'door_close' : 'door_open', x: item.x, y: item.y, level: item.level, loudness: Math.max(0.1, 1 - d / HEARING), muffled: walls > 0 });
  }
}

function emote(m: Shootout, p: Shooter, id: string): void {
  const def = COSMETICS_BY_ID.get(id);
  const anim = ANIMS.find((a) => a === def?.shape);
  if (!def || def.slot !== 'gesture' || !anim) return fail('error.no_gesture');
  if (!fit(p)) return fail('error.dead');
  p.gesture = { anim, until: m.now + 1800 };
  const seen = m.players.filter((q) => q === p || q.out || (q.pos.level === p.pos.level && dist(q.pos, p.pos) < SIM.DAY_SIGHT && m.world.lineOfSight(q.pos, p.pos, m.doorOpen)));
  send(m, seen.map((q) => q.id), 'game:cue', { kind: 'emote', x: p.pos.x, y: p.pos.y, level: p.pos.level, loudness: 0.5, muffled: false, actorId: p.id, ref: id });
}

/** gang: the team. near: whoever is within earshot, friend or foe. dead: ghosts. */
function say(m: Shootout, p: Shooter, channel: string, text: string): void {
  if (!text) return fail('error.empty_text');
  let to: Shooter[];
  if (p.out) {
    if (channel !== 'dead') return fail('error.chat_dead');
    to = m.players.filter((q) => q.out);
  } else if (channel === 'gang') {
    if (m.teams === 0) return fail('error.chat_no_gang');
    to = m.players.filter((q) => friends(p, q));
  } else if (channel === 'near') to = m.players.filter((q) => q.out || dist(p.pos, q.pos) <= HEARING);
  else return fail(channel === 'dead' ? 'error.chat_alive' : 'error.chat_channel');
  const ids = to.map((q) => q.id);
  const message = { id: `c_${++m.ids}`, channel: channel as 'near' | 'gang' | 'dead', fromId: p.id, fromName: p.name, text, at: m.now };
  m.chatLog.push({ msg: message, to: new Set(ids) });
  if (m.chatLog.length > 300) m.chatLog.shift();
  note(m, 'chat', p, null, { channel, text });
  send(m, ids, 'chat:message', message);
}

function take(b: { tokens: number; at: number }, now: number, rate: { burst: number; perSecond: number }): boolean {
  b.tokens = Math.min(rate.burst, b.tokens + ((now - b.at) / 1000) * rate.perSecond);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens--;
  return true;
}

// ------------------------------------------------------------------ simulation

function step(m: Shootout): void {
  m.now += SIM.TICK_MS;
  m.tickNo++;
  if (m.phase === 'PREPARATION' && m.now >= m.phaseEndsAt) setPhase(m, 'DAY', m.settings.shootout.minutes * 60_000);
  for (const p of m.players) {
    if (!p.connected && !p.left && p.disconnectedAt !== null && m.now - p.disconnectedAt >= m.settings.rules.reconnectSeconds * 1000) leave(m, p);
    if (p.downUntil > 0 && m.now >= p.downUntil) rise(m, p);
    move(m, p);
    stepRest(m, p);
    stepReload(m, p);
    stepUntying(m, p);
    p.past.push({ t: m.now, x: p.rest?.x ?? p.pos.x, y: p.rest?.y ?? p.pos.y, level: p.pos.level });
    if (p.past.length > 10) p.past.shift();
  }
  let rescuer: { by: Shooter; hostage: string } | null = null;
  for (const h of m.hostages) {
    const by = stepHostage(m, h);
    if (by) rescuer = { by, hostage: h.name };
  }
  if (m.now >= m.nextSampleAt) sample(m);
  if (m.scoreDirty) {
    m.scoreDirty = false;
    send(m, everyone(m), 'shootout:state', board(m));
  }
  for (const p of m.players) {
    if (!p.selfDirty) continue;
    p.selfDirty = false;
    send(m, [p.id], 'game:self', selfState(m, p));
  }
  judge(m, rescuer);
}

function setPhase(m: Shootout, phase: Phase, ms: number): void {
  m.phase = phase;
  m.phaseStartedAt = m.now;
  m.phaseEndsAt = m.now + ms;
  send(m, everyone(m), 'game:phase', phaseInfo(m));
}

function move(m: Shootout, p: Shooter): void {
  p.moving = false;
  if (p.vault) {
    const { k, x, y, level } = vaultAt(p.vault, m.now);
    p.pos = { x, y, level };
    p.facing = facingFromVector(p.vault.way.x, p.vault.way.y);
    if (k >= 1) p.vault = null;
    return;
  }
  const { dx, dy } = p.input;
  const len = Math.hypot(dx, dy);
  if (len < 0.05 || p.left || isFrozen(m, p)) return;
  if (p.untying) {
    // A key still held when the ropes are grabbed must not let go of them at once.
    if (m.now - p.untying.startedAt < 250) return;
    p.untying = null;
    m.scoreDirty = true;
  }
  const k = len > 1 ? 1 / len : 1;
  const next = walk(m.world, p.pos, { x: dx * k, y: dy * k }, SIM.WALK_SPEED * paceOf(m, p), SIM.TICK_MS, p.out ? OPEN : m.doorOpen);
  p.moving = dist(next, p.pos) > 0.005;
  if (p.aimingSince === null) p.facing = facingFromVector(dx, dy);
  p.pos = next;
}

/** Back on their feet somewhere else or, without lives, out of the body for good. */
function rise(m: Shootout, p: Shooter): void {
  p.downUntil = 0;
  p.nextShotAt = 0;
  if (p.lives === 0) {
    m.bodies.push({ id: `body_${p.seat}`, player: p, pos: { ...p.pos } });
    dismiss(m, p);
    return;
  }
  p.pos = comeback(m, p);
  p.past = [];
  p.ammo = m.settings.shootout.magazine;
  p.shieldUntil = m.now + GUN.SHIELD_MS;
}
function dismiss(m: Shootout, p: Shooter): void {
  p.out = true;
  p.lives = 0;
  p.downUntil = 0;
  p.aimingSince = null;
  p.untying = null;
  p.rest = null;
  p.vault = null;
  p.selfDirty = true;
  m.scoreDirty = true;
  send(m, everyone(m), 'game:players', publicPlayers(m));
}
function leave(m: Shootout, p: Shooter): void {
  p.left = true;
  note(m, 'left', p, null);
  record(m, 2, msg('timeline.left', { name: p.name }), [p.id], p.pos);
  notify(m, m.players.filter((q) => q !== p), 'event', msg('notify.left_town', { name: p.name }), 'horse');
  dismiss(m, p);
}

function sample(m: Shootout): void {
  for (const p of m.players) m.tracks.get(p.id)?.push(Math.round(p.pos.x * 10), Math.round(p.pos.y * 10), p.pos.level, fit(p) ? 1 : 0);
  m.nextSampleAt += 1000;
  while (m.nextSampleAt <= m.now) {
    for (const t of m.tracks.values()) t.push(...t.slice(-4));
    m.nextSampleAt += 1000;
  }
}

// ------------------------------------------------------------------ the end

const teamName = (team: number): Msg => msg(`team.${team}` as 'team.0');

function judge(m: Shootout, rescuer: { by: Shooter; hostage: string } | null): void {
  if (m.phase === 'FINISHED') return;
  if (rescuer) return finish(m, SHERIFFS, msg('victory.rescued', { name: rescuer.by.name, hostage: rescuer.hostage }));
  const standing = new Set(m.players.filter((p) => !p.left && p.lives > 0).map((p) => p.team));
  const timeUp = m.phase === 'DAY' && m.now >= m.phaseEndsAt;
  if (m.mode === 'rescue') {
    if (standing.size === 0) return finish(m, null, msg('victory.nobody'));
    if (!standing.has(SHERIFFS)) return finish(m, BANDITS, msg('victory.bandits_shootout'));
    if (!standing.has(BANDITS)) return finish(m, SHERIFFS, msg('victory.sheriffs_shootout'));
    if (timeUp) finish(m, BANDITS, msg('victory.bandits_time'));
    return;
  }
  const named = (team: number, alone: 'victory.last_standing' | 'victory.duel_points', group: 'victory.team_standing' | 'victory.duel_points_team'): Msg =>
    m.teams === 0 ? msg(alone, { name: m.players.find((p) => p.team === team)?.name ?? '' }) : { key: group, params: { team: teamName(team) } };
  if (standing.size === 0) return finish(m, null, msg('victory.nobody'));
  const only = standing.size === 1 ? [...standing][0]! : null;
  if (only !== null) return finish(m, only, named(only, 'victory.last_standing', 'victory.team_standing'));
  if (!timeUp) return;
  // Lives left first, then people brought down. Uneven teams are compared per head.
  const totals = [...standing].map((team) => {
    const mates = m.players.filter((p) => p.team === team);
    const mean = (of: (p: Shooter) => number): number => mates.reduce((s, p) => s + of(p), 0) / mates.length;
    return { team, lives: mean((p) => p.lives), kills: mean((p) => p.kills) };
  }).sort((a, b) => b.lives - a.lives || b.kills - a.kills);
  const [first, second] = totals;
  if (!first || (second && first.lives === second.lives && first.kills === second.kills)) return finish(m, null, msg('victory.duel_draw'));
  finish(m, first.team, named(first.team, 'victory.duel_points', 'victory.duel_points_team'));
}

function finish(m: Shootout, winner: number | null, reason: Msg): void {
  record(m, 3, reason, [], m.map.plaza);
  setPhase(m, 'FINISHED', 0);
  m.finished = true;
  const won = (p: Shooter): boolean => winner !== null && p.team === winner && !p.left;
  const faction = (p: Shooter): FactionId => (m.mode === 'bang' ? 'NEUTRAL' : p.team === SHERIFFS ? 'TOWN' : 'GANG');
  const share = Math.min(1, (m.now - m.start) / FULL_PAY_MS);
  const rewards = (p: Shooter): GameResult['players'][number]['rewards'] => {
    if (p.left) return { dollars: 0, xp: 0, breakdown: [] };
    const deeds: Partial<Record<RewardId, number>> = { duel: 1, duel_won: won(p) ? 1 : 0, takedown: p.kills, rescue: p.rescues };
    const breakdown = REWARD_IDS.flatMap((id) => {
      const rule = REWARD_RULES[id];
      const count = Math.min(rule.max, deeds[id] ?? 0);
      return count > 0 ? [{ text: msg(rule.textKey, { count }), dollars: Math.round(rule.dollars * count * share), xp: Math.round(rule.xp * count * share) }] : [];
    });
    return { dollars: breakdown.reduce((s, b) => s + b.dollars, 0), xp: breakdown.reduce((s, b) => s + b.xp, 0), breakdown };
  };
  m.result = {
    matchId: m.opts.id,
    winners: {
      factions: winner === null ? [] : m.mode === 'bang' ? ['NEUTRAL'] : [winner === SHERIFFS ? 'TOWN' : 'GANG'],
      players: m.players.filter(won).map((p) => p.id), reason,
    },
    players: m.players.map((p) => ({
      id: p.id, name: p.name, role: selfState(m, p).role, faction: faction(p), survived: p.lives > 0, won: won(p), objectives: [], rewards: rewards(p),
    })),
    timeline: m.timeline,
    replay: { stepMs: 1000, phases: [{ phase: 'DAY', round: 1, from: 0, to: m.now - m.start }], tracks: Object.fromEntries(m.tracks) },
    secretSeed: m.opts.secretSeed,
    shootout: { mode: m.mode, teams: m.teams, winner, scores: scores(m) },
  };
  note(m, 'finish', null, null, { winner, reason: reason.key });
  send(m, everyone(m), 'game:result', m.result);
}

// ------------------------------------------------------------------ creation

function create(opts: MatchOptions, world: World): Shootout {
  const { settings } = opts;
  if (!isShootout(settings.mode)) throw new Error(`${settings.mode} is not a shootout`);
  const root = new Rng(opts.secretSeed);
  const openDoors = new Set<string>();
  const isOpen = (id: string): boolean => openDoors.has(id);
  const teams = teamsOf(settings.mode, settings.shootout);
  const sides = seatTeams(opts.players, teams, root.fork('teams'));
  const haven = settings.mode === 'rescue' ? findHaven(world) : null;
  const hostages = haven ? placeHostages(world, haven.building, root.fork('hostages')) : [];
  if (settings.mode === 'rescue' && hostages.length < 2) throw new Error('No houses for the hostages in this town');
  const players = opts.players.map((s, seat): Shooter => {
    const team = sides.get(s.id)!;
    return {
      id: s.id, name: s.name, appearance: s.appearance, seat, team, color: SEAT_COLORS[(settings.mode === 'rescue' ? 1 - team : team) % SEAT_COLORS.length]!,
      pos: { ...world.map.plaza, level: 0 }, facing: 0, input: { seq: -1, dx: 0, dy: 0 }, moving: false, past: [], aimingSince: null, angle: 0,
      ammo: settings.shootout.magazine, nextShotAt: 0, reloadUntil: 0, shieldUntil: 0, downUntil: 0, lives: settings.shootout.lives, kills: 0, falls: 0, rescues: 0,
      out: false, left: false, connected: true, disconnectedAt: null, gesture: null, rest: null, restSince: -1e9, vault: null, untying: null, nonces: new Map(),
      bucket: { tokens: RATE.burst, at: opts.now }, chatBucket: { tokens: CHAT_RATE.burst, at: opts.now }, selfDirty: false,
    };
  });
  return {
    opts, mode: settings.mode, settings, teams, world, map: world.map,
    rng: { shots: root.fork('shots'), spawns: root.fork('spawns'), misc: root.fork('misc') },
    now: opts.now, start: opts.now, tickNo: 0, phase: 'PREPARATION', phaseStartedAt: opts.now, phaseEndsAt: opts.now + COUNTDOWN_MS,
    weather: root.fork('weather').pick(['clear', 'clear', 'windy', 'dusty'] as const),
    players, byId: new Map(players.map((p) => [p.id, p])), hostages, haven, grounds: findGrounds(world, root.fork('grounds')),
    openDoors, doorOpen: isOpen, glances: glancesFor(settings.camera.view, world, isOpen), bodies: [], out: [], audit: [], chatLog: [], timeline: [],
    tracks: new Map(players.map((p) => [p.id, []])), nextSampleAt: opts.now, ids: 0, bellReadyAt: 0, scoreDirty: false, finished: false, result: null,
  };
}
