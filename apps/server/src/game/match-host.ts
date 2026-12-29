import { BOT_THINK_MS, type AuditEntry, type BotMind, type MatchCommand, type MatchEngine, type Outbound } from '@deadwood/game-core';
import type { Ack, AimInput, GameResult, GameStart, MoveInput, Snapshot } from '@deadwood/protocol';
import { SIM, type PlayerId } from '@deadwood/shared';
import { now } from '../common/clock.js';
import { INTERNAL_ERROR } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import type { FinishedEvidence } from '../persistence/store.js';
import { TickStats } from './tick-stats.js';

const log = createLog('match');
/** After a stall longer than this, skip ahead: the engine caps its catch-up at 5 steps anyway. */
const MAX_BEHIND_MS = 5 * SIM.TICK_MS;
/** One bad tick may be a one-off; this many in a row means the match is beyond repair. */
const MAX_CONSECUTIVE_ERRORS = 20;
const THINK_EVERY = Math.round(BOT_THINK_MS / SIM.TICK_MS);

export interface MatchSink {
  /** Is this player here, connected and synchronised? */
  listening(playerId: PlayerId): boolean;
  deliver(playerId: PlayerId, message: Outbound): void;
  state(playerId: PlayerId, snapshot: Snapshot): void;
}
export interface MatchHooks {
  finished(host: MatchHost, result: GameResult): void;
  crashed(host: MatchHost, err: unknown): void;
}

/**
 * Runs one engine: a self-correcting 20 Hz loop, delivery of what the engine produced and collection of what will be
 * persisted. Every call into the engine is fenced, so a match can only break itself.
 */
export class MatchHost {
  readonly stats = new TickStats();
  readonly startedAt = new Date();
  readonly audit: AuditEntry[] = [];
  readonly evidence = new Map<string, FinishedEvidence>();
  /** Round in which each dead player died. */
  readonly deathRound = new Map<PlayerId, number>();
  round = 1;

  private timer: NodeJS.Timeout | null = null;
  private nextAt = now();
  private errors = 0;
  private stopped = false;
  private steps = 0;
  private readonly brokenBots = new Set<PlayerId>();
  private readonly resultSentTo = new Set<PlayerId>();

  constructor(
    readonly engine: MatchEngine,
    readonly playerIds: readonly PlayerId[],
    private readonly sink: MatchSink,
    private readonly hooks: MatchHooks,
    private readonly bots: readonly BotMind[] = [],
  ) {}

  get id(): string {
    return this.engine.id;
  }
  get running(): boolean {
    return !this.stopped;
  }

  start(): void {
    this.nextAt = now() + SIM.TICK_MS;
    this.schedule();
  }
  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => this.loop(), Math.max(0, this.nextAt - now()));
  }

  private loop(): void {
    const started = now();
    // Timers may fire a hair early; the engine is always handed the ideal instant, so one call is exactly one step.
    const late = started - this.nextAt;
    if (late > MAX_BEHIND_MS) this.nextAt = started;
    try {
      this.step(this.nextAt);
      this.errors = 0;
    } catch (err) {
      this.errors += 1;
      if (this.errors === 1 || this.errors === MAX_CONSECUTIVE_ERRORS) log.error('tick failed', { matchId: this.id, err });
      if (this.errors >= MAX_CONSECUTIVE_ERRORS) {
        this.stop();
        this.hooks.crashed(this, err);
        return;
      }
    }
    this.stats.add(now() - started, Math.max(0, late));
    this.nextAt += SIM.TICK_MS;
    this.schedule();
  }

  private step(at: number): void {
    this.engine.tick(at);
    // State first: a volatile message is dropped when the socket is still busy with an earlier one, so events sent
    // before it would cost the player that tick's position.
    for (const id of this.playerIds) {
      if (!this.sink.listening(id)) continue;
      const snapshot = this.engine.snapshot(id);
      if (snapshot) this.sink.state(id, snapshot);
    }
    this.flush();
    this.think();
    const result = this.engine.finished ? this.engine.result() : null;
    if (!result) return;
    this.stop();
    for (const id of this.playerIds) {
      if (!this.resultSentTo.has(id)) this.sink.deliver(id, { to: [id], event: 'game:result', payload: result });
    }
    this.hooks.finished(this, result);
  }

  /** Bots take turns, so that no step pays for all of them. What they do is delivered with the next step. */
  private think(): void {
    this.steps += 1;
    this.bots.forEach((bot, i) => {
      this.forBot(bot, () => {
        if ((this.steps + i) % THINK_EVERY !== 0) {
          const at = this.engine.whereIs(bot.id);
          if (at) bot.steer(at);
          return;
        }
        const snapshot = this.engine.snapshot(bot.id);
        if (snapshot) bot.think(snapshot);
      });
    });
  }
  /** A bot that trips stands still for a moment; the match goes on. */
  private forBot(bot: BotMind, act: () => void): void {
    try {
      act();
    } catch (err) {
      if (!this.brokenBots.has(bot.id)) log.error('bot failed', { matchId: this.id, botId: bot.id, err });
      this.brokenBots.add(bot.id);
    }
  }

  private flush(): void {
    for (const message of this.engine.drain()) {
      this.observe(message);
      for (const id of message.to) this.sink.deliver(id, message);
      for (const bot of this.bots) if (message.to.includes(bot.id)) this.forBot(bot, () => bot.receive(message));
    }
    this.audit.push(...this.engine.drainAudit());
  }

  /** Keeps what the database wants to know, from the same messages that the players receive. */
  private observe(message: Outbound): void {
    if (message.event === 'game:phase') this.round = message.payload.round;
    else if (message.event === 'game:result') for (const id of message.to) this.resultSentTo.add(id);
    else if (message.event === 'game:self' && !message.payload.alive) {
      for (const id of message.to) if (!this.deathRound.has(id)) this.deathRound.set(id, this.round);
    } else if (message.event === 'evidence:found') {
      const known = this.evidence.get(message.payload.id) ?? { view: message.payload, holders: [] };
      for (const id of message.to) if (!known.holders.includes(id)) known.holders.push(id);
      this.evidence.set(message.payload.id, known);
    }
  }

  input(playerId: PlayerId, input: MoveInput): void {
    try {
      if (!this.stopped) this.engine.input(playerId, input);
    } catch (err) {
      log.error('input failed', { matchId: this.id, err });
    }
  }
  aim(playerId: PlayerId, input: AimInput): void {
    try {
      if (!this.stopped) this.engine.aim?.(playerId, input);
    } catch (err) {
      log.error('aim failed', { matchId: this.id, err });
    }
  }
  command(playerId: PlayerId, command: MatchCommand): Ack {
    if (this.stopped) return { ok: false, error: { key: 'match.not_running' } };
    try {
      return this.engine.command(playerId, command);
    } catch (err) {
      log.error('command failed', { matchId: this.id, type: command.type, err });
      return { ok: false, error: INTERNAL_ERROR };
    }
  }
  setConnected(playerId: PlayerId, connected: boolean): void {
    try {
      if (!this.stopped) this.engine.setConnected(playerId, connected);
    } catch (err) {
      log.error('setConnected failed', { matchId: this.id, err });
    }
  }
  startPayload(playerId: PlayerId): GameStart {
    return this.engine.startPayload(playerId);
  }
}
