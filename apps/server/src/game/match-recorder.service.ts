import { Inject, Injectable, type BeforeApplicationShutdown } from '@nestjs/common';
import { createLog } from '../common/logger.js';
import { STORE, type FinishedMatch, type Store } from '../persistence/store.js';
import { PLATFORM, type Platform, type PlatformPlayer } from '../platform/platform.js';
import { evolve } from '../progression/progression.js';

const log = createLog('recorder');
const BACKOFF_MS = [500, 1000, 2000, 5000, 10_000, 30_000, 60_000];
/** With the last step repeating, about two hours of database outage. */
const MAX_ATTEMPTS = 125;

/** Saves finished matches. Players see their result at once; a database hiccup only delays the history. */
@Injectable()
export class MatchRecorderService implements BeforeApplicationShutdown {
  private readonly pending = new Map<string, { match: FinishedMatch; attempts: number; timer: NodeJS.Timeout | null }>();

  constructor(@Inject(STORE) private readonly store: Store, @Inject(PLATFORM) private readonly platform: Platform) {}

  get backlog(): number {
    return this.pending.size;
  }

  async save(match: FinishedMatch): Promise<void> {
    if (this.pending.has(match.id)) return;
    this.pending.set(match.id, { match, attempts: 0, timer: null });
    await this.attempt(match.id);
  }

  private async attempt(id: string): Promise<void> {
    const job = this.pending.get(id);
    if (!job) return;
    job.attempts += 1;
    job.timer = null;
    const unlocked = new Map<string, string[]>();
    try {
      const started = performance.now();
      const outcome = await this.store.saveMatch(job.match, (state, match, player) => {
        const next = evolve(state, match, player);
        const had = new Set(state.achievements.filter((a) => a.unlockedAt).map((a) => a.id));
        unlocked.set(player.userId, next.achievements.filter((a) => a.unlockedAt && !had.has(a.id)).map((a) => a.id));
        return next;
      });
      this.pending.delete(id);
      log.info('match saved', { matchId: id, outcome, attempts: job.attempts, ms: Math.round(performance.now() - started) });
      if (outcome === 'saved' && this.platform.enabled) await this.report(job.match, unlocked);
    } catch (err) {
      if (!this.pending.has(id)) {
        log.warn('match saved, but the platform report failed', { matchId: id, err });
        return;
      }
      if (job.attempts >= MAX_ATTEMPTS) {
        this.pending.delete(id);
        log.error('giving up on saving a match', { matchId: id, players: job.match.players.map((p) => p.userId), err });
        return;
      }
      const delay = BACKOFF_MS[Math.min(job.attempts - 1, BACKOFF_MS.length - 1)] ?? 60_000;
      log.warn('match not saved, will retry', { matchId: id, attempts: job.attempts, delay, err });
      job.timer = setTimeout(() => void this.attempt(id), delay).unref();
    }
  }

  private async report(match: FinishedMatch, unlocked: Map<string, string[]>): Promise<void> {
    const players: PlatformPlayer[] = [];
    for (const { userId } of match.players) {
      const user = await this.store.userById(userId);
      if (!user?.platformId) continue;
      const stats = await this.store.roleStats(userId);
      const total = (pick: (s: (typeof stats)[number]) => number) => stats.reduce((sum, s) => sum + pick(s), 0);
      players.push({
        platformId: user.platformId,
        totals: { matches: total((s) => s.matches), wins: total((s) => s.wins), daysSurvived: total((s) => s.daysSurvived) },
        unlocked: unlocked.get(userId) ?? [],
      });
    }
    this.platform.matchFinished(match.id, players);
  }

  /** Last chance for matches still waiting; runs before the store closes. */
  async beforeApplicationShutdown(): Promise<void> {
    await Promise.all([...this.pending].map(async ([id, job]) => {
      if (job.timer) clearTimeout(job.timer);
      await this.attempt(id);
    }));
  }
}
