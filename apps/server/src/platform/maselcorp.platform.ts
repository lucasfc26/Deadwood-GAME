import { z } from 'zod';
import type { PlatformConfig } from '../common/config.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import type { Platform, PlatformIdentity, PlatformPlayer } from './platform.js';

const log = createLog('platform');

const Identity = z.object({ userId: z.uuid(), username: z.string(), displayName: z.string().nullish(), sessionId: z.uuid() });
const CreatedMatch = z.object({ id: z.uuid() });

class PlatformHttpError extends Error {
  constructor(readonly status: number, path: string) {
    super(`${path} answered ${status}`);
  }
}

interface Options {
  timeoutMs: number;
  attempts: number;
  backoffMs: number;
  maxQueue: number;
}
const DEFAULTS: Options = { timeoutMs: 5000, attempts: 4, backoffMs: 1000, maxQueue: 1000 };

/**
 * Speaks the contract of MaselGames `apps/api/src/integration`. Reports are queued and sent one at a time, in order,
 * with retries; when the platform is down for long the queue drops its oldest items rather than growing for ever.
 */
export class MaselCorpPlatform implements Platform {
  readonly enabled = true;
  private readonly options: Options;
  private readonly queue: { name: string; run: () => Promise<void> }[] = [];
  private draining = false;
  private closed = false;
  /** Our match id -> the platform's. */
  private readonly matches = new Map<string, string>();
  private lastHeartbeat = 0;

  constructor(private readonly config: PlatformConfig, options: Partial<Options> = {}, private readonly http: typeof fetch = fetch) {
    this.options = { ...DEFAULTS, ...options };
  }

  private async post(path: string, body: unknown): Promise<unknown> {
    const res = await this.http(`${this.config.apiUrl}/integration${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-masel-client-id': this.config.clientId,
        'x-masel-client-secret': this.config.clientSecret,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (!res.ok) throw new PlatformHttpError(res.status, path);
    return res.json();
  }

  async authenticate(launchToken: string): Promise<PlatformIdentity> {
    try {
      const { userId, username, displayName, sessionId } = Identity.parse(await this.post('/auth/validate', { token: launchToken }));
      return { userId, username, sessionId, displayName: displayName ?? username };
    } catch (err) {
      // 401 and 403 answer about this token (or about our credentials: hence the log).
      if (err instanceof PlatformHttpError && err.status < 500) {
        log.warn('launch token refused', { status: err.status });
        throw new AppError(401, 'auth.invalid_launch_token');
      }
      log.error('platform unreachable during login', { err });
      throw new AppError(503, 'auth.platform_unavailable');
    }
  }

  private enqueue(name: string, run: () => Promise<void>): void {
    if (this.closed) return;
    if (this.queue.length >= this.options.maxQueue) {
      const dropped = this.queue.shift();
      log.warn('platform queue is full, dropping the oldest report', { dropped: dropped?.name });
    }
    this.queue.push({ name, run });
    void this.drain();
  }
  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    for (let job = this.queue.shift(); job && !this.closed; job = this.queue.shift()) await this.attempt(job.name, job.run);
    this.draining = false;
  }
  private async attempt(name: string, run: () => Promise<void>): Promise<void> {
    for (let n = 1; ; n++) {
      try {
        return await run();
      } catch (err) {
        // A 4xx will not improve by insisting (e.g. an achievement that is not registered there yet).
        const final = err instanceof PlatformHttpError && err.status < 500 && err.status !== 429;
        if (final || n >= this.options.attempts || this.closed) {
          log.warn('platform report failed', { name, attempts: n, err });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, this.options.backoffMs * 2 ** (n - 1)));
      }
    }
  }

  matchStarted(matchId: string, platformIds: string[], info: { mode: string; players: number }): void {
    const [host, ...others] = platformIds;
    if (!host) return;
    this.enqueue('match.create', async () => {
      const { id } = CreatedMatch.parse(await this.post('/matches', { hostUserId: host, metadata: { ...info, deadwoodMatchId: matchId } }));
      this.matches.set(matchId, id);
    });
    for (const userId of others) {
      this.enqueue('match.player', async () => {
        const id = this.matches.get(matchId);
        if (id) await this.post('/matches/players', { matchId: id, userId });
      });
    }
  }
  private finish(matchId: string): void {
    this.enqueue('match.finish', async () => {
      const id = this.matches.get(matchId);
      if (!id) return;
      await this.post('/matches/finish', { matchId: id });
      this.matches.delete(matchId);
    });
  }
  matchFinished(matchId: string, players: PlatformPlayer[]): void {
    this.finish(matchId);
    for (const p of players) {
      const stats: Record<string, number> = {
        deadwood_matches: p.totals.matches, deadwood_wins: p.totals.wins, deadwood_days_survived: p.totals.daysSurvived,
      };
      for (const [key, value] of Object.entries(stats)) {
        this.enqueue(`stat.${key}`, async () => { await this.post('/statistics', { userId: p.platformId, key, value, mode: 'set' }); });
      }
      for (const key of p.unlocked) {
        this.enqueue('achievement', async () => { await this.post('/achievements', { userId: p.platformId, key }); });
      }
    }
  }
  matchAborted(matchId: string): void {
    this.finish(matchId);
  }
  playerDisconnected(platformId: string, platformSessionId: string): void {
    this.enqueue('session.disconnect', async () => { await this.post('/sessions/disconnect', { userId: platformId, sessionId: platformSessionId }); });
  }
  playerReconnected(platformId: string, matchId: string): void {
    this.enqueue('session.reconnect', async () => {
      const id = this.matches.get(matchId);
      if (id) await this.post('/sessions/reconnect', { userId: platformId, matchId: id });
    });
  }
  /** The platform forgets us after 60 s. */
  online(count: number): void {
    if (Date.now() - this.lastHeartbeat < 25_000) return;
    this.lastHeartbeat = Date.now();
    this.enqueue('heartbeat', async () => { await this.post('/heartbeat', { online: count }); });
  }
  close(): void {
    this.closed = true;
    this.queue.length = 0;
  }
}
