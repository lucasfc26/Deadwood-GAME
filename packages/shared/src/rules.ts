import type { AnimId, FactionId, GameMode, Msg, RoleId, SabotageId, TownEventId } from './ids.js';
import type { MapSize } from './town-size.js';
import { isShootout, type ShootoutSettings } from './shootout.js';

/** Simulation constants shared by the server simulation and client prediction. */
export const SIM = {
  TICK_HZ: 20,
  TICK_MS: 50,
  /** Tiles per second. Everybody moves at this one speed: nobody runs. */
  WALK_SPEED: 4.65,
  PLAYER_RADIUS: 0.28,
  INTERACT_RADIUS: 1.5,
  KILL_RADIUS: 1.6,
  DAY_SIGHT: 17,
  NIGHT_SIGHT: 6.5,
  /** Between NIGHT_SIGHT and this, people are anonymous silhouettes. */
  NIGHT_SILHOUETTE: 11,
  MIN_PLAYERS: 4,
  /** Two are enough for a duel. */
  MIN_SHOOTERS: 2,
  MAX_PLAYERS: 12,
} as const;
export const minPlayersOf = (mode: GameMode): number => (isShootout(mode) ? SIM.MIN_SHOOTERS : SIM.MIN_PLAYERS);

export type TargetKind = 'none' | 'player' | 'body' | 'evidence' | 'place' | 'player_text' | 'two_players';

/**
 * Data-driven ability. The engine never branches on a role id: `effects` are interpreted by a registry of effect
 * handlers, so a new role is a new data entry (plus a new handler only when it introduces a brand new verb).
 */
export interface AbilityDef {
  id: string;
  nameKey: string;
  descKey: string;
  icon: string;
  target: TargetKind;
  targetRules: {
    /** Tiles; null = remote. */
    range: number | null;
    allowSelf: boolean;
    allowAllies: boolean;
    requiresLineOfSight: boolean;
  };
  /** Wind-up; the use is cancelled when the target leaves range or the user is detained. */
  castMs: number;
  cooldownMs: number;
  /** Not before this long after the match starts. A shorter pause also follows every meeting. */
  warmupMs: number;
  /** null = unlimited. */
  usesPerMatch: number | null;
  /** How long after the use its effect comes. 0 = at once. */
  delayMs: number;
  /** Lower resolves first (protections < manipulations < kills < information). */
  priority: number;
  anim: AnimId;
  /** Others nearby can hear it (a gunshot) with this radius in tiles. 0 = silent. */
  noise: number;
  effects: EffectSpec[];
}
export interface EffectSpec {
  type: string;
  params?: Record<string, string | number | boolean>;
}

export interface RoleDef {
  id: RoleId;
  faction: FactionId;
  nameKey: string;
  descKey: string;
  tipKey: string;
  icon: string;
  color: string;
  abilities: AbilityDef[];
  /** Id of a win-condition checker plus parameters. */
  win: { type: string; params?: Record<string, number> };
  unique: boolean;
  /** Relative chance to be drawn inside its faction. */
  weight: number;
  /** 'killing' roles guarantee that the gang can act; at least one is always dealt. */
  tags: string[];
}

export interface Composition {
  town: number;
  gang: number;
  neutral: number;
}

/** How the match is seen. Everybody in the room sees it the same way. */
export const VIEW_MODES = ['iso', 'third', 'first'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];
/** Isometric zoom; larger is closer. */
export const ZOOM = { MIN: 0.6, MAX: 1.6 } as const;
export interface CameraSettings {
  view: ViewMode;
  /** The same isometric zoom for everybody, or null to let each player choose. */
  zoom: number | null;
}

export interface MatchSettings {
  mode: GameMode;
  maxPlayers: number;
  durations: {
    preparation: number;
    day: number;
    night: number;
    discussion: number;
    /** Per accused. */
    defense: number;
    voting: number;
    resolution: number;
  };
  voting: {
    open: boolean;
    allowAbstain: boolean;
    absoluteMajority: boolean;
    accusationsPerPlayer: number;
    /** When true a vote is held even with no formal accusation (everyone is a candidate). */
    mandatory: boolean;
    revealRole: boolean;
    lastWords: boolean;
    tie: 'none' | 'revote';
  };
  rules: {
    revealRoleOnDeath: boolean;
    ghosts: boolean;
    gangKnowsAllies: boolean;
    reconnectSeconds: number;
    /** Hard stop: after this many days the leading condition decides. */
    maxRounds: number;
    /** Seconds between two attacks by the same person. */
    killCooldown: number;
  };
  missions: {
    perPlayer: number;
    /** The newspaper names the outlaws once the town has finished everything. */
    reveal: boolean;
  };
  sabotage: {
    enabled: SabotageId[];
    /** Seconds the gang waits between two crises. */
    cooldown: number;
    /** Seconds the town has to deal with one. */
    seconds: number;
  };
  meetings: {
    /** Times each person may ring the bell. */
    bells: number;
    /** Seconds before the bell can be rung, at the start and after every meeting. */
    cooldown: number;
  };
  map: MapSize;
  camera: CameraSettings;
  /** null = use the default table for the player count. Otherwise the gang and the neutrals are as given and the town is everybody else. */
  composition: Composition | null;
  enabledRoles: RoleId[];
  /** Roles that are certain to be dealt, and how many of each. The remaining seats are drawn from the enabled ones. */
  certainRoles: Partial<Record<RoleId, number>>;
  events: { enabled: TownEventId[]; frequency: number };
  /** Only read by the shootout modes, which in turn ignore phases, votes, roles and events. */
  shootout: ShootoutSettings;
}

export const EVIDENCE_TYPES = [
  'footprint', 'blood', 'casing', 'fabric', 'witness', 'document', 'object', 'body_report', 'rumor', 'investigation', 'poison',
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

/** Evidence as a player sees it. Whether it was tampered with is never sent before the match ends. */
export interface EvidenceView {
  id: string;
  type: EvidenceType;
  /** How it was obtained. */
  origin: Msg;
  text: Msg;
  /** Day and in-game clock ("22:40"). */
  round: number;
  clock: string;
  placeName: string;
  x: number;
  y: number;
  /** 0..1, as estimated by the holder. */
  reliability: number;
  sharedBy: string | null;
}
