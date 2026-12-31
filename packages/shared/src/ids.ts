export type PlayerId = string;

export const PHASES = [
  'LOBBY', 'PREPARATION', 'DAY', 'NIGHT', 'DISCUSSION', 'VOTING', 'RESOLUTION', 'FINISHED',
] as const;
export type Phase = (typeof PHASES)[number];

export const FACTIONS = ['TOWN', 'GANG', 'NEUTRAL'] as const;
export type FactionId = (typeof FACTIONS)[number];

export const ROLE_IDS = [
  // town
  'sheriff', 'deputy', 'doctor', 'detective', 'undertaker', 'watchman', 'hunter', 'bartender', 'priest', 'postman',
  // gang
  'bandit', 'forger', 'thief', 'spy', 'poisoner', 'gunslinger', 'smuggler',
  // neutral
  'gambler', 'hired_gun', 'bounty_hunter', 'con_artist', 'survivor', 'grave_robber',
] as const;
export type RoleId = (typeof ROLE_IDS)[number];

/** Everything that is a building or a named open area. */
export const PLACE_KINDS = [
  'saloon', 'sheriff_office', 'bank', 'hotel', 'clinic', 'church', 'warehouse', 'blacksmith',
  'cemetery', 'station', 'plaza', 'residence', 'alley', 'street', 'outskirts',
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const GAME_MODES = ['story', 'hunt', 'chaos', 'bang', 'rescue', 'custom'] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const TOWN_EVENT_IDS = ['sandstorm', 'blackout', 'bank_heist', 'train_arrival', 'wanted'] as const;
export type TownEventId = (typeof TOWN_EVENT_IDS)[number];

export const WEATHERS = ['clear', 'windy', 'dusty', 'rain'] as const;
/** Snow never falls on its own: it comes with the storm of a sabotage. */
export type Weather = (typeof WEATHERS)[number] | 'snow';

/** What the gang can do to the whole town. A trap is set where one stands; everything else is a crisis with a clock. */
export const SABOTAGE_IDS = ['fire', 'storm', 'leak', 'lights', 'trap'] as const;
export type SabotageId = (typeof SABOTAGE_IDS)[number];
export type CrisisKind = Exclude<SabotageId, 'trap'>;

/** The little job at each stop of a mission. */
export const TASK_KINDS = ['hammer', 'pump', 'sort', 'morse', 'dial', 'sweep'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const ANIMS = [
  'idle', 'walk', 'interact', 'open_door', 'sit', 'talk', 'inspect', 'carry', 'hit', 'death', 'vote',
  'celebrate', 'suspicious', 'vault',
] as const;
export type AnimId = (typeof ANIMS)[number];

/** A translatable message. The server never sends prose: clients resolve `key` in their own language. */
export interface Msg {
  key: string;
  params?: Record<string, string | number | Msg>;
}
