import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { BOT_NAMES, defaultSettings, randomAppearance } from '@deadwood/game-data';
import type { ChatMessage, CreateRoomCmd, JoinRoomCmd, RoomSettingsCmd, RoomState, RoomSummary, TeamCmd } from '@deadwood/protocol';
import { Rng, isShootout, minPlayersOf, teamsOf, type MatchSettings, type PlayerId } from '@deadwood/shared';
import { AccountsService } from '../accounts/accounts.service.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { ThrottleService } from '../auth/throttle.service.js';
import { randomToken, roomCode } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { cleanText } from '../common/text.js';
import { CosmeticsService } from '../cosmetics/cosmetics.service.js';
import { GameService } from '../game/game.service.js';
import type { MatchHost, MatchSink } from '../game/match-host.js';
import { levelProgress } from '../progression/progression.js';
import { ConnectionsService } from '../websocket/connections.service.js';
import { people, roomState, roomSummary, type Member, type Room } from './room.js';

const log = createLog('rooms');

export const ROOM_LIMITS = {
  maxRooms: 500,
  /** Time to come back to a lobby after losing the connection (page refresh, tunnel...). */
  lobbyGraceMs: 45_000,
  /** A silent host is replaced sooner: everybody is waiting for them. */
  hostGraceMs: 12_000,
  kickMs: 120_000,
  idleLobbyMs: 2 * 3600_000,
  idleFinishedMs: 30 * 60_000,
  sweepMs: 1000,
} as const;

/** Rooms live in this process' memory: they are short-lived and a match cannot outlive its process anyway. */
@Injectable()
export class RoomsService implements OnModuleInit, OnApplicationShutdown {
  private readonly rooms = new Map<string, Room>();
  private readonly byUser = new Map<PlayerId, Room>();
  private sweeper: NodeJS.Timeout | null = null;

  constructor(
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(AccountsService) private readonly accounts: AccountsService,
    @Inject(CosmeticsService) private readonly cosmetics: CosmeticsService,
    @Inject(ThrottleService) private readonly throttle: ThrottleService,
    @Inject(GameService) private readonly game: GameService,
  ) {}

  onModuleInit(): void {
    this.sweeper = setInterval(() => {
      try {
        this.sweep(Date.now());
      } catch (err) {
        log.error('sweep failed', { err });
      }
    }, ROOM_LIMITS.sweepMs).unref();
    this.cosmetics.events.on('appearance', (userId, appearance) => {
      const room = this.byUser.get(userId);
      const member = room?.members.get(userId);
      if (!room || !member || room.status === 'playing') return;
      member.appearance = appearance;
      this.broadcast(room);
    });
  }
  onApplicationShutdown(): void {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  // ---------------------------------------------------------------- queries

  get count(): number {
    return this.rooms.size;
  }
  list(): RoomSummary[] {
    const open = [...this.rooms.values()].filter((r) => r.isPublic && r.members.size > 0);
    const rank = { lobby: 0, finished: 1, playing: 2 } as const;
    return open.sort((a, b) => rank[a.status] - rank[b.status] || b.members.size - a.members.size).slice(0, 100).map(roomSummary);
  }
  /** For administrators: private rooms too, but never anything about roles. */
  overview(): (RoomSummary & { id: string; isPublic: boolean; hostId: string; matchId: string | null; createdAt: number })[] {
    return [...this.rooms.values()].map((r) => ({
      ...roomSummary(r), id: r.id, isPublic: r.isPublic, hostId: r.hostId, matchId: r.match?.id ?? null, createdAt: r.createdAt,
    }));
  }
  stateFor(userId: PlayerId): RoomState | null {
    const room = this.byUser.get(userId);
    return room ? roomState(room) : null;
  }
  /** The running match in which this user has a seat. */
  matchOf(userId: PlayerId): MatchHost {
    const match = this.byUser.get(userId)?.match;
    if (!match) throw new AppError(409, 'match.not_running');
    return match;
  }

  private roomOf(userId: PlayerId): Room {
    const room = this.byUser.get(userId);
    if (!room) throw new AppError(409, 'room.not_in_room');
    return room;
  }
  private hosted(userId: PlayerId): Room {
    const room = this.roomOf(userId);
    if (room.hostId !== userId) throw new AppError(403, 'room.host_only');
    return room;
  }
  private assertLobby(room: Room): void {
    if (room.status !== 'lobby') throw new AppError(409, 'room.not_in_lobby');
  }

  // ---------------------------------------------------------------- membership

  async create(userId: PlayerId, cmd: CreateRoomCmd): Promise<{ code: string }> {
    const name = cleanText(cmd.name);
    if (!name) throw new AppError(400, 'room.invalid_name');
    const passwordHash = cmd.password ? await hashPassword(cmd.password) : null;
    const member = await this.newMember(userId);
    // No awaits from here on: the checks and the insertion are one atomic step.
    if (this.rooms.size >= ROOM_LIMITS.maxRooms) throw new AppError(503, 'room.server_full');
    let code = roomCode();
    while (this.rooms.has(code)) code = roomCode();
    this.leaveCurrent(userId);
    const room: Room = {
      id: randomUUID(), code, name, isPublic: cmd.isPublic, passwordHash, hostId: userId, members: new Map(), createdAt: Date.now(),
      settings: defaultSettings(cmd.mode), status: 'lobby', match: null, lastResult: null, kicked: new Map(), activeAt: Date.now(), desertedAt: null,
    };
    this.rooms.set(code, room);
    this.enter(room, member);
    log.info('room created', { code, userId, isPublic: room.isPublic, mode: cmd.mode });
    return { code };
  }

  async join(userId: PlayerId, cmd: JoinRoomCmd, ip: string): Promise<{ code: string }> {
    const found = this.rooms.get(cmd.code);
    if (!found) throw new AppError(404, 'room.not_found');
    if (this.byUser.get(userId) === found) {
      this.resync(userId);
      return { code: found.code };
    }
    // Participants of the running match may come back without the password: they already proved it.
    const returning = found.match?.playerIds.includes(userId) ?? false;
    if (!returning) this.assertJoinable(found, userId);
    if (found.passwordHash && !returning) {
      if (!cmd.password) throw new AppError(403, 'room.password_required');
      await this.throttle.hit('room-password', `${found.id}:${ip}`, 10, 300);
      if (!(await verifyPassword(found.passwordHash, cmd.password))) throw new AppError(403, 'room.wrong_password');
    }
    const member = await this.newMember(userId);
    // The world may have changed during the awaits above, so everything is checked again.
    const room = this.rooms.get(cmd.code);
    if (!room || room !== found) throw new AppError(404, 'room.not_found');
    const stillReturning = room.match?.playerIds.includes(userId) ?? false;
    if (!stillReturning) this.assertJoinable(room, userId);
    if (this.byUser.get(userId) !== room) this.leaveCurrent(userId);
    this.enter(room, member);
    if (stillReturning) {
      room.match?.setConnected(userId, member.connected);
      this.resync(userId);
    }
    return { code: room.code };
  }
  private assertJoinable(room: Room, userId: PlayerId): void {
    if ((room.kicked.get(userId) ?? 0) > Date.now()) throw new AppError(403, 'room.kicked');
    if (room.status !== 'lobby') throw new AppError(409, 'room.in_progress');
    if (room.members.size >= room.settings.maxPlayers) throw new AppError(409, 'room.full');
  }

  private async newMember(userId: PlayerId): Promise<Member> {
    await this.cosmetics.refresh(userId);
    const user = await this.accounts.user(userId);
    const connected = this.connections.get(userId) !== undefined;
    return {
      id: userId, name: user.displayName, level: levelProgress(user.xp).level, appearance: user.appearance, ready: false, connected,
      synced: connected, disconnectedAt: connected ? null : Date.now(), platformId: user.platformId, isBot: false, team: null,
    };
  }
  private enter(room: Room, member: Member): void {
    // The socket may have dropped while the account was loading.
    member.connected = this.connections.get(member.id) !== undefined;
    member.disconnectedAt = member.connected ? null : Date.now();
    room.members.set(member.id, member);
    this.byUser.set(member.id, room);
    this.changed(room);
  }

  leave(userId: PlayerId): void {
    this.roomOf(userId);
    this.leaveCurrent(userId);
    this.connections.send(userId, 'room:state', null);
  }
  private leaveCurrent(userId: PlayerId): void {
    const room = this.byUser.get(userId);
    if (room) this.remove(room, userId);
  }
  /** Takes someone out. In a match the character stays in town, and its player may come back with the code. */
  private remove(room: Room, userId: PlayerId): void {
    room.members.delete(userId);
    this.byUser.delete(userId);
    room.match?.setConnected(userId, false);
    if (people(room).length === 0) {
      this.dispose(room, 'empty');
      return;
    }
    if (room.hostId === userId) this.promote(room);
    this.changed(room);
  }
  /** Longest-standing connected member first. */
  private promote(room: Room): void {
    const others = people(room).filter((m) => m.id !== room.hostId);
    const next = others.find((m) => m.connected) ?? others[0];
    if (!next) return;
    room.hostId = next.id;
    log.info('host migrated', { code: room.code, hostId: next.id });
  }

  // ---------------------------------------------------------------- host powers

  ready(userId: PlayerId, ready: boolean): void {
    const room = this.roomOf(userId);
    this.assertLobby(room);
    const member = room.members.get(userId);
    if (!member || member.ready === ready) return;
    member.ready = ready;
    this.changed(room);
  }
  settings(userId: PlayerId, { settings }: RoomSettingsCmd): void {
    const room = this.hosted(userId);
    this.assertLobby(room);
    if (settings.maxPlayers < room.members.size) throw new AppError(409, 'room.too_many_players', { players: room.members.size });
    room.settings = settings;
    const teams = teamsOf(settings.mode, settings.shootout);
    for (const m of room.members.values()) if (m.team !== null && m.team >= teams) m.team = null;
    this.changed(room);
  }
  kick(userId: PlayerId, targetId: PlayerId): void {
    const room = this.hosted(userId);
    this.assertLobby(room);
    const target = room.members.get(targetId);
    if (targetId === userId || !target) throw new AppError(404, 'room.unknown_player');
    if (target.isBot) return this.remove(room, targetId);
    room.kicked.set(targetId, Date.now() + ROOM_LIMITS.kickMs);
    this.connections.send(targetId, 'room:closed', { reason: { key: 'room.kicked' } });
    this.connections.send(targetId, 'room:state', null);
    this.remove(room, targetId);
  }
  addBots(userId: PlayerId, count: number): void {
    const room = this.hosted(userId);
    this.assertLobby(room);
    const seats = Math.min(count, room.settings.maxPlayers - room.members.size);
    if (seats <= 0) throw new AppError(409, 'room.full');
    const taken = new Set([...room.members.values()].map((m) => m.name));
    const rng = new Rng(randomToken(12));
    // As many names as a room has seats, so there is always one left.
    for (const name of rng.shuffle(BOT_NAMES.filter((n) => !taken.has(n))).slice(0, seats)) {
      // A UUID like any account: finished matches are stored with it, linked to nobody.
      const id = randomUUID();
      room.members.set(id, {
        id, name, level: 1, appearance: randomAppearance(rng), ready: true, connected: true, synced: false, disconnectedAt: null, platformId: null, isBot: true, team: null,
      });
    }
    this.changed(room);
  }
  /** Everybody picks their own side; the host may also move the others. */
  team(userId: PlayerId, { playerId, team }: TeamCmd): void {
    const room = playerId === userId ? this.roomOf(userId) : this.hosted(userId);
    this.assertLobby(room);
    const member = room.members.get(playerId);
    if (!member) throw new AppError(404, 'room.unknown_player');
    if (team !== null && team >= teamsOf(room.settings.mode, room.settings.shootout)) throw new AppError(409, 'room.no_such_team');
    member.team = team;
    this.changed(room);
  }
  transfer(userId: PlayerId, targetId: PlayerId): void {
    const room = this.hosted(userId);
    const target = room.members.get(targetId);
    if (!target || target.isBot || targetId === userId) throw new AppError(404, 'room.unknown_player');
    if (!target.connected) throw new AppError(409, 'room.player_offline');
    room.hostId = targetId;
    this.changed(room);
  }
  close(userId: PlayerId): void {
    this.closeRoom(this.hosted(userId), 'room.closed_by_host');
  }
  private closeRoom(room: Room, reasonKey: string): void {
    for (const id of [...room.members.keys()]) {
      this.connections.send(id, 'room:closed', { reason: { key: reasonKey } });
      this.connections.send(id, 'room:state', null);
      this.byUser.delete(id);
    }
    room.members.clear();
    this.dispose(room, reasonKey);
  }
  private dispose(room: Room, reason: string): void {
    if (room.match) this.game.abort(room.match, reason);
    room.match = null;
    this.rooms.delete(room.code);
    log.info('room disposed', { code: room.code, reason });
  }

  // ---------------------------------------------------------------- match

  start(userId: PlayerId): void {
    const room = this.hosted(userId);
    this.assertLobby(room);
    const present = [...room.members.values()].filter((m) => m.connected);
    const min = minPlayersOf(room.settings.mode);
    if (present.length < min) throw new AppError(409, 'room.not_enough_players', { min });
    const waiting = present.filter((m) => !m.ready && m.id !== room.hostId);
    if (waiting.length > 0) throw new AppError(409, 'room.not_ready', { count: waiting.length, names: waiting.map((m) => m.name).join(', ') });
    this.assertPlayable(room.settings, present.length);
    const { mode, shootout } = room.settings;
    const sides = isShootout(mode) ? teamsOf(mode, shootout) : 0;
    const taken = new Set(present.flatMap((m) => (m.team === null ? [] : [m.team])));
    if (sides - taken.size > present.filter((m) => m.team === null).length) throw new AppError(409, 'room.empty_team');

    // Whoever is offline right now does not get a seat; tell the others nothing they cannot see in room:state.
    for (const m of [...room.members.values()]) if (!m.connected) this.remove(room, m.id);
    const match = this.game.start({
      roomCode: room.code, roomName: room.name, settings: room.settings, sink: this.sinkFor(room),
      players: present.map(({ id, name, appearance, platformId, isBot, team }) => ({ id, name, appearance, platformId, isBot, team })),
      onFinished: (result) => {
        room.match = null;
        room.lastResult = result;
        room.status = 'finished';
        this.changed(room);
      },
      onCrashed: () => {
        room.match = null;
        this.toLobby(room);
        for (const id of room.members.keys()) this.connections.send(id, 'server:error', { error: { key: 'match.crashed' } });
      },
    });
    room.match = match;
    room.status = 'playing';
    room.lastResult = null;
    this.changed(room);
    for (const { id } of present) this.connections.send(id, 'game:start', match.startPayload(id));
    match.start();
  }
  private assertPlayable(settings: MatchSettings, players: number): void {
    if (players > settings.maxPlayers) throw new AppError(409, 'room.too_many_players', { players });
    const problem = this.game.validate(settings, players)[0];
    if (problem) throw new AppError(409, problem.key, problem.params);
  }
  /** Messages reach a player only while they sit in this very room, connected and synchronised. */
  private sinkFor(room: Room): MatchSink {
    const listening = (id: PlayerId): boolean => {
      const member = room.members.get(id);
      return member !== undefined && member.connected && member.synced;
    };
    return {
      listening,
      deliver: (id, message) => { if (listening(id)) this.connections.deliver(id, message); },
      state: (id, snapshot) => this.connections.sendVolatile(id, 'player:state', snapshot),
    };
  }

  rematch(userId: PlayerId): void {
    const room = this.hosted(userId);
    if (room.status !== 'finished') throw new AppError(409, 'room.not_finished');
    this.toLobby(room);
  }
  private toLobby(room: Room): void {
    room.status = 'lobby';
    room.lastResult = null;
    for (const member of room.members.values()) member.ready = member.isBot;
    this.changed(room);
    void this.refreshLevels(room);
  }
  /** The match that just ended changed levels. Cosmetic information, so it may arrive a moment later. */
  private async refreshLevels(room: Room): Promise<void> {
    try {
      for (const member of people(room)) {
        const { level } = await this.accounts.me(member.id);
        member.level = level;
      }
      if (this.rooms.get(room.code) === room) this.broadcast(room);
    } catch (err) {
      log.warn('levels not refreshed', { code: room.code, err });
    }
  }

  // ---------------------------------------------------------------- connection

  /** A new socket for this user. It hears nothing about the match until it asks for its state. */
  connected(userId: PlayerId): void {
    const room = this.byUser.get(userId);
    const member = room?.members.get(userId);
    if (!room || !member) return;
    const wasOffline = !member.connected;
    member.connected = true;
    member.synced = false;
    member.disconnectedAt = null;
    if (wasOffline) {
      room.match?.setConnected(userId, true);
      this.changed(room);
    }
  }
  disconnected(userId: PlayerId): void {
    const room = this.byUser.get(userId);
    const member = room?.members.get(userId);
    if (!room || !member) return;
    member.connected = false;
    member.synced = false;
    member.disconnectedAt = Date.now();
    room.match?.setConnected(userId, false);
    this.changed(room);
  }
  /** Answers player:reconnect: the room and, when there is one, the match as this player may know it. */
  resync(userId: PlayerId): void {
    const room = this.byUser.get(userId);
    this.connections.send(userId, 'room:state', room ? roomState(room) : null);
    const member = room?.members.get(userId);
    if (!room || !member) return;
    if (room.match?.playerIds.includes(userId)) this.connections.send(userId, 'game:start', room.match.startPayload(userId));
    else if (room.status === 'finished' && room.lastResult) this.connections.send(userId, 'game:result', room.lastResult);
    member.synced = true;
  }
  isPlaying(userId: PlayerId): string | null {
    return this.byUser.get(userId)?.match?.id ?? null;
  }

  // ---------------------------------------------------------------- lobby chat

  chat(userId: PlayerId, raw: string): void {
    const room = this.roomOf(userId);
    // During a match everybody talks through the engine, which knows who may hear whom.
    if (room.status === 'playing') throw new AppError(409, 'error.chat_channel');
    const text = cleanText(raw);
    const member = room.members.get(userId);
    if (!text || !member) throw new AppError(400, 'error.empty_text');
    room.activeAt = Date.now();
    const message: ChatMessage = { id: randomToken(8), channel: 'lobby', fromId: userId, fromName: member.name, text, at: Date.now() };
    for (const id of room.members.keys()) this.connections.send(id, 'chat:message', message);
  }

  // ---------------------------------------------------------------- upkeep

  private changed(room: Room): void {
    room.activeAt = Date.now();
    const deserted = !people(room).some((m) => m.connected);
    room.desertedAt = deserted ? room.desertedAt ?? Date.now() : null;
    this.broadcast(room);
  }
  private broadcast(room: Room): void {
    const state = roomState(room);
    for (const id of room.members.keys()) this.connections.send(id, 'room:state', state);
  }

  /** Once per second: expired absences, silent hosts, abandoned matches and forgotten rooms. */
  sweep(at: number): void {
    for (const room of [...this.rooms.values()]) {
      for (const [id, until] of room.kicked) if (until <= at) room.kicked.delete(id);
      if (room.status === 'playing') {
        const limit = room.settings.rules.reconnectSeconds * 1000;
        if (room.desertedAt !== null && at - room.desertedAt > limit) {
          this.closeRoom(room, 'room.abandoned');
          continue;
        }
      } else {
        for (const m of [...room.members.values()]) {
          if (m.disconnectedAt !== null && at - m.disconnectedAt > ROOM_LIMITS.lobbyGraceMs) this.remove(room, m.id);
        }
        if (!this.rooms.has(room.code)) continue;
        const idle = room.status === 'finished' ? ROOM_LIMITS.idleFinishedMs : ROOM_LIMITS.idleLobbyMs;
        if (at - room.activeAt > idle) {
          this.closeRoom(room, 'room.idle');
          continue;
        }
      }
      const host = room.members.get(room.hostId);
      const silent = host?.disconnectedAt != null && at - host.disconnectedAt > ROOM_LIMITS.hostGraceMs;
      if (silent && people(room).some((m) => m.connected)) {
        this.promote(room);
        this.changed(room);
      }
    }
  }
}
