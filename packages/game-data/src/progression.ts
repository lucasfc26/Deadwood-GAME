import type { FactionId, Msg, RoleId } from '@deadwood/shared';

/** What each deed is worth. `max` caps how many times it counts in one match. */
export interface RewardRule {
  id: RewardId;
  textKey: `reward.${RewardId}`;
  dollars: number;
  xp: number;
  max: number;
}
export const REWARD_IDS = [
  'participation', 'victory', 'survival', 'objective', 'errand', 'right_vote', 'exposed_outlaw', 'ability_success', 'pocket',
  'duel', 'duel_won', 'takedown', 'rescue',
] as const;
export type RewardId = (typeof REWARD_IDS)[number];

const rule = (id: RewardId, dollars: number, xp: number, max = 1): RewardRule => ({ id, textKey: `reward.${id}`, dollars, xp, max });
export const REWARD_RULES: Readonly<Record<RewardId, RewardRule>> = {
  participation: rule('participation', 10, 25),
  victory: rule('victory', 25, 60),
  survival: rule('survival', 8, 15),
  objective: rule('objective', 15, 30),
  errand: rule('errand', 3, 6, 8),
  right_vote: rule('right_vote', 5, 12, 4),
  exposed_outlaw: rule('exposed_outlaw', 6, 15, 3),
  ability_success: rule('ability_success', 2, 6, 6),
  /** Dollars physically held at the end (loot, bets); capped so that nobody farms the poker table. */
  pocket: rule('pocket', 1, 0, 40),
  // Shootouts are short and easy to repeat: they pay less, and even less when over in no time (see game-core).
  duel: rule('duel', 5, 15),
  duel_won: rule('duel_won', 12, 30),
  takedown: rule('takedown', 1, 4, 10),
  rescue: rule('rescue', 6, 20),
};

/** Total xp needed to *reach* a level. Level 1 = 0, 2 = 120, 3 = 280... */
export const xpForLevel = (level: number): number => (level <= 1 ? 0 : 20 * (level - 1) * (level + 4));
export function levelForXp(xp: number): number {
  let level = 1;
  while (xp >= xpForLevel(level + 1)) level++;
  return level;
}

/** Counters the achievements and challenges listen to. The server adds the deltas of each match to its totals. */
export const METRICS = [
  'matches', 'wins', 'wins_town', 'wins_gang', 'wins_neutral', 'survived', 'errands', 'right_votes', 'exposed_outlaws',
  'ability_successes', 'objectives', 'full_house', 'distinct_roles', 'level', 'survived_wins', 'dollars',
] as const;
export type Metric = (typeof METRICS)[number];

export interface AchievementDef {
  id: string;
  nameKey: string;
  descKey: string;
  icon: string;
  metric: Metric;
  goal: number;
  rewardDollars: number;
}
const ach = (id: string, icon: string, metric: Metric, goal: number, rewardDollars: number): AchievementDef => ({
  id, nameKey: `achievement.${id}.name`, descKey: `achievement.${id}.desc`, icon, metric, goal, rewardDollars,
});
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  ach('newcomer', 'boot', 'matches', 1, 20),
  ach('regular', 'mug', 'matches', 25, 100),
  ach('old_timer', 'cactus', 'matches', 100, 400),
  ach('first_win', 'star', 'wins', 1, 30),
  ach('pillar', 'star', 'wins_town', 15, 200),
  ach('most_wanted', 'poster', 'wins_gang', 15, 200),
  ach('lone_wolf', 'dice', 'wins_neutral', 10, 200),
  ach('cockroach', 'vest', 'survived', 20, 150),
  ach('alive_and_paid', 'crown', 'survived_wins', 10, 150),
  ach('errand_boy', 'parcel', 'errands', 100, 120),
  ach('good_eye', 'eye', 'right_votes', 25, 150),
  ach('bloodhound', 'magnifier', 'exposed_outlaws', 10, 150),
  ach('craftsman', 'hammer', 'ability_successes', 60, 150),
  ach('professional', 'medal', 'objectives', 20, 150),
  ach('crowded', 'people', 'full_house', 5, 80),
  ach('thousand_faces', 'mask', 'distinct_roles', 23, 500),
  ach('local_legend', 'crown', 'level', 20, 500),
  ach('tycoon', 'coins', 'dollars', 2000, 250),
];

export interface ChallengeDef {
  id: string;
  textKey: string;
  metric: Metric;
  goal: number;
  rewardDollars: number;
}
const chal = (id: string, metric: Metric, goal: number, rewardDollars: number): ChallengeDef => ({
  id, textKey: `challenge.${id}`, metric, goal, rewardDollars,
});
/** The server deals 3 a day; `goal` is also the `{goal}` param of the text. */
export const DAILY_CHALLENGES: readonly ChallengeDef[] = [
  chal('play_two', 'matches', 2, 25),
  chal('win_one', 'wins', 1, 30),
  chal('win_town', 'wins_town', 1, 35),
  chal('win_gang', 'wins_gang', 1, 45),
  chal('win_neutral', 'wins_neutral', 1, 45),
  chal('survive', 'survived', 2, 30),
  chal('errands', 'errands', 10, 25),
  chal('right_votes', 'right_votes', 2, 30),
  chal('expose', 'exposed_outlaws', 1, 30),
  chal('skills', 'ability_successes', 5, 30),
];

/** Structural subset of GameResult['players'][number], so that game-data does not depend on the protocol. */
export interface MatchOutcome {
  role: RoleId;
  faction: FactionId;
  survived: boolean;
  won: boolean;
  objectives: { kind: 'role' | 'errand'; done: boolean }[];
  rewards: { dollars: number; breakdown: { text: Msg }[] };
}
const countOf = (o: MatchOutcome, id: RewardId): number => {
  const line = o.rewards.breakdown.find((b) => b.text.key === REWARD_RULES[id].textKey);
  return Number(line?.text.params?.['count'] ?? (line ? 1 : 0));
};
/** Deltas of one match. 'distinct_roles' and 'level' are absolute values that only the server knows. */
export function metricsOf(o: MatchOutcome, playerCount: number): Partial<Record<Metric, number>> {
  const won = o.won ? 1 : 0;
  return {
    matches: 1,
    wins: won,
    wins_town: o.faction === 'TOWN' ? won : 0,
    wins_gang: o.faction === 'GANG' ? won : 0,
    wins_neutral: o.faction === 'NEUTRAL' ? won : 0,
    survived: o.survived ? 1 : 0,
    survived_wins: o.survived && o.won ? 1 : 0,
    errands: countOf(o, 'errand'),
    right_votes: countOf(o, 'right_vote'),
    exposed_outlaws: countOf(o, 'exposed_outlaw'),
    ability_successes: countOf(o, 'ability_success'),
    objectives: o.objectives.filter((x) => x.kind === 'role' && x.done).length,
    full_house: playerCount >= 12 ? 1 : 0,
    dollars: o.rewards.dollars,
  };
}
