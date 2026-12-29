import { randomUUID } from 'node:crypto';
import type { CosmeticDef } from '@deadwood/game-data';
import { isShootout, type Appearance } from '@deadwood/shared';
import {
  countByType, type AchievementProgress, type AuditRow, type ChallengeProgress, type Delivery, type Evolve, type FinishedMatch,
  type HistoryEntry, type MatchDetail, type MatchSummary, type NewUser, type PurchaseResult, type RoleStats, type Store, type UserRecord,
} from './store.js';

interface Account {
  user: UserRecord;
  achievements: AchievementProgress[];
  challenges: ChallengeProgress[];
  deliveries: Delivery[];
}
/** Audits and replays are bulky; a development process does not need more history than this. */
const MAX_MATCHES = 200;

/** Same behaviour as the PostgreSQL store, lost on restart. */
export class MemoryStore implements Store {
  readonly kind = 'memory';
  private readonly accounts = new Map<string, Account>();
  private readonly saved = new Map<string, FinishedMatch>();

  private find(test: (user: UserRecord) => boolean): UserRecord | null {
    for (const { user } of this.accounts.values()) if (test(user)) return structuredClone(user);
    return null;
  }
  private taken(username: string | null): boolean {
    return username !== null && this.find((u) => u.username?.toLowerCase() === username.toLowerCase()) !== null;
  }

  async createUser(input: NewUser): Promise<UserRecord | null> {
    if (this.taken(input.username)) return null;
    if (input.platformId !== null && this.find((u) => u.platformId === input.platformId)) return null;
    const user: UserRecord = { ...structuredClone(input), id: randomUUID(), xp: 0, dollars: 0, owned: [] };
    this.accounts.set(user.id, { user, achievements: [], challenges: [], deliveries: [] });
    return structuredClone(user);
  }
  async userById(id: string): Promise<UserRecord | null> {
    const account = this.accounts.get(id);
    return account ? structuredClone(account.user) : null;
  }
  async userByUsername(username: string): Promise<UserRecord | null> {
    return this.find((u) => u.username?.toLowerCase() === username.toLowerCase());
  }
  async userByPlatformId(platformId: string): Promise<UserRecord | null> {
    return this.find((u) => u.platformId === platformId);
  }
  async claimGuest(id: string, next: { username: string; displayName: string; passwordHash: string }): Promise<UserRecord | null> {
    const account = this.accounts.get(id);
    if (!account?.user.isGuest || this.taken(next.username)) return null;
    Object.assign(account.user, next, { isGuest: false });
    return structuredClone(account.user);
  }
  async setDisplayName(id: string, displayName: string): Promise<void> {
    const account = this.accounts.get(id);
    if (account) account.user.displayName = displayName;
  }
  async touch(): Promise<void> {}
  async saveAppearance(id: string, appearance: Appearance): Promise<void> {
    const account = this.accounts.get(id);
    if (account) account.user.appearance = structuredClone(appearance);
  }
  async buy(userId: string, item: CosmeticDef, deliveryId?: string): Promise<PurchaseResult> {
    const account = this.accounts.get(userId);
    if (!account) throw new Error('buy: unknown user');
    const { user } = account;
    if (user.owned.includes(item.id)) return 'already_owned';
    if (user.dollars < item.price) return 'not_enough_dollars';
    user.dollars -= item.price;
    user.owned.push(item.id);
    if (deliveryId) account.deliveries.push({ deliveryId, cosmeticId: item.id });
    return 'ok';
  }
  async deliveries(userId: string): Promise<Delivery[]> {
    return structuredClone(this.accounts.get(userId)?.deliveries ?? []);
  }
  async delivered(userId: string, deliveryId: string): Promise<void> {
    const account = this.accounts.get(userId);
    if (account) account.deliveries = account.deliveries.filter((d) => d.deliveryId !== deliveryId);
  }
  async setOwned(userId: string, cosmeticIds: string[]): Promise<void> {
    const account = this.accounts.get(userId);
    if (account) account.user.owned = [...new Set([...cosmeticIds, ...account.deliveries.map((d) => d.cosmeticId)])];
  }

  async roleStats(userId: string): Promise<RoleStats[]> {
    return this.statsOf(userId);
  }
  private statsOf(userId: string): RoleStats[] {
    const stats = new Map<string, RoleStats>();
    for (const match of this.saved.values()) {
      // Nobody is dealt a role in a shootout.
      if (isShootout(match.mode)) continue;
      const player = match.players.find((p) => p.userId === userId);
      if (!player) continue;
      const row = stats.get(player.role) ?? { role: player.role, matches: 0, wins: 0, daysSurvived: 0 };
      row.matches += 1;
      row.wins += player.won ? 1 : 0;
      row.daysSurvived += player.days;
      stats.set(player.role, row);
    }
    return [...stats.values()];
  }
  async achievements(userId: string): Promise<AchievementProgress[]> {
    return structuredClone(this.accounts.get(userId)?.achievements ?? []);
  }
  async challenges(userId: string, period: string): Promise<ChallengeProgress[]> {
    return structuredClone((this.accounts.get(userId)?.challenges ?? []).filter((c) => c.period === period));
  }
  async history(userId: string, limit: number): Promise<HistoryEntry[]> {
    const rows: HistoryEntry[] = [];
    for (const match of [...this.saved.values()].reverse()) {
      const player = match.players.find((p) => p.userId === userId);
      if (!player) continue;
      rows.push({
        mode: match.mode, matchId: match.id, playedAt: match.endedAt, role: player.role, won: player.won, survived: player.survived,
        players: match.players.length, townName: match.townName,
      });
      if (rows.length === limit) break;
    }
    return rows;
  }

  async saveMatch(match: FinishedMatch, evolve: Evolve): Promise<'saved' | 'duplicate'> {
    if (this.saved.has(match.id)) return 'duplicate';
    // No await in here, and everything is computed before anything is touched: that is this store's transaction.
    const next: { account: Account; state: ReturnType<Evolve> }[] = [];
    for (const player of match.players) {
      const account = this.accounts.get(player.userId);
      if (!account) continue;
      const { user, achievements, challenges } = account;
      const rolesPlayed = this.statsOf(player.userId).map((r) => r.role);
      next.push({ account, state: evolve(structuredClone({ xp: user.xp, dollars: user.dollars, achievements, challenges, rolesPlayed }), match, player) });
    }
    for (const { account, state } of next) {
      account.user.xp = state.xp;
      account.user.dollars = state.dollars;
      account.achievements = state.achievements;
      account.challenges = state.challenges;
    }
    this.saved.set(match.id, structuredClone(match));
    const oldest = this.saved.keys().next().value;
    if (this.saved.size > MAX_MATCHES && oldest !== undefined) this.saved.delete(oldest);
    return 'saved';
  }

  private summary(match: FinishedMatch): MatchSummary {
    const { id, roomCode, roomName, mode, townName, startedAt, endedAt, winnerFactions } = match;
    return { id, roomCode, roomName, mode, townName, startedAt, endedAt, winnerFactions, players: match.players.length };
  }
  async matches(limit: number, before?: Date): Promise<MatchSummary[]> {
    return [...this.saved.values()].filter((m) => !before || m.endedAt < before).reverse().slice(0, limit).map((m) => this.summary(m));
  }
  async match(id: string): Promise<MatchDetail | null> {
    const match = this.saved.get(id);
    if (!match) return null;
    return {
      ...this.summary(match),
      townSeed: match.townSeed,
      secretSeed: match.secretSeed,
      settings: match.settings,
      reason: match.reason,
      roster: match.players.map(({ userId, name, role, survived, won, days, dollars, xp }) => ({ userId, name, role, survived, won, days, dollars, xp })),
      events: match.events.map(({ t, round, phase, clock, importance, text, actors }) => ({ t, round, phase, clock, importance, text, actors })),
      evidence: match.evidence.map(({ view: v, holders }) => ({
        evidenceId: v.id, type: v.type, round: v.round, clock: v.clock, placeName: v.placeName, reliability: v.reliability, text: v.text, holders,
      })),
      counters: countByType(match.audit),
    };
  }
  async audit(matchId: string, afterSeq: number, limit: number): Promise<AuditRow[]> {
    return (this.saved.get(matchId)?.audit ?? []).map((entry, seq) => ({ seq, ...entry })).filter((r) => r.seq > afterSeq).slice(0, limit);
  }

  async ping(): Promise<boolean> {
    return true;
  }
  async close(): Promise<void> {}
}
