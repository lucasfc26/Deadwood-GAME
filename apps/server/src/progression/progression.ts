import {
  ACHIEVEMENTS, DAILY_CHALLENGES, levelForXp, metricsOf, xpForLevel, type ChallengeDef, type Metric,
} from '@deadwood/game-data';
import { Rng, isShootout } from '@deadwood/shared';
import type { Evolve, FinishedMatch, FinishedPlayer, ProgressState } from '../persistence/store.js';

const CHALLENGES_PER_DAY = 3;

/** Challenges change at midnight in Brazil, where the players are, not at 21:00 as UTC would have it. */
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const challengePeriod = (at: Date): string => DAY.format(at);

/** Same three for everybody, so that friends chase them together. Derived from the date: nothing to schedule or store. */
export const challengesFor = (period: string): ChallengeDef[] =>
  new Rng(`challenges/${period}`).shuffle(DAILY_CHALLENGES).slice(0, CHALLENGES_PER_DAY);

/** Experience inside the current level and what the level asks for, as a progress bar wants them. */
export function levelProgress(total: number): { level: number; xp: number; xpForNext: number } {
  const level = levelForXp(total);
  const floor = xpForLevel(level);
  return { level, xp: total - floor, xpForNext: xpForLevel(level + 1) - floor };
}

/** Applies one match to an account. Pure: the store runs it inside its transaction and may run it again on a retry. */
export const evolve: Evolve = (state: ProgressState, match: FinishedMatch, player: FinishedPlayer): ProgressState => {
  const next = structuredClone(state) as ProgressState;
  next.xp += player.xp;
  next.dollars += player.dollars;

  const all = metricsOf({ ...player, rewards: { dollars: player.dollars, breakdown: player.breakdown } }, match.players.length);
  // Achievements and challenges are about the story: shootouts are quicker, and only count for experience and dollars.
  const shootout = isShootout(match.mode);
  const deltas: Partial<Record<Metric, number>> = shootout ? { dollars: all.dollars ?? 0 } : all;
  const absolute: Partial<Record<Metric, number>> = {
    level: levelForXp(next.xp),
    distinct_roles: new Set(shootout ? state.rolesPlayed : [...state.rolesPlayed, player.role]).size,
  };

  for (const def of ACHIEVEMENTS) {
    const row = next.achievements.find((a) => a.id === def.id);
    const before = row?.progress ?? 0;
    const progress = Math.min(def.goal, absolute[def.metric] ?? before + (deltas[def.metric] ?? 0));
    if (progress <= before) continue; // never goes back, even if the definition changes
    const unlockedAt = row?.unlockedAt ?? (progress >= def.goal ? match.endedAt : null);
    if (unlockedAt && !row?.unlockedAt) next.dollars += def.rewardDollars;
    if (row) Object.assign(row, { progress, unlockedAt });
    else next.achievements.push({ id: def.id, progress, unlockedAt });
  }

  const period = challengePeriod(match.endedAt);
  for (const def of challengesFor(period)) {
    const delta = deltas[def.metric] ?? 0;
    const row = next.challenges.find((c) => c.id === def.id && c.period === period);
    if (delta <= 0 || row?.done) continue;
    const progress = Math.min(def.goal, (row?.progress ?? 0) + delta);
    const done = progress >= def.goal;
    if (done) next.dollars += def.rewardDollars;
    if (row) Object.assign(row, { progress, done });
    else next.challenges.push({ id: def.id, period, progress, done });
  }
  return next;
};
