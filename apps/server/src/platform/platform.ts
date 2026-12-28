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
export interface Platform {
  readonly enabled: boolean;
  /** The one awaited call: throws AppError when the token is refused or the platform is unreachable. */
  authenticate(launchToken: string): Promise<PlatformIdentity>;
  // Everything below returns at once and never throws: delivery is best effort, in the background.
  matchStarted(matchId: string, platformIds: string[], info: { mode: string; players: number }): void;
  matchFinished(matchId: string, players: PlatformPlayer[]): void;
  /** The match ended without a result (crash or closed room). */
  matchAborted(matchId: string): void;
  playerDisconnected(platformId: string, platformSessionId: string): void;
  playerReconnected(platformId: string, matchId: string): void;
  online(count: number): void;
  close(): void;
}
/** DI token. */
export const PLATFORM = Symbol('PLATFORM');
