import type { GameMode } from './ids.js';

/** Modes played with guns instead of lies. They have their own engine and none of the secrets of the others. */
export const SHOOTOUT_MODES = ['bang', 'rescue'] as const;
export type ShootoutMode = (typeof SHOOTOUT_MODES)[number];
export const isShootout = (mode: GameMode): mode is ShootoutMode => mode === 'bang' || mode === 'rescue';

export interface ShootoutSettings {
  /** 0 = everyone for themselves. Rescue is always sheriffs against bandits, whatever this says. */
  teams: number;
  /** Times each player can fall before being out. */
  lives: number;
  /** Bullets per magazine. Magazines never run out. */
  magazine: number;
  minutes: number;
}
export const MAX_TEAMS = 6;
/** Team 0 defends the law in a rescue. */
export const SHERIFFS = 0;
export const BANDITS = 1;
/** Number of sides, 0 when everybody is alone. */
export const teamsOf = (mode: GameMode, s: ShootoutSettings): number => (mode === 'rescue' ? 2 : s.teams);

/** Shared by the server, which decides every shot, and the client, which draws the cone and the clocks. */
export const GUN = {
  COOLDOWN_MS: 1000,
  RELOAD_MS: 4000,
  /** Tiles a bullet travels. */
  RANGE: 20,
  /** Holding this long narrows the cone all the way. */
  AIM_MS: 1300,
  /** Half-angles in radians. The narrowest is never zero: a perfect aim can still miss from afar. */
  SPREAD_MAX: 0.6,
  SPREAD_MIN: 0.05,
  /** Distance between the bullet's path and the centre of a body that still hits. */
  HIT_RADIUS: 0.42,
  RESPAWN_MS: 3000,
  /** Sheriffs in a rescue only need one attempt to work, so each of theirs costs more time. */
  RESPAWN_LAW_MS: 10_000,
  /** After coming back nobody can be hit for a moment, unless they shoot first. */
  SHIELD_MS: 2500,
  /** Ropes; and helping up somebody already untied. */
  FREE_HOSTAGE_MS: 9000,
  HELP_HOSTAGE_MS: 1500,
  /** Whoever leads a hostage walks at this fraction of the usual speed. */
  ESCORT_PACE: 0.55,
  /** Hay itches: nobody hides for longer than this, nor again right after. */
  HIDE_MS: 15_000,
  HIDE_AGAIN_MS: 6000,
} as const;

/** Half-angle of the cone after aiming for `heldMs`. A mere click fires with the widest one. */
export function spreadAt(heldMs: number): number {
  const left = 1 - Math.min(1, Math.max(0, heldMs) / GUN.AIM_MS);
  return GUN.SPREAD_MIN + (GUN.SPREAD_MAX - GUN.SPREAD_MIN) * left * left;
}
