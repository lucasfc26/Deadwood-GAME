import { Inject, Injectable } from '@nestjs/common';
import { ACHIEVEMENTS, ROLES_BY_ID } from '@deadwood/game-data';
import type { Me, ProfileResponse } from '@deadwood/protocol';
import { FACTIONS } from '@deadwood/shared';
import { AppError } from '../common/errors.js';
import { STORE, type Store, type UserRecord } from '../persistence/store.js';
import { challengePeriod, challengesFor, levelProgress } from '../progression/progression.js';

const HISTORY_LENGTH = 30;

@Injectable()
export class AccountsService {
  constructor(@Inject(STORE) private readonly store: Store) {}

  toMe(user: UserRecord): Me {
    const { id, username, displayName, isGuest, dollars, appearance, owned } = user;
    return { id, username, displayName, isGuest, ...levelProgress(user.xp), dollars, appearance, owned };
  }

  /** The account behind a valid session; 401 if it was deleted meanwhile. */
  async user(userId: string): Promise<UserRecord> {
    const user = await this.store.userById(userId);
    if (!user) throw new AppError(401, 'error.unauthorized');
    return user;
  }
  async me(userId: string): Promise<Me> {
    return this.toMe(await this.user(userId));
  }

  async profile(userId: string): Promise<ProfileResponse> {
    const period = challengePeriod(new Date());
    const [user, stats, achievements, challenges, history] = await Promise.all([
      this.user(userId), this.store.roleStats(userId), this.store.achievements(userId),
      this.store.challenges(userId, period), this.store.history(userId, HISTORY_LENGTH),
    ]);
    const sum = (rows: typeof stats, field: 'matches' | 'wins' | 'daysSurvived') => rows.reduce((total, r) => total + r[field], 0);
    const matches = sum(stats, 'matches');
    const wins = sum(stats, 'wins');
    return {
      me: this.toMe(user),
      totals: { matches, wins, losses: matches - wins, daysSurvived: sum(stats, 'daysSurvived') },
      byRole: stats.map(({ role, matches: played, wins: won }) => ({ role, matches: played, wins: won })).sort((a, b) => b.matches - a.matches),
      byFaction: FACTIONS.map((faction) => {
        const rows = stats.filter((r) => ROLES_BY_ID[r.role].faction === faction);
        return { faction, matches: sum(rows, 'matches'), wins: sum(rows, 'wins') };
      }),
      achievements: ACHIEVEMENTS.map(({ id, nameKey, descKey, icon, goal }) => {
        const row = achievements.find((a) => a.id === id);
        return { id, nameKey, descKey, icon, goal, progress: Math.min(goal, row?.progress ?? 0), unlockedAt: row?.unlockedAt?.toISOString() ?? null };
      }),
      challenges: challengesFor(period).map(({ id, textKey, goal, rewardDollars }) => {
        const row = challenges.find((c) => c.id === id);
        return { id, text: { key: textKey, params: { goal } }, goal, rewardDollars, progress: row?.progress ?? 0, done: row?.done ?? false };
      }),
      history: history.map((h) => ({ ...h, playedAt: h.playedAt.toISOString() })),
    };
  }
}
