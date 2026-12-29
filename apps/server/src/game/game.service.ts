import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createBot, type MatchPlayerSeed } from '@deadwood/game-core';
import type { GameResult } from '@deadwood/protocol';
import { Rng, sizedSeed, townSizeFor, type MatchSettings, type Msg } from '@deadwood/shared';
import { now } from '../common/clock.js';
import { randomToken } from '../common/crypto.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import type { FinishedMatch } from '../persistence/store.js';
import { PLATFORM, type Platform } from '../platform/platform.js';
import { ENGINE, type EngineFactory } from './engine.js';
import { MatchHost, type MatchSink } from './match-host.js';
import { MatchRecorderService } from './match-recorder.service.js';
import type { TickSummary } from './tick-stats.js';

const log = createLog('game');

export interface MatchRequest {
  roomCode: string;
  roomName: string;
  settings: MatchSettings;
  players: (MatchPlayerSeed & { platformId: string | null; isBot: boolean })[];
  sink: MatchSink;
  /** The match is over and its result has been delivered. */
  onFinished(result: GameResult): void;
  /** The match died of an internal error. */
  onCrashed(): void;
}
export interface MatchOverview {
  matchId: string;
  roomCode: string;
  players: number;
  startedAt: Date;
  phase: string;
  round: number;
  tick: TickSummary;
}
interface Running {
  host: MatchHost;
  request: MatchRequest;
  townSeed: string;
}

/** Starts, tracks and disposes of matches. Knows nothing about rooms beyond what a request carries. */
@Injectable()
export class GameService implements OnApplicationShutdown {
  private readonly running = new Map<string, Running>();

  constructor(
    @Inject(ENGINE) private readonly engine: EngineFactory,
    @Inject(MatchRecorderService) private readonly recorder: MatchRecorderService,
    @Inject(PLATFORM) private readonly platform: Platform,
  ) {}

  validate(settings: MatchSettings, players: number): Msg[] {
    return this.engine.validate(settings, players);
  }

  start(request: MatchRequest): MatchHost {
    const id = randomUUID();
    // Two independent draws: the public town seed must say nothing about roles and events.
    const townSeed = sizedSeed(randomToken(12), townSizeFor(request.settings.map, request.players.length));
    const secretSeed = randomToken(32);
    const started = performance.now();
    let host: MatchHost;
    const people = request.players.filter((p) => !p.isBot);
    const alone = people.length === 1 ? (people[0]?.id ?? null) : null;
    try {
      const engine = this.engine.create({
        id, townSeed, secretSeed, settings: structuredClone(request.settings), now: now(),
        players: request.players.map(({ id: playerId, name, appearance, team }) => ({ id: playerId, name, appearance, team: team ?? null })),
      });
      host = new MatchHost(engine, request.players.map((p) => p.id), request.sink, {
        finished: (h, result) => this.finished(h, result),
        crashed: (h) => this.crashed(h),
      }, request.players.filter((p) => p.isBot).map((p) => createBot(p.id, engine.startPayload(p.id), engine, new Rng(randomToken(12)), alone)));
    } catch (err) {
      log.error('match could not be created', { roomCode: request.roomCode, err });
      throw new AppError(500, 'match.start_failed');
    }
    this.running.set(id, { host, request, townSeed });
    this.platform.matchStarted(id, request.players.flatMap((p) => p.platformId ?? []), { mode: request.settings.mode, players: request.players.length });
    log.info('match started', {
      matchId: id, roomCode: request.roomCode, mode: request.settings.mode, players: request.players.length, setupMs: Math.round(performance.now() - started),
    });
    return host;
  }

  /** Stops a match without a result: nothing is persisted and nobody is rewarded. */
  abort(host: MatchHost, reason: string): void {
    if (!this.running.delete(host.id)) return;
    host.stop();
    this.platform.matchAborted(host.id);
    log.info('match aborted', { matchId: host.id, reason });
  }

  private crashed(host: MatchHost): void {
    const match = this.running.get(host.id);
    this.running.delete(host.id);
    this.platform.matchAborted(host.id);
    match?.request.onCrashed();
  }

  private finished(host: MatchHost, result: GameResult): void {
    const match = this.running.get(host.id);
    if (!match) return;
    this.running.delete(host.id);
    log.info('match finished', { matchId: host.id, rounds: host.round, winners: result.winners.factions, tick: host.stats.summary() });
    match.request.onFinished(result);
    // Assembled in a later turn: whatever goes wrong while filing the paperwork must not reach the players.
    setImmediate(() => {
      try {
        void this.recorder.save(this.toRecord(match, result));
      } catch (err) {
        log.error('match could not be recorded', { matchId: host.id, err });
      }
    });
  }

  private toRecord({ host, request, townSeed }: Running, result: GameResult): FinishedMatch {
    return {
      id: host.id,
      roomCode: request.roomCode,
      roomName: request.roomName,
      mode: request.settings.mode,
      settings: request.settings,
      townName: this.engine.townName(townSeed),
      townSeed,
      secretSeed: result.secretSeed,
      startedAt: host.startedAt,
      endedAt: new Date(),
      rounds: host.round,
      winnerFactions: result.winners.factions,
      reason: result.winners.reason,
      players: result.players.map((p) => {
        const seat = request.players.findIndex((s) => s.id === p.id);
        const seed = request.players[seat];
        if (!seed) throw new Error(`result mentions unknown player ${p.id}`);
        return {
          userId: p.id, seat, name: seed.name, appearance: seed.appearance, role: p.role, faction: p.faction, survived: p.survived, won: p.won,
          days: p.survived ? host.round : Math.max(0, (host.deathRound.get(p.id) ?? host.round) - 1),
          dollars: p.rewards.dollars, xp: p.rewards.xp, breakdown: p.rewards.breakdown, objectives: p.objectives,
        };
      }),
      events: result.timeline,
      evidence: [...host.evidence.values()],
      audit: host.audit,
    };
  }

  overview(): MatchOverview[] {
    return [...this.running.values()].map(({ host, request }) => ({
      matchId: host.id, roomCode: request.roomCode, players: request.players.length, startedAt: host.startedAt,
      phase: host.engine.phase().phase, round: host.round, tick: host.stats.summary(),
    }));
  }

  onApplicationShutdown(): void {
    for (const { host } of [...this.running.values()]) this.abort(host, 'server shutdown');
  }
}
