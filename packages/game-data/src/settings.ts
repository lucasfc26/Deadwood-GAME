import { ROLE_IDS, SABOTAGE_IDS, TOWN_EVENT_IDS, type Composition, type GameMode, type MatchSettings, type RoleId } from '@deadwood/shared';

const row = (town: number, gang: number, neutral: number): Composition => ({ town, gang, neutral });

/** Default split per player count (roadmap section 7). */
export const COMPOSITION_TABLE: Readonly<Record<number, Composition>> = {
  4: row(2, 1, 1), 5: row(3, 1, 1), 6: row(4, 1, 1), 7: row(4, 2, 1), 8: row(4, 2, 2),
  9: row(5, 2, 2), 10: row(5, 3, 2), 11: row(6, 3, 2), 12: row(7, 3, 2),
};
/** Chaos trades townsfolk for wildcards once there is room for them. */
export const CHAOS_COMPOSITION_TABLE: Readonly<Record<number, Composition>> = {
  4: row(2, 1, 1), 5: row(3, 1, 1), 6: row(3, 1, 2), 7: row(4, 1, 2), 8: row(4, 2, 2),
  9: row(4, 2, 3), 10: row(5, 2, 3), 11: row(5, 3, 3), 12: row(5, 3, 4),
};

export function compositionFor(settings: Pick<MatchSettings, 'mode' | 'composition'>, players: number): Composition | null {
  const own = settings.composition;
  if (own) return { gang: own.gang, neutral: own.neutral, town: players - own.gang - own.neutral };
  return (settings.mode === 'chaos' ? CHAOS_COMPOSITION_TABLE : COMPOSITION_TABLE)[players] ?? null;
}

const STORY: MatchSettings = {
  mode: 'story',
  maxPlayers: 12,
  durations: { preparation: 12, day: 90, night: 70, discussion: 50, defense: 12, voting: 25, resolution: 9 },
  voting: {
    open: true, allowAbstain: true, absoluteMajority: true, accusationsPerPlayer: 1, mandatory: true, revealRole: true,
    lastWords: true, tie: 'none',
  },
  rules: { revealRoleOnDeath: true, ghosts: true, gangKnowsAllies: true, reconnectSeconds: 120, maxRounds: 8, killCooldown: 35 },
  missions: { perPlayer: 8, reveal: true },
  sabotage: { enabled: [...SABOTAGE_IDS], cooldown: 45, seconds: 75 },
  meetings: { bells: 1, cooldown: 20 },
  map: 'medium',
  camera: { view: 'iso', zoom: 1 },
  composition: null,
  enabledRoles: [...ROLE_IDS],
  certainRoles: {},
  events: { enabled: [...TOWN_EVENT_IDS], frequency: 0.5 },
  shootout: { teams: 0, lives: 3, magazine: 6, minutes: 8 },
};

/** Roles that keep the spotlight on chasing, capturing and rewards. */
const HUNT_ROLES: RoleId[] = [
  'sheriff', 'deputy', 'doctor', 'detective', 'undertaker', 'watchman', 'hunter', 'priest', 'postman', 'bartender',
  'bandit', 'forger', 'spy', 'gunslinger', 'smuggler', 'thief', 'hired_gun', 'bounty_hunter', 'survivor',
];

/** A fresh, freely mutable copy each time. */
export function defaultSettings(mode: GameMode = 'story'): MatchSettings {
  const s = structuredCloneSettings(STORY);
  s.mode = mode;
  if (mode === 'hunt') {
    s.durations = { ...s.durations, day: 75, night: 85, discussion: 45 };
    s.enabledRoles = [...HUNT_ROLES];
    s.events = { enabled: ['wanted', 'train_arrival', 'bank_heist'], frequency: 0.8 };
    s.voting.accusationsPerPlayer = 2;
  } else if (mode === 'chaos') {
    s.durations = { ...s.durations, day: 70, night: 60, discussion: 40, defense: 10 };
    s.events.frequency = 1;
    s.sabotage = { ...s.sabotage, cooldown: 30, seconds: 65 };
    s.rules.killCooldown = 28;
    s.voting.tie = 'revote';
    s.voting.absoluteMajority = false;
    s.rules.revealRoleOnDeath = false;
  } else if (mode === 'bang') {
    s.map = 'auto';
  } else if (mode === 'rescue') {
    // In a small one the sheriffs are home before anybody can cut them off.
    s.map = 'medium';
    s.shootout = { teams: 2, lives: 3, magazine: 6, minutes: 6 };
  }
  return s;
}

// structuredClone is a host API, not part of ES2023, and the packages stay free of host APIs.
function structuredCloneSettings(s: MatchSettings): MatchSettings {
  return {
    ...s,
    durations: { ...s.durations },
    voting: { ...s.voting },
    rules: { ...s.rules },
    missions: { ...s.missions },
    sabotage: { ...s.sabotage, enabled: [...s.sabotage.enabled] },
    meetings: { ...s.meetings },
    camera: { ...s.camera },
    composition: s.composition ? { ...s.composition } : null,
    enabledRoles: [...s.enabledRoles],
    certainRoles: { ...s.certainRoles },
    events: { enabled: [...s.events.enabled], frequency: s.events.frequency },
    shootout: { ...s.shootout },
  };
}
