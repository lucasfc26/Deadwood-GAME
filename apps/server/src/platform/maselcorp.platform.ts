import { z } from 'zod';
import type { PlatformConfig } from '../common/config.js';
import { AppError } from '../common/errors.js';
import { createLog } from '../common/logger.js';
import { CATALOGUE, STATISTIC } from './catalogue.js';
import { PlatformHttpError, type Platform, type PlatformIdentity, type PlatformPlayer } from './platform.js';

const log = createLog('platform');

const Identity = z.object({ userId: z.uuid(), username: z.string(), displayName: z.string().nullish(), sessionId: z.uuid() });
const CreatedMatch = z.object({ id: z.uuid() });
const Inventory = z.object({ items: z.array(z.object({ key: z.string() })) });

interface Options {
  timeoutMs: number;
  /** Somebody is waiting for a screen, and the last known inventory is an acceptable answer. */
  inventoryTimeoutMs: number;
  attempts: number;
  backoffMs: number;
  maxQueue: number;
}
const DEFAULTS: Options = { timeoutMs: 5000, inventoryTimeoutMs: 2500, attempts: 4, backoffMs: 1000, maxQueue: 1000 };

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
  private catalogueAccepted = false;

  constructor(private readonly config: PlatformConfig, options: Partial<Options> = {}, private readonly http: typeof fetch = fetch) {
    this.options = { ...DEFAULTS, ...options };
  }

  private post(path: string, body: unknown, timeoutMs?: number): Promise<unknown> {
    return this.call('POST', path, body, timeoutMs);
  }
  private async call(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = this.options.timeoutMs): Promise<unknown> {
    const res = await this.http(`${this.config.apiUrl}/integration${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'x-masel-client-id': this.config.clientId,
        'x-masel-client-secret': this.config.clientSecret,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeoutMs),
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

  async inventory(platformId: string): Promise<string[]> {
    const { items } = Inventory.parse(await this.call('GET', `/inventory/${platformId}`, undefined, this.options.inventoryTimeoutMs));
    return [...new Set(items.map((item) => item.key))];
  }
  async grantItem(platformId: string, itemId: string, reference: string): Promise<void> {
    await this.post('/inventory/grant', { userId: platformId, key: itemId, reference }, this.options.inventoryTimeoutMs);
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
        [STATISTIC.matches]: p.totals.matches, [STATISTIC.wins]: p.totals.wins, [STATISTIC.daysSurvived]: p.totals.daysSurvived,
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
    if (!this.catalogueAccepted) {
      this.enqueue('catalogue', async () => {
        await this.post('/catalog', CATALOGUE);
        this.catalogueAccepted = true;
      });
    }
    this.enqueue('heartbeat', async () => { await this.post('/heartbeat', { online: count }); });
  }
  close(): void {
    this.closed = true;
    this.queue.length = 0;
  }
}
