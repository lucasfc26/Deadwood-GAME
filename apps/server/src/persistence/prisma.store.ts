import type { CosmeticDef } from '@deadwood/game-data';
import { isShootout, type Appearance, type GameMode, type RoleId } from '@deadwood/shared';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  countByType, type AchievementProgress, type AuditRow, type ChallengeProgress, type Delivery, type Evolve, type FinishedMatch,
  type HistoryEntry, type MatchDetail, type MatchSummary, type NewUser, type PurchaseResult, type RoleStats, type Store, type UserRecord,
} from './store.js';

/** Values built by our own code or parsed by Zod, stored as they are. */
const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
const isUnique = (err: unknown): boolean => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

const WITH_PROFILE = { profile: { include: { inventory: { select: { cosmeticId: true } } } } } satisfies Prisma.UserInclude;
type UserRow = Prisma.UserGetPayload<{ include: typeof WITH_PROFILE }>;

function toRecord(row: UserRow): UserRecord {
  if (!row.profile) throw new Error(`user ${row.id} has no profile`);
  return {
    id: row.id, username: row.username, displayName: row.displayName, passwordHash: row.passwordHash, isGuest: row.isGuest,
    platformId: row.platformId, xp: row.profile.xp, dollars: row.profile.dollars,
    appearance: row.profile.appearance as unknown as Appearance, owned: row.profile.inventory.map((i) => i.cosmeticId),
  };
}

/** Only today's challenges can still move; two days of slack cover any time zone. */
const oldestPeriod = (at: Date): string => new Date(at.getTime() - 2 * 86_400_000).toISOString().slice(0, 10);

interface ProgressRows {
  profiles: { userId: string; xp: number; dollars: number }[];
  achievements: { userId: string; achievementId: string; progress: number; unlockedAt: Date | null }[];
  challenges: { userId: string; period: string; challengeId: string; progress: number; done: boolean }[];
  statistics: { userId: string; roleId: string; matches: number; wins: number; survived: number; daysSurvived: number }[];
}

export interface Catalogue {
  cosmetics: readonly CosmeticDef[];
  roles: readonly { id: string; faction: string }[];
  achievements: readonly { id: string; goal: number }[];
}

export class PrismaStore implements Store {
  readonly kind = 'postgres';
  private readonly db: PrismaClient;

  constructor(url: string) {
    this.db = new PrismaClient({ datasourceUrl: url, log: [] });
  }

  /** Brings the catalogue tables in line with game-data. Idempotent; retired rows are kept because players own them. */
  async syncCatalogue(catalogue: Catalogue): Promise<void> {
    const factions = [...new Set(catalogue.roles.map((r) => r.faction))];
    await this.db.$transaction(async (tx) => {
      // Two servers booting together must not interleave their upserts.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4100)`;
      await tx.faction.createMany({ data: factions.map((id) => ({ id })), skipDuplicates: true });
      for (const { id, faction } of catalogue.roles) {
        await tx.role.upsert({ where: { id }, create: { id, factionId: faction }, update: { factionId: faction } });
      }
      for (const { id, slot, rarity, price, minLevel } of catalogue.cosmetics) {
        const data = { slot, rarity, price, minLevel, active: true };
        await tx.cosmetic.upsert({ where: { id }, create: { id, ...data }, update: data });
      }
      await tx.cosmetic.updateMany({ where: { id: { notIn: catalogue.cosmetics.map((c) => c.id) } }, data: { active: false } });
      for (const { id, goal } of catalogue.achievements) {
        await tx.achievement.upsert({ where: { id }, create: { id, goal }, update: { goal, active: true } });
      }
      await tx.achievement.updateMany({ where: { id: { notIn: catalogue.achievements.map((a) => a.id) } }, data: { active: false } });
    }, { timeout: 30_000 });
  }

  async createUser(user: NewUser): Promise<UserRecord | null> {
    const { appearance, ...account } = user;
    try {
      return toRecord(await this.db.user.create({
        data: { ...account, usernameKey: user.username?.toLowerCase() ?? null, profile: { create: { appearance: json(appearance) } } },
        include: WITH_PROFILE,
      }));
    } catch (err) {
      if (isUnique(err)) return null;
      throw err;
    }
  }
  private async one(where: Prisma.UserWhereUniqueInput): Promise<UserRecord | null> {
    const row = await this.db.user.findUnique({ where, include: WITH_PROFILE });
    return row && toRecord(row);
  }
  userById(id: string): Promise<UserRecord | null> {
    return this.one({ id });
  }
  userByUsername(username: string): Promise<UserRecord | null> {
    return this.one({ usernameKey: username.toLowerCase() });
  }
  userByPlatformId(platformId: string): Promise<UserRecord | null> {
    return this.one({ platformId });
  }
  async claimGuest(id: string, next: { username: string; displayName: string; passwordHash: string }): Promise<UserRecord | null> {
    try {
      const { count } = await this.db.user.updateMany({
        where: { id, isGuest: true }, data: { ...next, usernameKey: next.username.toLowerCase(), isGuest: false },
      });
      return count === 1 ? await this.userById(id) : null;
    } catch (err) {
      if (isUnique(err)) return null;
      throw err;
    }
  }
  async setDisplayName(id: string, displayName: string): Promise<void> {
    await this.db.user.updateMany({ where: { id }, data: { displayName } });
  }
  async touch(id: string): Promise<void> {
    await this.db.user.updateMany({ where: { id }, data: { lastSeenAt: new Date() } });
  }
  async saveAppearance(id: string, appearance: Appearance): Promise<void> {
    await this.db.playerProfile.update({ where: { userId: id }, data: { appearance: json(appearance) } });
  }

  async buy(userId: string, { id, price }: CosmeticDef, deliveryId?: string): Promise<PurchaseResult> {
    try {
      // One statement, so the charge and the delivery cannot be separated and the row is locked for microseconds:
      // simultaneous purchases queue on the profile row and each one sees the dollars left by the previous.
      const delivered = await this.db.$executeRaw`
        WITH paid AS (
          UPDATE "PlayerProfile" SET dollars = dollars - ${price}, "updatedAt" = now()
          WHERE "userId" = ${userId}::uuid AND dollars >= ${price}
            AND NOT EXISTS (SELECT 1 FROM "PlayerInventory" WHERE "userId" = ${userId}::uuid AND "cosmeticId" = ${id})
          RETURNING "userId"
        )
        INSERT INTO "PlayerInventory" ("userId", "cosmeticId", "pricePaid", "deliveryId")
        SELECT "userId", ${id}, ${price}, ${deliveryId ?? null}::uuid FROM paid`;
      if (delivered === 1) return 'ok';
    } catch (err) {
      // The same item bought twice at once: the primary key refused the second one and undid its charge.
      if (isUnique(err) || (err instanceof Prisma.PrismaClientKnownRequestError && err.meta?.['code'] === '23505')) return 'already_owned';
      throw err;
    }
    const owned = await this.db.playerInventory.findUnique({ where: { userId_cosmeticId: { userId, cosmeticId: id } } });
    return owned ? 'already_owned' : 'not_enough_dollars';
  }
  async deliveries(userId: string): Promise<Delivery[]> {
    const rows = await this.db.playerInventory.findMany({ where: { userId, deliveryId: { not: null } }, select: { cosmeticId: true, deliveryId: true } });
    return rows.flatMap(({ cosmeticId, deliveryId }) => (deliveryId ? [{ cosmeticId, deliveryId }] : []));
  }
  async delivered(userId: string, deliveryId: string): Promise<void> {
    await this.db.playerInventory.updateMany({ where: { userId, deliveryId }, data: { deliveryId: null } });
  }
  async setOwned(userId: string, cosmeticIds: string[]): Promise<void> {
    await this.db.$transaction([
      this.db.playerInventory.deleteMany({ where: { userId, deliveryId: null, cosmeticId: { notIn: cosmeticIds } } }),
      this.db.playerInventory.createMany({ data: cosmeticIds.map((cosmeticId) => ({ userId, cosmeticId, pricePaid: 0 })), skipDuplicates: true }),
    ]);
  }

  async roleStats(userId: string): Promise<RoleStats[]> {
    const rows = await this.db.playerStatistics.findMany({ where: { userId } });
    return rows.map((r) => ({ role: r.roleId as RoleId, matches: r.matches, wins: r.wins, daysSurvived: r.daysSurvived }));
  }
  async achievements(userId: string): Promise<AchievementProgress[]> {
    const rows = await this.db.playerAchievement.findMany({ where: { userId } });
    return rows.map((r) => ({ id: r.achievementId, progress: r.progress, unlockedAt: r.unlockedAt }));
  }
  async challenges(userId: string, period: string): Promise<ChallengeProgress[]> {
    const rows = await this.db.playerChallenge.findMany({ where: { userId, period } });
    return rows.map((r) => ({ id: r.challengeId, period: r.period, progress: r.progress, done: r.done }));
  }
  async history(userId: string, limit: number): Promise<HistoryEntry[]> {
    const rows = await this.db.matchPlayer.findMany({
      where: { userId, role: { isNot: null } },
      orderBy: { match: { endedAt: 'desc' } },
      take: limit,
      select: {
        won: true, survived: true, role: { select: { roleId: true } },
        match: { select: { id: true, mode: true, endedAt: true, townName: true, _count: { select: { players: true } } } },
      },
    });
    return rows.map((r) => ({
      mode: r.match.mode as GameMode,
      matchId: r.match.id, playedAt: r.match.endedAt, role: r.role?.roleId as RoleId, won: r.won, survived: r.survived,
      players: r.match._count.players, townName: r.match.townName,
    }));
  }

  async saveMatch(match: FinishedMatch, evolve: Evolve): Promise<'saved' | 'duplicate'> {
    try {
      return await this.db.$transaction((tx) => this.writeMatch(tx, match, evolve), { maxWait: 5_000, timeout: 20_000 });
    } catch (err) {
      // Another attempt committed between our check and our insert.
      if (isUnique(err) && await this.db.match.findUnique({ where: { id: match.id }, select: { id: true } })) return 'duplicate';
      throw err;
    }
  }

  private async writeMatch(tx: Prisma.TransactionClient, match: FinishedMatch, evolve: Evolve): Promise<'saved' | 'duplicate'> {
    if (await tx.match.findUnique({ where: { id: match.id }, select: { id: true } })) return 'duplicate';
    const ids = match.players.map((p) => p.userId).sort();
    // Lock in a fixed order, so that two matches ending together cannot deadlock; accounts may have been deleted meanwhile.
    const profiles = await tx.$queryRaw<{ userId: string; xp: number; dollars: number }[]>`
      SELECT "userId", xp, dollars FROM "PlayerProfile" WHERE "userId" = ANY(${ids}::uuid[]) ORDER BY "userId" FOR UPDATE`;
    const profileOf = new Map(profiles.map((p) => [p.userId, p]));

    await tx.match.create({
      data: {
        id: match.id, roomCode: match.roomCode, roomName: match.roomName, mode: match.mode, settings: json(match.settings),
        townName: match.townName, townSeed: match.townSeed, secretSeed: match.secretSeed, startedAt: match.startedAt,
        endedAt: match.endedAt, winnerFactions: match.winnerFactions, reason: json(match.reason),
        statistics: {
          create: {
            durationSec: Math.round((match.endedAt.getTime() - match.startedAt.getTime()) / 1000), rounds: match.rounds,
            playerCount: match.players.length, deaths: match.players.filter((p) => !p.survived).length,
            evidenceCount: match.evidence.length, counters: json(countByType(match.audit)),
          },
        },
      },
    });

    const achievements = await tx.playerAchievement.findMany({ where: { userId: { in: ids } } });
    const challenges = await tx.playerChallenge.findMany({ where: { userId: { in: ids }, period: { gte: oldestPeriod(match.endedAt) } } });
    const played = await tx.playerStatistics.findMany({ where: { userId: { in: ids } }, select: { userId: true, roleId: true } });
    // Everything below goes out as one statement per table. A match touches a few hundred progress rows, and one round
    // trip for each would hold twelve profiles locked for seconds.
    const seats = await tx.matchPlayer.createManyAndReturn({
      data: match.players.map((player) => ({
        matchId: match.id, userId: profileOf.has(player.userId) ? player.userId : null, seat: player.seat, name: player.name,
        appearance: json(player.appearance), survived: player.survived, won: player.won, days: player.days, dollars: player.dollars,
        xp: player.xp, objectives: json(player.objectives), breakdown: json(player.breakdown),
      })),
      select: { id: true, seat: true },
    });
    const rowOfSeat = new Map(seats.map((row) => [row.seat, row.id]));
    await tx.matchRole.createMany({
      data: match.players.map((player) => ({ matchPlayerId: rowOfSeat.get(player.seat) as string, roleId: player.role })),
    });

    const progress: ProgressRows = { profiles: [], achievements: [], challenges: [], statistics: [] };
    for (const player of match.players) {
      const { userId } = player;
      const profile = profileOf.get(userId);
      if (!profile) continue;
      const before = {
        xp: profile.xp,
        dollars: profile.dollars,
        achievements: achievements.filter((a) => a.userId === userId)
          .map((a) => ({ id: a.achievementId, progress: a.progress, unlockedAt: a.unlockedAt })),
        challenges: challenges.filter((c) => c.userId === userId)
          .map((c) => ({ id: c.challengeId, period: c.period, progress: c.progress, done: c.done })),
        rolesPlayed: played.filter((r) => r.userId === userId).map((r) => r.roleId as RoleId),
      };
      const after = evolve(structuredClone(before), match, player);
      progress.profiles.push({ userId, xp: after.xp, dollars: after.dollars });
      for (const a of after.achievements) {
        const old = before.achievements.find((b) => b.id === a.id);
        if (old && old.progress === a.progress && old.unlockedAt?.getTime() === a.unlockedAt?.getTime()) continue;
        progress.achievements.push({ userId, achievementId: a.id, progress: a.progress, unlockedAt: a.unlockedAt });
      }
      for (const c of after.challenges) {
        const old = before.challenges.find((b) => b.id === c.id && b.period === c.period);
        if (old && old.progress === c.progress && old.done === c.done) continue;
        progress.challenges.push({ userId, period: c.period, challengeId: c.id, progress: c.progress, done: c.done });
      }
      // Nobody is dealt a role in a shootout.
      if (!isShootout(match.mode)) progress.statistics.push({
        userId, roleId: player.role, matches: 1, wins: player.won ? 1 : 0, survived: player.survived ? 1 : 0, daysSurvived: player.days,
      });
    }
    await this.writeProgress(tx, progress);

    await tx.gameEvent.createMany({
      data: match.events.map((e) => ({
        matchId: match.id, t: Math.round(e.t), round: e.round, phase: e.phase, clock: e.clock, importance: e.importance,
        text: json(e.text), actors: e.actors, x: e.x, y: e.y,
      })),
    });
    await tx.evidence.createMany({
      data: match.evidence.map(({ view: v, holders }) => ({
        matchId: match.id, evidenceId: v.id, type: v.type, round: v.round, clock: v.clock, placeName: v.placeName,
        reliability: v.reliability, origin: json(v.origin), text: json(v.text), holders,
      })),
    });
    const CHUNK = 1000; // PostgreSQL accepts at most 65535 parameters per statement
    for (let from = 0; from < match.audit.length; from += CHUNK) {
      await tx.matchAudit.createMany({
        data: match.audit.slice(from, from + CHUNK).map((a, i) => ({
          matchId: match.id, seq: from + i, t: Math.round(a.t), round: a.round, type: a.type, actor: a.actor, target: a.target, data: json(a.data),
        })),
      });
    }
    return 'saved';
  }

  /** The rows travel as one JSON parameter each, which PostgreSQL unpacks with the types of the table. */
  private async writeProgress(tx: Prisma.TransactionClient, rows: ProgressRows): Promise<void> {
    await tx.$executeRaw`
      UPDATE "PlayerProfile" p SET xp = r.xp, dollars = r.dollars, "updatedAt" = now() AT TIME ZONE 'UTC'
      FROM jsonb_to_recordset(${JSON.stringify(rows.profiles)}::jsonb) AS r("userId" uuid, xp int, dollars int)
      WHERE p."userId" = r."userId"`;
    await tx.$executeRaw`
      INSERT INTO "PlayerAchievement" ("userId", "achievementId", progress, "unlockedAt")
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows.achievements)}::jsonb)
        AS r("userId" uuid, "achievementId" text, progress int, "unlockedAt" timestamp(3))
      ON CONFLICT ("userId", "achievementId") DO UPDATE SET progress = excluded.progress, "unlockedAt" = excluded."unlockedAt"`;
    await tx.$executeRaw`
      INSERT INTO "PlayerChallenge" ("userId", period, "challengeId", progress, done)
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows.challenges)}::jsonb)
        AS r("userId" uuid, period text, "challengeId" text, progress int, done boolean)
      ON CONFLICT ("userId", period, "challengeId") DO UPDATE SET progress = excluded.progress, done = excluded.done`;
    await tx.$executeRaw`
      INSERT INTO "PlayerStatistics" AS s ("userId", "roleId", matches, wins, survived, "daysSurvived")
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows.statistics)}::jsonb)
        AS r("userId" uuid, "roleId" text, matches int, wins int, survived int, "daysSurvived" int)
      ON CONFLICT ("userId", "roleId") DO UPDATE SET matches = s.matches + excluded.matches, wins = s.wins + excluded.wins,
        survived = s.survived + excluded.survived, "daysSurvived" = s."daysSurvived" + excluded."daysSurvived"`;
  }

  async matches(limit: number, before?: Date): Promise<MatchSummary[]> {
    const rows = await this.db.match.findMany({
      where: before ? { endedAt: { lt: before } } : {}, orderBy: { endedAt: 'desc' }, take: limit,
      include: { _count: { select: { players: true } } },
    });
    return rows.map((r) => this.summary(r, r._count.players));
  }
  private summary(row: Prisma.MatchGetPayload<object>, players: number): MatchSummary {
    const { id, roomCode, roomName, mode, townName, startedAt, endedAt, winnerFactions } = row;
    return { id, roomCode, roomName, mode, townName, startedAt, endedAt, winnerFactions, players };
  }
  async match(id: string): Promise<MatchDetail | null> {
    const row = await this.db.match.findUnique({
      where: { id },
      include: {
        players: { orderBy: { seat: 'asc' }, include: { role: true } }, events: { orderBy: { id: 'asc' } }, evidence: true, statistics: true,
      },
    });
    if (!row) return null;
    return {
      ...this.summary(row, row.players.length),
      townSeed: row.townSeed, secretSeed: row.secretSeed, settings: row.settings, reason: row.reason,
      roster: row.players.map((p) => ({
        userId: p.userId, name: p.name, role: p.role?.roleId ?? null, survived: p.survived, won: p.won, days: p.days, dollars: p.dollars, xp: p.xp,
      })),
      events: row.events.map(({ t, round, phase, clock, importance, text, actors }) => ({ t, round, phase, clock, importance, text, actors })),
      evidence: row.evidence.map(({ evidenceId, type, round, clock, placeName, reliability, text, holders }) => (
        { evidenceId, type, round, clock, placeName, reliability, text, holders })),
      counters: (row.statistics?.counters ?? {}) as Record<string, number>,
    };
  }
  async audit(matchId: string, afterSeq: number, limit: number): Promise<AuditRow[]> {
    return this.db.matchAudit.findMany({
      where: { matchId, seq: { gt: afterSeq } }, orderBy: { seq: 'asc' }, take: limit,
      select: { seq: true, t: true, round: true, type: true, actor: true, target: true, data: true },
    });
  }

  async ping(): Promise<boolean> {
    await this.db.$queryRaw`SELECT 1`;
    return true;
  }
  async close(): Promise<void> {
    await this.db.$disconnect();
  }
}
