import type { AuditEntry } from '@deadwood/game-core';
import type { CosmeticDef } from '@deadwood/game-data';
import type { ObjectiveState, TimelineEntry } from '@deadwood/protocol';
import type { Appearance, EvidenceView, FactionId, GameMode, MatchSettings, Msg, PlayerId, RoleId } from '@deadwood/shared';

export interface UserRecord {
  id: string;
  username: string | null;
  displayName: string;
  passwordHash: string | null;
  isGuest: boolean;
  platformId: string | null;
  /** Total experience; levels are derived from it. */
  xp: number;
  dollars: number;
  appearance: Appearance;
  owned: string[];
}
export interface NewUser {
  username: string | null;
  displayName: string;
  passwordHash: string | null;
  isGuest: boolean;
  platformId: string | null;
  appearance: Appearance;
}

export interface FinishedPlayer {
  userId: PlayerId;
  seat: number;
  name: string;
  appearance: Appearance;
  role: RoleId;
  faction: FactionId;
  survived: boolean;
  won: boolean;
  days: number;
  dollars: number;
  xp: number;
  breakdown: { text: Msg; dollars: number; xp: number }[];
  objectives: ObjectiveState[];
}
export interface FinishedEvidence {
  view: EvidenceView;
  holders: PlayerId[];
}
/** Everything worth keeping about a match, assembled once when it ends. */
export interface FinishedMatch {
  id: string;
  roomCode: string;
  roomName: string;
  mode: GameMode;
  settings: MatchSettings;
  townName: string;
  townSeed: string;
  secretSeed: string;
  startedAt: Date;
  endedAt: Date;
  rounds: number;
  winnerFactions: FactionId[];
  reason: Msg;
  players: FinishedPlayer[];
  events: TimelineEntry[];
  evidence: FinishedEvidence[];
  audit: AuditEntry[];
}

export interface AchievementProgress {
  id: string;
  progress: number;
  unlockedAt: Date | null;
}
export interface ChallengeProgress {
  id: string;
  period: string;
  progress: number;
  done: boolean;
}
/** What a match can change in an account. */
export interface ProgressState {
  xp: number;
  dollars: number;
  achievements: AchievementProgress[];
  challenges: ChallengeProgress[];
  /** Roles played before this match. Read-only: the store derives it from the statistics. */
  rolesPlayed: readonly RoleId[];
}
/** Pure function: the store loads and saves inside one transaction, the progression module decides. */
export type Evolve = (state: ProgressState, match: FinishedMatch, player: FinishedPlayer) => ProgressState;

export interface RoleStats {
  role: RoleId;
  matches: number;
  wins: number;
  daysSurvived: number;
}
export interface HistoryEntry {
  mode: GameMode;
  matchId: string;
  playedAt: Date;
  role: RoleId;
  won: boolean;
  survived: boolean;
  players: number;
  townName: string;
}
export interface MatchSummary {
  id: string;
  roomCode: string;
  roomName: string;
  mode: string;
  townName: string;
  startedAt: Date;
  endedAt: Date;
  winnerFactions: string[];
  players: number;
}
export interface MatchDetail extends MatchSummary {
  townSeed: string;
  secretSeed: string;
  settings: unknown;
  reason: unknown;
  roster: { userId: string | null; name: string; role: string | null; survived: boolean; won: boolean; days: number; dollars: number; xp: number }[];
  events: { t: number; round: number; phase: string; clock: string; importance: number; text: unknown; actors: string[] }[];
  evidence: { evidenceId: string; type: string; round: number; clock: string; placeName: string; reliability: number; text: unknown; holders: string[] }[];
  counters: Record<string, number>;
}
export interface AuditRow {
  seq: number;
  t: number;
  round: number;
  type: string;
  actor: string | null;
  target: string | null;
  data: unknown;
}

export interface Delivery {
  deliveryId: string;
  cosmeticId: string;
}
export type PurchaseResult = 'ok' | 'already_owned' | 'not_enough_dollars';

/** All durable state. Implemented by PostgreSQL (Prisma) and by memory for development and tests. */
export interface Store {
  readonly kind: 'postgres' | 'memory';
  /** Null when the username or platform id is taken. */
  createUser(user: NewUser): Promise<UserRecord | null>;
  userById(id: string): Promise<UserRecord | null>;
  userByUsername(username: string): Promise<UserRecord | null>;
  userByPlatformId(platformId: string): Promise<UserRecord | null>;
  /** Turns a guest into a full account, keeping its progress. Null when the username is taken. */
  claimGuest(id: string, account: { username: string; displayName: string; passwordHash: string }): Promise<UserRecord | null>;
  setDisplayName(id: string, displayName: string): Promise<void>;
  touch(id: string): Promise<void>;
  saveAppearance(id: string, appearance: Appearance): Promise<void>;
  /**
   * Atomic: charges and delivers, or does neither. With a delivery id, the item stays marked until the platform has it too.
   */
  buy(userId: string, item: CosmeticDef, deliveryId?: string): Promise<PurchaseResult>;
  /** Purchases that the platform has not confirmed yet. */
  deliveries(userId: string): Promise<Delivery[]>;
  delivered(userId: string, deliveryId: string): Promise<void>;
  /** Makes the account own exactly these items, plus the purchases still waiting for delivery. */
  setOwned(userId: string, cosmeticIds: string[]): Promise<void>;

  roleStats(userId: string): Promise<RoleStats[]>;
  achievements(userId: string): Promise<AchievementProgress[]>;
  challenges(userId: string, period: string): Promise<ChallengeProgress[]>;
  history(userId: string, limit: number): Promise<HistoryEntry[]>;

  /** One transaction, idempotent by match id: 'duplicate' means that it had already been saved. */
  saveMatch(match: FinishedMatch, evolve: Evolve): Promise<'saved' | 'duplicate'>;
  matches(limit: number, before?: Date): Promise<MatchSummary[]>;
  match(id: string): Promise<MatchDetail | null>;
  audit(matchId: string, afterSeq: number, limit: number): Promise<AuditRow[]>;

  ping(): Promise<boolean>;
  close(): Promise<void>;
}
/** DI token. */
export const STORE = Symbol('STORE');

export function countByType(audit: readonly AuditEntry[]): Record<string, number> {
  const counters: Record<string, number> = {};
  for (const entry of audit) counters[entry.type] = (counters[entry.type] ?? 0) + 1;
  return counters;
}
