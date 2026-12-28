/**
 * The only door between DEADWOOD and MaselCorp Games. Nothing outside this folder knows URLs, headers or platform ids
 * beyond the string kept in User.platformId. See docs/PLATFORM_INTEGRATION.md.
 */
export interface PlatformIdentity {
  userId: string;
  username: string;
  displayName: string;
  /** GameSession on the platform. */
  sessionId: string;
}
export interface PlatformPlayer {
  platformId: string;
  /** Lifetime totals, not deltas: sending one twice after a timeout does no harm. */
  totals: { matches: number; wins: number; daysSurvived: number };
  /** Achievements unlocked by this match. */
  unlocked: string[];
}
/** The platform answered, and the answer was a refusal. Any other error means that no answer came. */
export class PlatformHttpError extends Error {
  constructor(readonly status: number, path: string) {
    super(`${path} answered ${status}`);
  }
}
export interface Platform {
  readonly enabled: boolean;
  /** The one awaited call: throws AppError when the token is refused or the platform is unreachable. */
  authenticate(launchToken: string): Promise<PlatformIdentity>;
  /** Ids of this game's items that the player holds in the store now. Throws when the platform gives no answer. */
  inventory(platformId: string): Promise<string[]>;
  /** Puts one copy in the player's store inventory. Repeating a reference delivers nothing new. Throws like inventory(). */
  grantItem(platformId: string, itemId: string, reference: string): Promise<void>;
  // Everything below returns at once and never throws: delivery is best effort, in the background.
  matchStarted(matchId: string, platformIds: string[], info: { mode: string; players: number }): void;
  matchFinished(matchId: string, players: PlatformPlayer[]): void;
  /** The match ended without a result (crash or closed room). */
  matchAborted(matchId: string): void;
  playerDisconnected(platformId: string, platformSessionId: string): void;
  playerReconnected(platformId: string, matchId: string): void;
  /** Also the moment when the catalogue goes out, until the platform accepts it once. */
  online(count: number): void;
  close(): void;
}
/** DI token. */
export const PLATFORM = Symbol('PLATFORM');
